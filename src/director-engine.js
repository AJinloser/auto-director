import {
    captureFloorSnapshot,
    getChatState,
    getSettings,
    getSTContext,
    saveChatState,
    saveSettings,
    simpleHash,
} from './storage.js';
import { callLLM, detectRefusalOrTruncation, parseJsonFromLLM } from './llm-client.js';
import { extractCleanProse } from './text-utils.js';
import { emitStatus, logEvent, onStatusChange } from './logger.js';

export { onStatusChange };
import {
    buildExplorationSpotlightText,
    buildStaticLorePrompt,
    ensureWorldbookIndex,
    formatCuratedCatalogText,
    getWorldbookView,
} from './worldbook-curator.js';
import {
    buildDynamicBeatStylePrompt,
    buildStaticStylePrompt,
    buildStyleCatalogForDirector,
} from './style-engine.js';
import {
    buildAutoUserActionFallback,
    buildChapterOutlinePrompt,
    buildDossierUpdatePrompt,
    buildEpisodeSummaryPrompt,
    buildMetaSummaryPrompt,
    buildVolumeOutlinePrompt,
    buildWriterSectionCard,
} from './prompts.js';
import { detectMacroPresence, locatePromptAnchors } from './preset-compat.js';
import { composePlotFramework } from './plot-framework.js';

let _cachedWorldbookView = null;
let _autoRunStopRequested = false;
let _internalSectionRunning = false;
let _manualSettling = false;

export function isInternalSectionRunning() {
    return _internalSectionRunning;
}

export function requestStopAutoRun() {
    _autoRunStopRequested = true;
    const state = getChatState();
    state.running = false;
    emitStatus({ phase: 'stopped', message: '已请求暂停全自动连载' });
}

export function invalidateWorldbookCache() {
    _cachedWorldbookView = null;
}

export async function refreshWorldbookView(forceRebuild = false, onProgress = null) {
    const wrappedProgress = (p) => {
        if (p?.phase === 'indexing' && p.totalBatches) {
            emitStatus({
                phase: 'indexing',
                message: `正在构建世界书 L1 索引（批次 ${p.currentBatch}/${p.totalBatches}）...`,
            });
        }
        onProgress?.(p);
    };
    try {
        if (forceRebuild) {
            emitStatus({ phase: 'indexing', message: '正在全量重建世界书 L1 语义索引...' });
            await ensureWorldbookIndex({ forceRebuild: true, onProgress: wrappedProgress });
        }
        const state = getChatState();
        _cachedWorldbookView = await getWorldbookView({
            loreCooldowns: state.loreCooldowns || {},
            currentEpisodeNumber: (state.episodeNumber || 0) + 1,
        });
        if (forceRebuild) {
            emitStatus({ phase: 'idle', message: `世界书 L1 索引完成（共 ${_cachedWorldbookView.entries.length} 条）` });
        }
        return _cachedWorldbookView;
    } catch (err) {
        logEvent('error', 'worldbook', `世界书索引/刷新失败: ${err.message}`, err);
        emitStatus({ phase: 'error', message: `世界书索引失败：${err.message}` });
        throw err;
    }
}

export function getCachedWorldbookView() {
    return _cachedWorldbookView;
}

function collectCharacterAndFoundationContext(wbView) {
    const ctx = getSTContext();
    const char = ctx.characters?.[ctx.characterId];
    const charSummary = [
        char?.name ? `角色卡名：${char.name}` : '',
        char?.description ? `描述：${String(char.description).slice(0, 1200)}` : '',
        char?.personality ? `性格：${String(char.personality).slice(0, 500)}` : '',
        char?.scenario ? `初始情景：${String(char.scenario).slice(0, 600)}` : '',
    ].filter(Boolean).join('\n');

    const userName = String(ctx.name1 || '').trim();
    const personaDesc = String(
        ctx.powerUserSettings?.persona_description ||
        ctx.persona_description ||
        '',
    ).trim();
    const userPersonaSummary = [
        userName ? `主角名称：${userName}` : '',
        personaDesc ? `主角人设描述：${personaDesc.slice(0, 1000)}` : '',
    ].filter(Boolean).join('\n');

    const foundationSummary = (wbView.foundationEntries || [])
        .map(({ entry, rec }) => `【${rec?.title || entry.comment}】${entry.content.slice(0, 900)}`)
        .join('\n\n')
        .slice(0, 3200);

    return { charSummary, userPersonaSummary, foundationSummary };
}

function resolveLoreIdList(rawIds, wbView, limit) {
    const resolved = [];
    const seen = new Set();
    for (const rawId of rawIds || []) {
        const s = String(rawId || '').trim();
        if (!s) continue;
        let matchedKey = null;
        if (wbView.entryByKey.has(s)) {
            matchedKey = s;
        } else {
            const match = wbView.entries.find(
                (e) => String(e.uid) === s || e.key.endsWith(`::${s}`) || e.comment === s
            );
            if (match) matchedKey = match.key;
        }
        if (matchedKey && !seen.has(matchedKey)) {
            seen.add(matchedKey);
            resolved.push(matchedKey);
            if (limit && resolved.length >= limit) break;
        }
    }
    return resolved;
}

/**
 * Build the 3-tier memory chronicle (L3 Volume Meta-Summaries + L2 Episode Leaf Summaries).
 */
export function buildMemoryChroniclePrompt(state) {
    const parts = [];
    if (Array.isArray(state.volumeMetaSummaries) && state.volumeMetaSummaries.length > 0) {
        const metaText = state.volumeMetaSummaries
            .map((m) => `【前卷总纲 ${m.range}】\n${m.summary}`)
            .join('\n\n');
        parts.push(metaText);
    }
    if (Array.isArray(state.episodeSummaries) && state.episodeSummaries.length > 0) {
        const epText = state.episodeSummaries
            .map((e) => `【第 ${e.episodeNumber} 章 · ${e.title}】\n${e.summary}`)
            .join('\n\n');
        parts.push(epText);
    }
    if (!parts.length) return '';
    return `<story_memory_chronicle>\n${parts.join('\n\n')}\n</story_memory_chronicle>`;
}

/**
 * Compute all 4 renderable blocks (for both macro slots and CHAT_COMPLETION_PROMPT_READY injection).
 */
export function getRenderedPromptBlocks() {
    const settings = getSettings();
    const state = getChatState();
    const ep = state.currentEpisode;
    const section = ep?.sections?.[ep.sectionIndex] || null;

    let loreBlock = '';
    if (_cachedWorldbookView) {
        loreBlock = buildStaticLorePrompt({
            foundationEntries: _cachedWorldbookView.foundationEntries,
            selectedIds: ep?.selected_lore_ids || [],
            entryByKey: _cachedWorldbookView.entryByKey,
        });
    }

    const memoryBlock = buildMemoryChroniclePrompt(state);
    const staticStyleBlock = buildStaticStylePrompt();
    const dynamicStyleBlock = section ? buildDynamicBeatStylePrompt(section.style_modules || []) : '';

    let directorBlock = '';
    if (ep && section) {
        const fw = composePlotFramework(settings, ep.framework_overrides || {});
        directorBlock = buildWriterSectionCard({
            volumeTitle: state.volumeOutline?.volume_title || '',
            chapter: ep,
            section,
            sectionIndex: ep.sectionIndex,
            totalSections: ep.sections.length,
            livingDossier: state.livingDossier,
            autoRunMode: settings.autoRunMode,
            initialWish: state.initialWish,
            writerToneAndSanityBlock: fw.writerToneAndSanityBlock,
            steerBackNote: settings.interruptStrategy === 'steer_back' ? state.pendingUserSteerNote : '',
        });
    } else if (state.livingDossier) {
        directorBlock = `### 【AutoDirector 实时活世界档案】\n${state.livingDossier}`;
    }

    return {
        lore: loreBlock,
        memory: memoryBlock,
        staticStyle: staticStyleBlock,
        dynamicStyle: dynamicStyleBlock,
        styleCombined: [staticStyleBlock, dynamicStyleBlock].filter(Boolean).join('\n\n'),
        director: directorBlock,
        loreMarker: loreBlock ? '<world_foundation_lore>' : '',
        memoryMarker: memoryBlock ? '<story_memory_chronicle>' : '',
        styleMarker: staticStyleBlock ? '<writing_style_base' : '',
        directorMarker: directorBlock ? '### 【AutoDirector 本节正文任务卡】' : '',
    };
}

/**
 * Prefix-Cache-Friendly injection into CHAT_COMPLETION_PROMPT_READY.
 */
export async function handleChatCompletionPromptReady(eventData, promptManagerRef = null) {
    const settings = getSettings();
    if (!settings.enabled) return;
    if (!eventData || !Array.isArray(eventData.chat)) return;

    if (!_cachedWorldbookView && settings.takeoverWorldbook && !eventData.dryRun) {
        try {
            await refreshWorldbookView(false);
        } catch (err) {
            logEvent('warn', 'prompt', `世界书延迟刷新失败: ${err.message}`);
        }
    }

    const state = getChatState();
    const blocks = getRenderedPromptBlocks();
    const macrosUsed = detectMacroPresence(eventData.chat, blocks);

    const staticParts = [];
    if (blocks.lore && !macrosUsed.lore) staticParts.push(blocks.lore);
    if (blocks.memory && !macrosUsed.memory) staticParts.push(blocks.memory);
    if (blocks.staticStyle && !macrosUsed.style) staticParts.push(blocks.staticStyle);

    const dynamicParts = [];
    if (blocks.dynamicStyle && !macrosUsed.style) dynamicParts.push(blocks.dynamicStyle);
    if (blocks.director && !macrosUsed.director) dynamicParts.push(blocks.director);

    if (!staticParts.length && !dynamicParts.length) return;

    const anchors = locatePromptAnchors(eventData.chat, promptManagerRef);
    let offset = 0;

    if (staticParts.length > 0) {
        eventData.chat.splice(anchors.staticIndex, 0, {
            role: settings.staticRole || 'system',
            content: staticParts.join('\n\n'),
        });
        offset = 1;
    }

    if (dynamicParts.length > 0) {
        const dynIdx = Math.min(eventData.chat.length, anchors.dynamicIndex + offset);
        eventData.chat.splice(dynIdx, 0, {
            role: settings.dynamicRole || 'user',
            content: dynamicParts.join('\n\n'),
        });
    }

    state.lastInjectionDiag = {
        ts: Date.now(),
        method: anchors.method,
        staticInsertedAt: staticParts.length ? anchors.staticIndex : null,
        dynamicInsertedAt: dynamicParts.length ? anchors.dynamicIndex + offset : null,
        staticChars: staticParts.join('\n\n').length,
        dynamicChars: dynamicParts.join('\n\n').length,
        macrosUsed,
        totalChatMessagesAfter: eventData.chat.length,
    };
}

/**
 * Level-1 Planner: Generate 《卷 / 全篇大纲》 via Frontier Creative model.
 */
export async function planVolumeOutline({ overrides = {}, userInterruptNote = '', onProgress = null } = {}) {
    const settings = getSettings();
    const state = getChatState();
    const framework = composePlotFramework(settings, overrides);

    emitStatus({ phase: 'indexing', message: '正在检查/构建世界书 L1 语义索引...' });
    const wbView = await refreshWorldbookView(false, onProgress);
    const { charSummary, userPersonaSummary, foundationSummary } = collectCharacterAndFoundationContext(wbView);

    const nextVolNum = (state.volumeNumber || 0) + 1;
    const startChapterNum = (state.episodeNumber || 0) + 1;

    const shuffledCatalogText = formatCuratedCatalogText({
        curatedEntries: wbView.curatedEntries,
        loreCooldowns: state.loreCooldowns || {},
        currentEpisodeNumber: startChapterNum,
        shuffle: true,
    });

    const hasUserDirection = Boolean(String(state.initialWish || '').trim() || String(userInterruptNote || '').trim());
    const explorationSpotlightText = (!hasUserDirection && nextVolNum === 1)
        ? buildExplorationSpotlightText({
            curatedEntries: wbView.curatedEntries,
            recentExploredKeys: settings.recentExploredLoreKeys || [],
            loreCooldowns: state.loreCooldowns || {},
            currentEpisodeNumber: startChapterNum,
        })
        : '';

    const prompt = buildVolumeOutlinePrompt({
        volumeNumber: nextVolNum,
        startChapterNumber: startChapterNum,
        framework,
        initialWish: state.initialWish,
        charSummary,
        userPersonaSummary,
        foundationSummary,
        explorationSpotlightText,
        l1CatalogText: shuffledCatalogText,
        previousVolumeOutline: state.volumeOutline,
        memoryChronicle: buildMemoryChroniclePrompt(state),
        livingDossier: state.livingDossier,
        userInterruptNote,
    });

    emitStatus({
        phase: 'planning_volume',
        message: `正在规划【${framework.displayLabel}】${framework.scale.id === 'short_medium' ? '全篇大纲' : `第 ${nextVolNum} 卷大纲`}...`,
    });

    let res;
    let parsed;
    try {
        res = await callLLM('director', [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
        ]);
        parsed = parseJsonFromLLM(res.text);
        if (!parsed || !Array.isArray(parsed.chapter_roadmap) || parsed.chapter_roadmap.length === 0) {
            throw new Error(`[AutoDirector] 导演返回卷大纲缺少 chapter_roadmap: ${res.text.slice(0, 300)}`);
        }
    } catch (err) {
        logEvent('error', 'director', `卷大纲策划失败: ${err.message}`, err);
        emitStatus({ phase: 'error', message: `卷大纲策划失败：${err.message}` });
        throw err;
    }

    const focusIds = resolveLoreIdList(parsed.lore_anchor_plan?.focus_lore_ids || [], wbView, 12);

    const outline = {
        volume_number: nextVolNum,
        scale_mode: parsed.scale_mode === 'short_medium' || parsed.scale_mode === 'long_serial'
            ? parsed.scale_mode
            : framework.scale.id,
        framework_label: framework.displayLabel,
        framework_overrides: {
            storyScale: framework.scale.id,
            targetVolumeChapters: framework.targetChapters,
            plotAxes: { ...framework.axes },
            customPlotNote: framework.customNote,
        },
        volume_title: String(parsed.volume_title || `第 ${nextVolNum} 卷`),
        core_premise: String(parsed.core_premise || ''),
        lore_anchor_plan: {
            focus_lore_ids: focusIds,
            world_extension_direction: String(parsed.lore_anchor_plan?.world_extension_direction || ''),
        },
        cast_arcs: Array.isArray(parsed.cast_arcs)
            ? parsed.cast_arcs.map((c) => ({
                name: String(c.name || ''),
                role_in_arc: String(c.role_in_arc || ''),
                start_to_end_arc: String(c.start_to_end_arc || ''),
            }))
            : [],
        chapter_roadmap: parsed.chapter_roadmap.map((r, i) => ({
            chapter_number: Number(r.chapter_number) || (startChapterNum + i),
            stage: String(r.stage || ''),
            progression_tier: String(r.progression_tier || ''),
            mission: String(r.mission || ''),
            carryover_leverage: String(r.carryover_leverage || ''),
        })),
        ending_and_hooks: String(parsed.ending_and_hooks || ''),
    };

    state.volumeNumber = nextVolNum;
    state.volumeOutline = outline;
    if (focusIds.length > 0) {
        const prevRecent = Array.isArray(settings.recentExploredLoreKeys) ? settings.recentExploredLoreKeys : [];
        const merged = [...focusIds, ...prevRecent.filter((k) => !focusIds.includes(k))];
        settings.recentExploredLoreKeys = merged.slice(0, 36);
        saveSettings();
    }
    await saveChatState(true);

    emitStatus({
        phase: 'planned',
        message: `《${outline.volume_title}》大纲规划完成（${outline.chapter_roadmap.length} 章，锚定 ${focusIds.length} 条核心世界书）`,
        volumeOutline: outline,
    });
    return outline;
}

function shouldRollNewVolume(state, nextChapterNumber) {
    const vol = state.volumeOutline;
    if (!vol || !Array.isArray(vol.chapter_roadmap) || vol.chapter_roadmap.length === 0) {
        return true;
    }
    const maxPlannedChapter = Math.max(...vol.chapter_roadmap.map((r) => Number(r.chapter_number) || 0));
    if (nextChapterNumber > maxPlannedChapter) {
        return true;
    }
    return false;
}

/**
 * Level-2 Planner: Generate 《章细纲》 (auto-ensuring an active 《卷/全篇大纲》 first).
 */
export async function planChapterOutline({
    overrides = {},
    userInterruptNote = '',
    forceReplanVolume = false,
    onProgress = null,
} = {}) {
    const ctx = getSTContext();
    const settings = getSettings();
    const state = getChatState();
    const framework = composePlotFramework(settings, overrides);
    const nextEpNum = (state.episodeNumber || 0) + 1;

    if (forceReplanVolume || shouldRollNewVolume(state, nextEpNum)) {
        await planVolumeOutline({ overrides, userInterruptNote, onProgress });
    }

    emitStatus({ phase: 'indexing', message: '正在刷新世界书 L1 目录与冷却状态...' });
    const wbView = await refreshWorldbookView(false, onProgress);
    const { charSummary, userPersonaSummary, foundationSummary } = collectCharacterAndFoundationContext(wbView);

    const visibleMsgs = (ctx.chat || []).filter((m) => m && !m.is_system && String(m.mes || '').trim());
    // When starting Chapter 1 on a fresh chat containing only the card's default greeting (1 message),
    // do not force the Chapter Outline to lock onto the greeting's default scene if the Volume Outline chose another stage.
    const lastMsg = (nextEpNum === 1 && visibleMsgs.length <= 1) ? null : visibleMsgs[visibleMsgs.length - 1];
    const recentProseExcerpt = lastMsg ? extractCleanProse(lastMsg.mes).slice(-1400) : '';

    const shuffledCatalogText = formatCuratedCatalogText({
        curatedEntries: wbView.curatedEntries,
        loreCooldowns: state.loreCooldowns || {},
        currentEpisodeNumber: nextEpNum,
        shuffle: true,
    });

    const vol = state.volumeOutline;
    const roadmapEntry = (vol?.chapter_roadmap || []).find((r) => Number(r.chapter_number) === nextEpNum)
        || (vol?.chapter_roadmap || [])[0]
        || null;
    const previousChapterHook = state.currentEpisode?.next_chapter_hook || '';
    const maxSelectedLore = Number(settings.maxSelectedLorePerEpisode || 6);
    const targetSections = Number(overrides.targetSectionsPerChapter || settings.targetSectionsPerChapter || 4);

    const prompt = buildChapterOutlinePrompt({
        chapterNumber: nextEpNum,
        targetSections,
        maxSelectedLore,
        framework,
        volumeOutline: vol,
        roadmapEntry,
        previousChapterHook,
        recentGameplayLog: (state.recentGameplayLog || []).slice(-3),
        initialWish: state.initialWish,
        charSummary,
        userPersonaSummary,
        foundationSummary,
        l1CatalogText: shuffledCatalogText,
        memoryChronicle: buildMemoryChroniclePrompt(state),
        livingDossier: state.livingDossier,
        recentProseExcerpt,
        styleCatalog: buildStyleCatalogForDirector(),
        userInterruptNote,
    });

    emitStatus({
        phase: 'planning',
        message: `正在撰写第 ${nextEpNum} 章《章细纲》与世界书精准选调（${framework.displayLabel}）...`,
    });

    let res;
    let parsed;
    try {
        res = await callLLM('director', [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
        ]);
        parsed = parseJsonFromLLM(res.text);
        if (!parsed || !Array.isArray(parsed.sections) || parsed.sections.length === 0) {
            throw new Error(`[AutoDirector] 导演返回章细纲缺少 sections 数组: ${res.text.slice(0, 300)}`);
        }
    } catch (err) {
        logEvent('error', 'director', `第 ${nextEpNum} 章细纲策划失败: ${err.message}`, err);
        emitStatus({ phase: 'error', message: `第 ${nextEpNum} 章细纲策划失败：${err.message}` });
        throw err;
    }

    const resolvedLoreIds = resolveLoreIdList(parsed.selected_lore_ids || [], wbView, maxSelectedLore);

    for (const key of resolvedLoreIds) {
        const prev = state.loreCooldowns[key] || { lastEpisode: 0, useCount: 0 };
        state.loreCooldowns[key] = {
            lastEpisode: nextEpNum,
            useCount: prev.useCount + 1,
        };
    }

    state.episodeNumber = nextEpNum;
    state.pendingUserSteerNote = '';
    if (!Array.isArray(state.recentGameplayLog)) state.recentGameplayLog = [];
    const innovationSummary = String(parsed.lore_fusion_and_innovation || parsed.chapter_summary || '').trim().slice(0, 120);
    if (innovationSummary) {
        state.recentGameplayLog = [
            ...state.recentGameplayLog.filter((g) => g.chapter !== nextEpNum),
            { chapter: nextEpNum, title: String(parsed.chapter_title || `第 ${nextEpNum} 章`), innovation: innovationSummary },
        ].slice(-4);
    }
    state.currentEpisode = {
        number: nextEpNum,
        volumeNumber: state.volumeNumber || 1,
        framework_label: framework.displayLabel,
        framework_overrides: {
            storyScale: framework.scale.id,
            targetVolumeChapters: framework.targetChapters,
            plotAxes: { ...framework.axes },
            customPlotNote: framework.customNote,
        },
        chapter_title: String(parsed.chapter_title || `第 ${nextEpNum} 章`),
        chapter_summary: String(parsed.chapter_summary || ''),
        selected_lore_ids: resolvedLoreIds,
        lore_fusion_and_innovation: String(parsed.lore_fusion_and_innovation || ''),
        tension_and_contrast_design: String(parsed.tension_and_contrast_design || ''),
        dossier_impact_goal: String(parsed.dossier_impact_goal || ''),
        next_chapter_hook: String(parsed.next_chapter_hook || ''),
        sections: parsed.sections.map((s, i) => ({
            section_number: Number(s.section_number) || (i + 1),
            section_title: String(s.section_title || `第 ${i + 1} 节`),
            pov: String(s.pov || ''),
            location_and_cast: String(s.location_and_cast || ''),
            plot_content: String(s.plot_content || ''),
            continuity_notes: String(s.continuity_notes || ''),
            style_modules: Array.isArray(s.style_modules) ? s.style_modules : [],
            auto_user_action: String(s.auto_user_action || ''),
        })),
        sectionIndex: 0,
        lastAdvancedFloor: -1,
        startFloor: (ctx.chat || []).length,
        completed: false,
    };

    await saveChatState(true);
    emitStatus({
        phase: 'planned',
        message: `第 ${nextEpNum} 章《${state.currentEpisode.chapter_title}》细纲完成（${state.currentEpisode.sections.length} 节，选调 ${resolvedLoreIds.length} 条世界书）`,
        episode: state.currentEpisode,
    });
    return state.currentEpisode;
}

// Backward-compatible alias
export const planNextEpisode = planChapterOutline;

/**
 * Re-plan current chapter from a mid-chapter user interrupt.
 */
export async function replanFromInterrupt(userText, { replanVolume = false } = {}) {
    const state = getChatState();
    const ep = state.currentEpisode;
    const note = ep
        ? `当前正进行到《${ep.chapter_title}》第 ${ep.sectionIndex + 1}/${ep.sections.length} 节。用户刚刚介入/改写了局势：「${userText}」。请顺势承接新局势重新策划后续章节。`
        : `用户刚刚输入新方向：「${userText}」。请以此为主轴规划剧情。`;
    return planChapterOutline({ userInterruptNote: note, forceReplanVolume: replanVolume });
}

/**
 * Handle a manual user message sent during an active chapter.
 * Respects `settings.interruptStrategy`: 'replan' vs 'steer_back'.
 */
export async function handleUserManualInterrupt(userText) {
    const settings = getSettings();
    const state = getChatState();
    const clean = String(userText || '').trim();
    const wasRunning = Boolean(state.running);
    if (wasRunning) {
        requestStopAutoRun();
    }
    if (!clean) return;
    const ep = state.currentEpisode;
    if (!ep || ep.completed) return;

    if (settings.interruptStrategy === 'steer_back') {
        state.pendingUserSteerNote = clean.slice(0, 180);
        await saveChatState();
    } else if (wasRunning) {
        state.pendingUserSteerNote = '';
        await replanFromInterrupt(clean);
    }
}

/**
 * Update Living Text Dossier from the latest generated floor (Utility tier).
 * Cleans CoT/status tags first so only real story prose enters the dossier.
 */
export async function updateLivingDossierFromFloor(floorIndex, { sectionNumber = null, totalSections = null } = {}) {
    const ctx = getSTContext();
    const state = getChatState();
    const msg = ctx.chat?.[floorIndex];
    if (!msg || msg.is_user) return state.livingDossier;

    const cleanProse = extractCleanProse(msg.mes);
    if (!cleanProse) return state.livingDossier;

    const ep = state.currentEpisode;
    const resolvedTotal = totalSections ?? (ep?.sections?.length || 1);
    const resolvedSecNum = sectionNumber ?? Math.min(resolvedTotal, (ep?.sectionIndex ?? 0) + 1);
    const prompt = buildDossierUpdatePrompt({
        previousDossier: state.livingDossier,
        latestProse: cleanProse,
        chapterTitle: ep?.chapter_title || '',
        sectionNumber: resolvedSecNum,
        totalSections: resolvedTotal,
    });

    emitStatus({ phase: 'settling', message: `正在更新第 ${floorIndex} 楼活世界档案...` });
    let trimmed = '';
    for (let attempt = 0; attempt <= 2; attempt++) {
        const res = await callLLM('settler', [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
        ]);
        trimmed = String(res.text || '').trim();
        if (trimmed.length > 40) break;
        if (attempt < 2) {
            logEvent('warn', 'settler', `第 ${floorIndex} 楼活档案输出过短 (${trimmed.length}字)，重试 (${attempt + 1}/2)`);
        }
    }

    if (trimmed.length > 40) {
        if (trimmed.length <= 2800) {
            state.livingDossier = trimmed;
        } else {
            const cut = trimmed.lastIndexOf('\n', 2800);
            state.livingDossier = trimmed.slice(0, cut > 1800 ? cut : 2800).trim();
        }
    }
    state.lastSettledFloor = floorIndex;
    state.lastSettledSwipe = msg.swipe_id || 0;
    state.lastSettledHash = simpleHash(cleanProse);
    await saveChatState(true);
    return state.livingDossier;
}

/**
 * Automatic settlement for manual chat turns (outside AutoDirector's runSingleSection).
 * Guarded by triple idempotency lock (floorIndex, swipeId, cleanProseHash) so preset switch,
 * regex refresh, or DOM re-render never double-triggers background calls.
 */
export async function handleManualChatFloorSettled(floorIndex, { onStoryboardHook = null } = {}) {
    const settings = getSettings();
    if (!settings.enabled) return { settled: false, reason: 'disabled' };
    if (_internalSectionRunning || _manualSettling) return { settled: false, reason: 'busy' };

    const ctx = getSTContext();
    const msg = ctx.chat?.[floorIndex];
    if (!msg || msg.is_user || msg.is_system) return { settled: false, reason: 'not_assistant' };

    const cleanProse = extractCleanProse(msg.mes);
    if (cleanProse.length < 60) return { settled: false, reason: 'too_short' };

    const state = getChatState();
    const swipeId = msg.swipe_id || 0;
    const proseHash = simpleHash(cleanProse);
    if (state.lastSettledFloor === floorIndex && state.lastSettledSwipe === swipeId && state.lastSettledHash === proseHash) {
        return { settled: false, reason: 'idempotent_skip' };
    }

    _manualSettling = true;
    try {
        // Advance section pointer immediately once a brand-new floor lands (guarded by lastAdvancedFloor against double-advance on swipe/regen)
        const ep = state.currentEpisode;
        let completedSecNum = null;
        if (
            ep &&
            !ep.completed &&
            Array.isArray(ep.sections) &&
            ep.sectionIndex < ep.sections.length &&
            floorIndex > (ep.lastAdvancedFloor ?? -1)
        ) {
            completedSecNum = ep.sectionIndex + 1;
            ep.sectionIndex += 1;
            ep.lastAdvancedFloor = floorIndex;
            if (state.pendingUserSteerNote) {
                state.pendingUserSteerNote = '';
            }
            await saveChatState(true);
            emitStatus({
                phase: 'section_done',
                message: `已完成《${ep.chapter_title}》第 ${completedSecNum}/${ep.sections.length} 节`,
            });
        }

        if (settings.manualChatAutoSettle) {
            try {
                await updateLivingDossierFromFloor(floorIndex, {
                    sectionNumber: completedSecNum ?? Math.max(1, ep?.sectionIndex || 1),
                    totalSections: ep?.sections?.length || 1,
                });
            } catch (err) {
                logEvent('error', 'settler', `手聊第 ${floorIndex} 楼活档案更新失败: ${err.message}`, err);
                emitStatus({ phase: 'warn', message: `第 ${floorIndex} 楼活档案更新失败（节拍已推进）：${err.message}` });
            }
        } else {
            state.lastSettledFloor = floorIndex;
            state.lastSettledSwipe = swipeId;
            state.lastSettledHash = proseHash;
        }

        if (ep && !ep.completed && Array.isArray(ep.sections) && ep.sectionIndex >= ep.sections.length) {
            try {
                await finalizeEpisodeAndFoldMemory();
            } catch (err) {
                logEvent('error', 'summarizer', `手聊本章摘要归档失败: ${err.message}`, err);
                emitStatus({ phase: 'warn', message: `本章摘要归档失败：${err.message}` });
            }
        }

        if (settings.manualChatAutoSettle && settings.storyboard?.enabled && settings.storyboard?.autoTriggerAfterBeat && typeof onStoryboardHook === 'function') {
            try {
                emitStatus({ phase: 'illustrating', message: `正在为第 ${floorIndex} 楼生成多分镜与 NovelAI v5 配图...` });
                const rec = await onStoryboardHook(floorIndex);
                emitStatus({ phase: 'illustrated', message: `第 ${floorIndex} 楼已完成 ${rec?.panels?.length || 0} 张插图渲染` });
            } catch (err) {
                logEvent('error', 'storyboard', `手聊第 ${floorIndex} 楼生图失败: ${err.message}`, err);
                emitStatus({ phase: 'warn', message: `第 ${floorIndex} 楼生图失败（已保留正文）：${err.message}` });
            }
        }

        captureFloorSnapshot(floorIndex, swipeId);
        await saveChatState(true);
        emitStatus({ phase: 'idle', message: `已结算第 ${floorIndex} 楼` });
        return { settled: true, floorIndex, proseHash };
    } finally {
        _manualSettling = false;
    }
}

/**
 * 3-Tier Memory Folding: L2 Episode Leaf Summary + Non-destructive floor hiding + L3 Volume Meta-Summary.
 */
export async function finalizeEpisodeAndFoldMemory() {
    const ctx = getSTContext();
    const settings = getSettings();
    const state = getChatState();
    const ep = state.currentEpisode;
    if (!ep) return null;

    const startFloor = Math.max(0, Number(ep.startFloor || 0));
    const endFloor = Math.max(startFloor, (ctx.chat?.length || 1) - 1);
    const floorTexts = [];
    for (let i = startFloor; i <= endFloor; i++) {
        const m = ctx.chat?.[i];
        if (m && !m.is_user) {
            const cleaned = extractCleanProse(m.mes);
            if (cleaned) floorTexts.push(cleaned);
        }
    }

    if (floorTexts.length === 0) return null;

    emitStatus({ phase: 'summarizing', message: `正在提炼《${ep.chapter_title}》章节叶摘要...` });
    const prompt = buildEpisodeSummaryPrompt({
        chapterTitle: ep.chapter_title,
        chapterSummary: ep.chapter_summary,
        floorTexts,
        livingDossier: state.livingDossier,
    });

    let res;
    try {
        res = await callLLM('summarizer', [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
        ]);
    } catch (err) {
        logEvent('error', 'summarizer', `章节叶摘要生成失败: ${err.message}`, err);
        emitStatus({ phase: 'error', message: `章节摘要生成失败：${err.message}` });
        throw err;
    }

    const leaf = {
        episodeNumber: ep.number,
        title: ep.chapter_title,
        startFloor,
        endFloor,
        summary: res.text.trim(),
        hidden: false,
    };
    state.episodeSummaries.push(leaf);
    ep.completed = true;

    if (settings.autoHideOldFloors && Array.isArray(ctx.chat)) {
        const keepK = Math.max(2, Number(settings.workingWindowFloors || 5));
        const hideBeforeIdx = Math.max(0, ctx.chat.length - keepK);
        let hiddenAny = false;
        for (let i = 1; i < hideBeforeIdx; i++) {
            const m = ctx.chat[i];
            if (m && !m.is_system) {
                m.is_system = true;
                m.extra = m.extra || {};
                m.extra.ad_folded_hidden = true;
                hiddenAny = true;
            }
        }
        if (hiddenAny) {
            leaf.hidden = true;
            if (typeof ctx.saveChat === 'function') await ctx.saveChat();
        }
    }

    const threshold = Math.max(3, Number(settings.metaSummaryThresholdEpisodes || 5));
    if (state.episodeSummaries.length >= threshold) {
        emitStatus({ phase: 'meta_summarizing', message: '章节叶摘要已达阈值，正在二次压缩为卷级元总结...' });
        const foldCount = Math.max(2, state.episodeSummaries.length - 2);
        const batch = state.episodeSummaries.slice(0, foldCount);
        const metaPrompt = buildMetaSummaryPrompt(batch);
        const metaRes = await callLLM('summarizer', [
            { role: 'system', content: metaPrompt.system },
            { role: 'user', content: metaPrompt.user },
        ]);
        const range = `第 ${batch[0].episodeNumber}–${batch[batch.length - 1].episodeNumber} 章`;
        state.volumeMetaSummaries.push({
            range,
            summary: metaRes.text.trim(),
        });
        state.episodeSummaries = state.episodeSummaries.slice(foldCount);
    }

    await saveChatState(true);
    emitStatus({ phase: 'episode_done', message: `《${ep.chapter_title}》归档与记忆折叠完成`, summary: leaf });
    return leaf;
}

export async function unhideAllFoldedFloors() {
    const ctx = getSTContext();
    let count = 0;
    for (const m of ctx.chat || []) {
        if (m?.extra?.ad_folded_hidden && m.is_system) {
            m.is_system = false;
            delete m.extra.ad_folded_hidden;
            count++;
        }
    }
    if (count > 0 && typeof ctx.saveChat === 'function') {
        await ctx.saveChat();
    }
    return count;
}

async function triggerSingleWriterFloor(autoUserText = null) {
    const ctx = getSTContext();
    const prevLen = (ctx.chat || []).length;

    const textarea = document.getElementById('send_textarea');
    const sendBtn = document.getElementById('send_but');
    const prevTextareaVal = textarea ? textarea.value : '';

    if (autoUserText && textarea && sendBtn) {
        textarea.value = autoUserText;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (textarea && sendBtn) {
        textarea.value = '';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (autoUserText) {
        const userMsg = {
            name: ctx.name1 || 'User',
            is_user: true,
            is_system: false,
            send_date: new Date().toISOString(),
            mes: autoUserText,
            extra: { ad_auto_user: true },
        };
        ctx.chat.push(userMsg);
        if (typeof ctx.addOneMessage === 'function') {
            ctx.addOneMessage(userMsg);
        }
    }

    const beforeAssistantLen = (ctx.chat || []).length + (autoUserText && textarea && sendBtn ? 1 : 0);

    const donePromise = new Promise((resolve, reject) => {
        let settled = false;
        let hasStarted = false;
        let receivedNewFloor = false;
        let endTimer = null;

        const cleanup = () => {
            if (endTimer) clearTimeout(endTimer);
            ctx.eventSource.removeListener(ctx.eventTypes.GENERATION_STARTED, onStarted);
            ctx.eventSource.removeListener(ctx.eventTypes.MESSAGE_RECEIVED, onMsgReceived);
            ctx.eventSource.removeListener(ctx.eventTypes.GENERATION_ENDED, onEnded);
            ctx.eventSource.removeListener(ctx.eventTypes.GENERATION_STOPPED, onStopped);
        };
        const finish = (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (err) reject(err);
            else resolve();
        };
        const onStarted = () => { hasStarted = true; };
        const onMsgReceived = (mesId) => {
            if (Number(mesId) >= beforeAssistantLen) receivedNewFloor = true;
        };
        const onEnded = () => {
            if (!hasStarted) return;
            if (receivedNewFloor) {
                finish(null);
            } else {
                if (endTimer) clearTimeout(endTimer);
                endTimer = setTimeout(() => finish(null), 1500);
            }
        };
        const onStopped = () => {
            if (!hasStarted) return;
            finish(new Error('生成被用户或系统中止'));
        };

        ctx.eventSource.on(ctx.eventTypes.GENERATION_STARTED, onStarted);
        if (ctx.eventTypes.MESSAGE_RECEIVED) {
            ctx.eventSource.on(ctx.eventTypes.MESSAGE_RECEIVED, onMsgReceived);
        }
        ctx.eventSource.on(ctx.eventTypes.GENERATION_ENDED, onEnded);
        ctx.eventSource.on(ctx.eventTypes.GENERATION_STOPPED, onStopped);
    });

    if (sendBtn) {
        setTimeout(() => sendBtn.click(), 0);
    } else {
        await ctx.generate('normal', { automatic_trigger: true });
    }

    await donePromise;
    for (let i = 0; i < 10; i++) {
        if ((getSTContext().chat || []).length > beforeAssistantLen) break;
        await new Promise((r) => setTimeout(r, 200));
    }

    if (textarea && prevTextareaVal && !autoUserText) {
        textarea.value = prevTextareaVal;
    }

    const latestCtx = getSTContext();
    const newLen = (latestCtx.chat || []).length;
    if (newLen <= beforeAssistantLen) {
        throw new Error(`主模型未能追加新楼层 (chat.length 未增长: ${prevLen} -> ${newLen})`);
    }
    const floorIndex = newLen - 1;
    return { floorIndex, message: latestCtx.chat[floorIndex] };
}

/**
 * Execute one Section end-to-end.
 */
export async function runSingleSection({ onProgress = null, onStoryboardHook = null } = {}) {
    if (_internalSectionRunning) {
        throw new Error('当前节正在生成或结算中，请稍候完成后再点击。');
    }
    const settings = getSettings();
    const state = getChatState();

    _internalSectionRunning = true;
    try {
        if (!state.currentEpisode || state.currentEpisode.completed || state.currentEpisode.sectionIndex >= state.currentEpisode.sections.length) {
            await planChapterOutline({ onProgress });
        }

        const ep = state.currentEpisode;
        const secIdx = ep.sectionIndex;
        const section = ep.sections[secIdx];
        const autoUserText = settings.autoRunMode === 'auto_user' ? buildAutoUserActionFallback(section) : null;

        emitStatus({
            phase: 'writing',
            message: `正在执笔《${ep.chapter_title}》第 ${secIdx + 1}/${ep.sections.length} 节：${section.section_title}...`,
            section,
        });

        let floorIndex = -1;
        let message = null;
        const maxAttempts = 1 + Math.max(0, Number(settings.maxRetriesOnRefusal || 1));

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const res = await triggerSingleWriterFloor(attempt === 1 ? autoUserText : null);
            floorIndex = res.floorIndex;
            message = res.message;

            const check = detectRefusalOrTruncation(extractCleanProse(message.mes), {
                minChars: Number(settings.minProseChars || 600),
            });
            if (!check.refused && !check.truncated) {
                break;
            }
            if (attempt < maxAttempts) {
                emitStatus({
                    phase: 'retrying',
                    message: `第 ${floorIndex} 楼检测到异常（${check.reason}），删除该楼并重试 (${attempt}/${maxAttempts})...`,
                });
                const ctx = getSTContext();
                if (typeof ctx.deleteLastMessage === 'function') {
                    await ctx.deleteLastMessage();
                } else {
                    ctx.chat.pop();
                }
            } else {
                throw new Error(`第 ${floorIndex} 楼执笔未通过质量门禁（${check.reason}）。如触发破甲失败/截断，请检查破甲插件挡位或模型配置。`);
            }
        }

        // Advance & persist section pointer IMMEDIATELY once prose floor lands so downstream dossier/image errors can NEVER stall sectionIndex!
        state.turnCount = (state.turnCount || 0) + 1;
        state.pendingUserSteerNote = '';
        ep.sectionIndex = secIdx + 1;
        ep.lastAdvancedFloor = floorIndex;
        const cleanProse = extractCleanProse(message?.mes || '');
        const swipeId = message?.swipe_id || 0;
        await saveChatState(true);
        emitStatus({
            phase: 'section_done',
            message: `已完成《${ep.chapter_title}》第 ${secIdx + 1}/${ep.sections.length} 节`,
        });

        const interval = Math.max(1, Number(settings.dossierUpdateInterval || 1));
        const isLastSection = secIdx >= ep.sections.length - 1;
        if (isLastSection || state.turnCount % interval === 0) {
            try {
                await updateLivingDossierFromFloor(floorIndex, {
                    sectionNumber: secIdx + 1,
                    totalSections: ep.sections.length,
                });
            } catch (err) {
                logEvent('error', 'settler', `第 ${floorIndex} 楼活档案更新失败: ${err.message}`, err);
                state.lastSettledFloor = floorIndex;
                state.lastSettledSwipe = swipeId;
                state.lastSettledHash = simpleHash(cleanProse);
                emitStatus({ phase: 'warn', message: `第 ${floorIndex} 楼活档案更新失败（已进入下一节）：${err.message}` });
            }
        } else {
            state.lastSettledFloor = floorIndex;
            state.lastSettledSwipe = swipeId;
            state.lastSettledHash = simpleHash(cleanProse);
        }

        if (settings.storyboard?.enabled && settings.storyboard?.autoTriggerAfterBeat && typeof onStoryboardHook === 'function') {
            try {
                emitStatus({ phase: 'illustrating', message: `正在为第 ${floorIndex} 楼生成多分镜与 NovelAI v5 配图...` });
                const rec = await onStoryboardHook(floorIndex);
                emitStatus({ phase: 'illustrated', message: `第 ${floorIndex} 楼已完成 ${rec?.panels?.length || 0} 张插图渲染` });
            } catch (err) {
                logEvent('error', 'storyboard', `第 ${floorIndex} 楼自动生图失败: ${err.message}`, err);
                emitStatus({ phase: 'warn', message: `第 ${floorIndex} 楼生图失败（已保留正文）：${err.message}` });
            }
        }

        let episodeSummary = null;
        if (ep.sectionIndex >= ep.sections.length) {
            episodeSummary = await finalizeEpisodeAndFoldMemory();
        }

        captureFloorSnapshot(floorIndex, swipeId);
        await saveChatState(true);
        if (!state.running) {
            emitStatus({
                phase: 'idle',
                message: ep.completed
                    ? `《${ep.chapter_title}》全章完结，准备进入下一章`
                    : `已完成第 ${secIdx + 1}/${ep.sections.length} 节，下一节：${ep.sections[ep.sectionIndex]?.section_title || ''}`,
            });
        }

        return {
            floorIndex,
            proseLength: cleanProse.length,
            sectionNumber: secIdx + 1,
            totalSections: ep.sections.length,
            episodeCompleted: ep.completed,
            episodeSummary,
        };
    } catch (err) {
        emitStatus({ phase: 'error', message: `执行中断：${err.message}` });
        throw err;
    } finally {
        _internalSectionRunning = false;
    }
}

// Backward-compatible alias
export const runSingleBeat = runSingleSection;

/**
 * Full Auto-Run State Machine.
 */
export async function startAutoRunLoop({ maxSections = null, maxBeats = null, targetEpisodes = null, onProgress = null, onStoryboardHook = null } = {}) {
    const settings = getSettings();
    const state = getChatState();
    if (state.running) {
        throw new Error('AutoDirector 已在全自动连载中。');
    }

    _autoRunStopRequested = false;
    state.running = true;
    const epTarget = targetEpisodes ?? Number(settings.targetEpisodes || 1);
    const secCap = maxSections ?? maxBeats ?? Number(settings.maxAutoTurns || 12);
    let episodesCompletedNow = 0;
    let sectionsRunNow = 0;
    const results = [];

    emitStatus({ phase: 'running', message: `启动全自动连载（目标 ${epTarget} 章，上限 ${secCap} 节）` });

    let loopFailed = false;
    try {
        while (!_autoRunStopRequested && sectionsRunNow < secCap && episodesCompletedNow < epTarget) {
            const secRes = await runSingleSection({ onProgress, onStoryboardHook });
            results.push(secRes);
            sectionsRunNow++;

            if (secRes.episodeCompleted) {
                episodesCompletedNow++;
                if (settings.autoRunMode === 'co_create' && episodesCompletedNow < epTarget) {
                    emitStatus({ phase: 'paused_cocreate', message: '本章完结，半自动共创模式已暂停，等待你的下一章指示。' });
                    break;
                }
            }
        }
    } catch (err) {
        loopFailed = true;
        logEvent('error', 'autorun', `全自动连载中断: ${err.message}`, err);
        emitStatus({ phase: 'error', message: `全自动连载中断：${err.message}` });
        throw err;
    } finally {
        state.running = false;
        await saveChatState(true);
        if (!loopFailed) {
            emitStatus({
                phase: 'idle',
                message: _autoRunStopRequested
                    ? `已暂停连载（本次共完成 ${sectionsRunNow} 节 / ${episodesCompletedNow} 章）`
                    : `连载任务完成（本次共完成 ${sectionsRunNow} 节 / ${episodesCompletedNow} 章）`,
            });
        }
    }

    return { sectionsRunNow, episodesCompletedNow, results };
}

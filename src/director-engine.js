import {
    captureFloorSnapshot,
    getChatState,
    getSettings,
    getSTContext,
    saveChatState,
} from './storage.js';
import { callLLM, detectRefusalOrTruncation, parseJsonFromLLM } from './llm-client.js';
import {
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
    buildDirectorPlanPrompt,
    buildDossierUpdatePrompt,
    buildEpisodeSummaryPrompt,
    buildMetaSummaryPrompt,
    buildWriterBeatCard,
} from './prompts.js';
import { detectMacroPresence, locatePromptAnchors } from './preset-compat.js';
import { resolvePlotModeConfig } from './plot-modes.js';

let _cachedWorldbookView = null;
let _autoRunStopRequested = false;
let _statusListeners = new Set();

export function onStatusChange(fn) {
    _statusListeners.add(fn);
    return () => _statusListeners.delete(fn);
}

function emitStatus(statusObj) {
    for (const fn of _statusListeners) {
        try {
            fn(statusObj);
        } catch (err) {
            console.warn('[AutoDirector] status listener error:', err);
        }
    }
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
    if (forceRebuild) {
        await ensureWorldbookIndex({ forceRebuild: true, onProgress });
    }
    const state = getChatState();
    _cachedWorldbookView = await getWorldbookView({
        loreCooldowns: state.loreCooldowns || {},
        currentEpisodeNumber: (state.episodeNumber || 0) + 1,
    });
    return _cachedWorldbookView;
}

export function getCachedWorldbookView() {
    return _cachedWorldbookView;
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
    const beat = ep?.beats?.[ep.beatIndex] || null;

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
    const dynamicStyleBlock = beat ? buildDynamicBeatStylePrompt(beat.style_modules || []) : '';

    let directorBlock = '';
    if (ep && beat) {
        const plotModeConfig = resolvePlotModeConfig(settings, ep.plot_mode_id || null);
        directorBlock = buildWriterBeatCard({
            episode: ep,
            beat,
            beatIndex: ep.beatIndex,
            totalBeats: ep.beats.length,
            livingDossier: state.livingDossier,
            autoRunMode: settings.autoRunMode,
            initialWish: state.initialWish,
            plotModeConfig,
        });
    } else if (state.livingDossier) {
        directorBlock = `### 【AutoDirector 幕后活世界档案】\n${state.livingDossier}`;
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
        directorMarker: directorBlock ? '### 【AutoDirector 本拍导演指令】' : '',
    };
}

/**
 * Prefix-Cache-Friendly injection into CHAT_COMPLETION_PROMPT_READY.
 * Static region -> BEFORE handshake / chatHistory-0.
 * Dynamic region (@D0) -> AFTER chatHistory-last, strictly BEFORE preset tail (CoT / closing-lock / Prefill).
 */
export async function handleChatCompletionPromptReady(eventData, promptManagerRef = null) {
    const settings = getSettings();
    if (!settings.enabled) return;
    if (!eventData || !Array.isArray(eventData.chat)) return;

    // Ensure worldbook cache is populated before injection (never fire LLM indexing during dryRun previews)
    if (!_cachedWorldbookView && settings.takeoverWorldbook && !eventData.dryRun) {
        try {
            await refreshWorldbookView(false);
        } catch (err) {
            console.warn('[AutoDirector] Lazy worldbook view refresh failed:', err);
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
 * Plan a brand-new Episode (Volume Blueprint update + Cross-Dimensional Lore Curation + 5-8 Beat Script)
 * via Frontier Creative model (called ONCE per Episode).
 */
export async function planNextEpisode({ plotMode = null, userInterruptNote = '', onProgress = null } = {}) {
    const ctx = getSTContext();
    const settings = getSettings();
    const state = getChatState();
    const plotModeConfig = resolvePlotModeConfig(settings, plotMode);

    emitStatus({ phase: 'indexing', message: '正在检查/构建世界书 L1 语义索引...' });
    const wbView = await refreshWorldbookView(false, onProgress);

    const nextEpNum = (state.episodeNumber || 0) + 1;
    const char = ctx.characters?.[ctx.characterId];
    const charSummary = [
        char?.name ? `角色卡名：${char.name}` : '',
        char?.description ? `描述：${String(char.description).slice(0, 1200)}` : '',
        char?.personality ? `性格：${String(char.personality).slice(0, 500)}` : '',
        char?.scenario ? `初始情景：${String(char.scenario).slice(0, 600)}` : '',
    ].filter(Boolean).join('\n');

    const foundationSummary = wbView.foundationEntries
        .map(({ entry, rec }) => `【${rec?.title || entry.comment}】${entry.content.slice(0, 900)}`)
        .join('\n\n')
        .slice(0, 3200);

    const visibleMsgs = (ctx.chat || []).filter((m) => m && !m.is_system && String(m.mes || '').trim());
    const lastMsg = visibleMsgs[visibleMsgs.length - 1];
    const recentProseExcerpt = lastMsg ? String(lastMsg.mes).slice(-1400) : '';

    const shuffledCatalogText = formatCuratedCatalogText({
        curatedEntries: wbView.curatedEntries,
        loreCooldowns: state.loreCooldowns || {},
        currentEpisodeNumber: nextEpNum,
        shuffle: true,
    });

    const prompt = buildDirectorPlanPrompt({
        episodeNumber: nextEpNum,
        targetBeats: Number(settings.targetBeatsPerEpisode || 5),
        plotModeConfig,
        initialWish: state.initialWish,
        charSummary,
        foundationSummary,
        l1CatalogText: shuffledCatalogText,
        volumeBlueprint: state.volumeBlueprint,
        memoryChronicle: buildMemoryChroniclePrompt(state),
        livingDossier: state.livingDossier,
        recentProseExcerpt,
        styleCatalog: buildStyleCatalogForDirector(),
        userInterruptNote,
    });

    emitStatus({ phase: 'planning', message: `正在以【${plotModeConfig.name}】模式策划第 ${nextEpNum} 章剧本与世界书选调...` });
    const res = await callLLM('director', [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
    ]);

    const parsed = parseJsonFromLLM(res.text);
    if (!parsed || !Array.isArray(parsed.beats) || parsed.beats.length === 0) {
        throw new Error(`[AutoDirector] 导演返回剧本缺少 beats 数组: ${res.text.slice(0, 300)}`);
    }

    // Validate selected_lore_ids against actual managed keys (allow fuzzy match on uid/title if LLM shortened an id)
    const maxLore = Number(settings.maxSelectedLorePerEpisode || 5);
    const resolvedLoreIds = [];
    for (const rawId of parsed.selected_lore_ids || []) {
        const s = String(rawId || '').trim();
        if (!s) continue;
        if (wbView.entryByKey.has(s)) {
            resolvedLoreIds.push(s);
        } else {
            const match = wbView.entries.find(
                (e) => String(e.uid) === s || e.key.endsWith(`::${s}`) || e.comment === s
            );
            if (match) resolvedLoreIds.push(match.key);
        }
        if (resolvedLoreIds.length >= maxLore) break;
    }

    // Update lore cooldown table
    for (const key of resolvedLoreIds) {
        const prev = state.loreCooldowns[key] || { lastEpisode: 0, useCount: 0 };
        state.loreCooldowns[key] = {
            lastEpisode: nextEpNum,
            useCount: prev.useCount + 1,
        };
    }

    if (parsed.volume_blueprint) {
        state.volumeBlueprint = parsed.volume_blueprint;
    }
    state.episodeNumber = nextEpNum;
    state.currentEpisode = {
        number: nextEpNum,
        plot_mode_id: plotModeConfig.id,
        plot_mode_name: plotModeConfig.name,
        episode_title: String(parsed.episode_title || `第 ${nextEpNum} 章`),
        episode_premise: String(parsed.episode_premise || ''),
        world_impact_goal: String(parsed.world_impact_goal || ''),
        selected_lore_ids: resolvedLoreIds,
        lore_combination_notes: String(parsed.lore_combination_notes || ''),
        gameplay_expansion_notes: String(parsed.gameplay_expansion_notes || ''),
        beats: parsed.beats.map((b, i) => ({
            beat_number: b.beat_number || i + 1,
            beat_title: String(b.beat_title || `第 ${i + 1} 拍`),
            pov: String(b.pov || ''),
            stage_intensity: String(b.stage_intensity || ''),
            scene_setting: String(b.scene_setting || ''),
            scene_goal: String(b.scene_goal || ''),
            obstacle_and_twist: String(b.obstacle_and_twist || ''),
            required_continuity: String(b.required_continuity || ''),
            stop_line: String(b.stop_line || ''),
            style_modules: Array.isArray(b.style_modules) ? b.style_modules : [],
            auto_user_action: String(b.auto_user_action || ''),
        })),
        beatIndex: 0,
        startFloor: (ctx.chat || []).length,
        completed: false,
    };

    await saveChatState(true);
    emitStatus({
        phase: 'planned',
        message: `第 ${nextEpNum} 章《${state.currentEpisode.episode_title}》策划完成（${state.currentEpisode.beats.length} 拍，选调 ${resolvedLoreIds.length} 条世界书）`,
        episode: state.currentEpisode,
    });
    return state.currentEpisode;
}

/**
 * Re-plan remaining beats of the current Episode when the user interrupts or alters the situation mid-episode.
 */
export async function replanFromInterrupt(userText) {
    const state = getChatState();
    const ep = state.currentEpisode;
    const note = ep
        ? `当前正进行到《${ep.episode_title}》第 ${ep.beatIndex + 1}/${ep.beats.length} 拍。用户刚刚介入/改写了局势：「${userText}」。请顺势承接新局势重新策划后续节拍。`
        : `用户刚刚输入新方向：「${userText}」。请以此为主轴策划本章。`;
    return planNextEpisode({ userInterruptNote: note });
}

/**
 * Update Living Text Dossier from the latest generated floor (Utility tier).
 */
export async function updateLivingDossierFromFloor(floorIndex) {
    const ctx = getSTContext();
    const state = getChatState();
    const msg = ctx.chat?.[floorIndex];
    if (!msg || msg.is_user || !String(msg.mes || '').trim()) return state.livingDossier;

    const ep = state.currentEpisode;
    const prompt = buildDossierUpdatePrompt({
        previousDossier: state.livingDossier,
        latestProse: String(msg.mes).trim(),
        episodeTitle: ep?.episode_title || '',
        beatNumber: (ep?.beatIndex ?? 0) + 1,
        totalBeats: ep?.beats?.length || 1,
    });

    emitStatus({ phase: 'settling', message: `正在更新第 ${floorIndex} 楼活世界档案...` });
    const res = await callLLM('settler', [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
    ]);

    if (res.text && res.text.length > 40) {
        const trimmed = res.text.trim();
        if (trimmed.length <= 2800) {
            state.livingDossier = trimmed;
        } else {
            const cut = trimmed.lastIndexOf('\n', 2800);
            state.livingDossier = trimmed.slice(0, cut > 1800 ? cut : 2800).trim();
        }
    }
    await saveChatState(true);
    return state.livingDossier;
}

/**
 * 3-Tier Memory Folding (柏宝书-style):
 * 1. Generate L2 Episode Leaf Summary for the completed Episode.
 * 2. Mark old floors outside Working Window K as is_system=true (hidden from LLM, readable in UI).
 * 3. If L2 Episode Summaries exceed threshold, compress earliest ones into an L3 Volume Meta-Summary.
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
        if (m && !m.is_user && String(m.mes || '').trim()) {
            floorTexts.push(String(m.mes).trim());
        }
    }

    if (floorTexts.length === 0) return null;

    emitStatus({ phase: 'summarizing', message: `正在提炼《${ep.episode_title}》章节叶摘要...` });
    const prompt = buildEpisodeSummaryPrompt({
        episodeTitle: ep.episode_title,
        episodePremise: ep.episode_premise,
        floorTexts,
        livingDossier: state.livingDossier,
    });

    const res = await callLLM('summarizer', [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
    ]);

    const leaf = {
        episodeNumber: ep.number,
        title: ep.episode_title,
        startFloor,
        endFloor,
        summary: res.text.trim(),
        hidden: false,
    };
    state.episodeSummaries.push(leaf);
    ep.completed = true;

    // Auto-hide old floors outside Working Window K (non-destructive is_system=true)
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

    // L3 Volume Meta-Summary compression (summary of summaries)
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
    emitStatus({ phase: 'episode_done', message: `《${ep.episode_title}》归档与记忆折叠完成`, summary: leaf });
    return leaf;
}

/**
 * Unhide all floors previously folded by AutoDirector.
 */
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

/**
 * Trigger a single SillyTavern prose generation turn natively via #send_but (keeping ST's pure native call stack
 * so external jailbreak plugins like 双马尾插件 treat every beat as a genuine main-story turn) and wait for completion.
 */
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
        // Pure Novel Stream mode: empty textarea -> ST's sendTextareaMessage triggers Generate('normal') without adding any User bubble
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
        const onStarted = () => {
            hasStarted = true;
        };
        const onMsgReceived = (mesId) => {
            if (Number(mesId) >= beforeAssistantLen) {
                receivedNewFloor = true;
            }
        };
        const onEnded = () => {
            if (!hasStarted) return; // Ignore stale GENERATION_ENDED from prior turns
            if (receivedNewFloor) {
                finish(null);
            } else {
                // Allow ST's streamingProcessor/saveReply microtasks to commit chat.push before concluding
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
        // Dispatch native click in a fresh macrotask so AutoDirector is NOT on fetch()'s stack trace
        setTimeout(() => sendBtn.click(), 0);
    } else {
        await ctx.generate('normal', { automatic_trigger: true });
    }

    await donePromise;
    // Allow ST's post-generation saveReply / DOM flush microtasks to settle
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
    const newMsg = latestCtx.chat[floorIndex];
    return { floorIndex, message: newMsg };
}

/**
 * Execute one Beat end-to-end:
 * Ensure Episode planned -> Write Beat prose -> Check refusal/truncation -> Update Living Dossier -> Capture Snapshot -> Optional Storyboard -> Advance Beat / Fold Episode.
 */
export async function runSingleBeat({ onProgress = null, onStoryboardHook = null } = {}) {
    const settings = getSettings();
    const state = getChatState();

    if (!state.currentEpisode || state.currentEpisode.completed || state.currentEpisode.beatIndex >= state.currentEpisode.beats.length) {
        await planNextEpisode({ onProgress });
    }

    const ep = state.currentEpisode;
    const beatIdx = ep.beatIndex;
    const beat = ep.beats[beatIdx];
    const autoUserText = settings.autoRunMode === 'auto_user' ? buildAutoUserActionFallback(beat) : null;

    emitStatus({
        phase: 'writing',
        message: `正在执笔《${ep.episode_title}》第 ${beatIdx + 1}/${ep.beats.length} 拍：${beat.beat_title}...`,
        beat,
    });

    let floorIndex = -1;
    let message = null;
    const maxAttempts = 1 + Math.max(0, Number(settings.maxRetriesOnRefusal || 1));

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const res = await triggerSingleWriterFloor(attempt === 1 ? autoUserText : null);
        floorIndex = res.floorIndex;
        message = res.message;

        const check = detectRefusalOrTruncation(message.mes, {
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

    state.turnCount = (state.turnCount || 0) + 1;

    // Update Living Text Dossier every N beats (always update on the final beat of an episode)
    const interval = Math.max(1, Number(settings.dossierUpdateInterval || 1));
    const isLastBeat = beatIdx >= ep.beats.length - 1;
    if (isLastBeat || state.turnCount % interval === 0) {
        await updateLivingDossierFromFloor(floorIndex);
    }

    // Optional Storyboard + NovelAI v5 trigger
    if (settings.storyboard?.enabled && settings.storyboard?.autoTriggerAfterBeat && typeof onStoryboardHook === 'function') {
        try {
            emitStatus({ phase: 'illustrating', message: `正在为第 ${floorIndex} 楼生成多分镜与 NovelAI v5 配图...` });
            await onStoryboardHook(floorIndex);
        } catch (err) {
            console.error('[AutoDirector] Auto storyboard failed:', err);
            emitStatus({ phase: 'warn', message: `第 ${floorIndex} 楼生图失败（已保留正文）：${err.message}` });
        }
    }

    // Advance beat pointer
    ep.beatIndex = beatIdx + 1;
    let episodeSummary = null;
    if (ep.beatIndex >= ep.beats.length) {
        episodeSummary = await finalizeEpisodeAndFoldMemory();
    }

    captureFloorSnapshot(floorIndex, message?.swipe_id || 0);
    await saveChatState(true);

    return {
        floorIndex,
        proseLength: String(message?.mes || '').length,
        beatNumber: beatIdx + 1,
        totalBeats: ep.beats.length,
        episodeCompleted: ep.completed,
        episodeSummary,
    };
}

/**
 * Full Auto-Run State Machine: runs Beats & Episodes autonomously until target reached or user pauses.
 */
export async function startAutoRunLoop({ maxBeats = null, targetEpisodes = null, onProgress = null, onStoryboardHook = null } = {}) {
    const settings = getSettings();
    const state = getChatState();
    if (state.running) {
        throw new Error('AutoDirector 已在全自动连载中。');
    }

    _autoRunStopRequested = false;
    state.running = true;
    const epTarget = targetEpisodes ?? Number(settings.targetEpisodes || 1);
    const beatCap = maxBeats ?? Number(settings.maxAutoTurns || 12);
    let episodesCompletedNow = 0;
    let beatsRunNow = 0;
    const results = [];

    emitStatus({ phase: 'running', message: `启动全自动连载（目标 ${epTarget} 章，上限 ${beatCap} 拍）` });

    try {
        while (!_autoRunStopRequested && beatsRunNow < beatCap && episodesCompletedNow < epTarget) {
            const beatRes = await runSingleBeat({ onProgress, onStoryboardHook });
            results.push(beatRes);
            beatsRunNow++;

            if (beatRes.episodeCompleted) {
                episodesCompletedNow++;
                if (settings.autoRunMode === 'co_create' && episodesCompletedNow < epTarget) {
                    emitStatus({ phase: 'paused_cocreate', message: '本章完结，半自动共创模式已暂停，等待你的下一章指示。' });
                    break;
                }
            }
        }
    } finally {
        state.running = false;
        await saveChatState(true);
        emitStatus({
            phase: 'idle',
            message: _autoRunStopRequested
                ? `已暂停连载（本次共完成 ${beatsRunNow} 拍 / ${episodesCompletedNow} 章）`
                : `连载任务完成（本次共完成 ${beatsRunNow} 拍 / ${episodesCompletedNow} 章）`,
        });
    }

    return { beatsRunNow, episodesCompletedNow, results };
}

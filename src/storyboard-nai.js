import { DEFAULT_STORYBOARD_DIRECTOR_PROMPT, DEFAULT_NAI_NEGATIVE } from './constants.js';
import { getActiveArtStylePreset } from './presets/art-styles.js';
import { getChatState, getSettings, getSTContext, idbGet, idbPut, saveChatState, simpleHash } from './storage.js';
import { callLLM, parseJsonFromLLM } from './llm-client.js';
import { extractCleanProse } from './text-utils.js';
import { emitStatus, logEvent } from './logger.js';

/**
 * Minimal, dependency-free ZIP extractor supporting Stored (method 0) and Deflate (method 8 via browser DecompressionStream).
 * NovelAI /ai/generate-image returns a standard ZIP containing image_0.png.
 */
async function unzipFirstImage(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    let offset = 0;

    while (offset + 30 <= bytes.length) {
        const sig = view.getUint32(offset, true);
        if (sig !== 0x04034b50) break;

        const method = view.getUint16(offset + 8, true);
        let compSize = view.getUint32(offset + 18, true);
        const nameLen = view.getUint16(offset + 26, true);
        const extraLen = view.getUint16(offset + 28, true);
        const nameStart = offset + 30;
        const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLen));
        const dataStart = nameStart + nameLen + extraLen;

        if (compSize === 0) {
            let scan = dataStart;
            while (scan + 4 <= bytes.length) {
                const s = view.getUint32(scan, true);
                if (s === 0x08074b50 || s === 0x02014b50 || s === 0x04034b50) break;
                scan++;
            }
            compSize = scan - dataStart;
        }

        const compData = bytes.subarray(dataStart, dataStart + compSize);
        if (/\.(png|jpe?g|webp)$/i.test(name)) {
            let rawBytes;
            if (method === 0) {
                rawBytes = compData;
            } else if (method === 8) {
                const ds = new DecompressionStream('deflate-raw');
                const writer = ds.writable.getWriter();
                writer.write(compData);
                writer.close();
                const outBuf = await new Response(ds.readable).arrayBuffer();
                rawBytes = new Uint8Array(outBuf);
            } else {
                throw new Error(`Unsupported ZIP compression method: ${method}`);
            }

            let binary = '';
            for (let i = 0; i < rawBytes.length; i += 32768) {
                binary += String.fromCharCode(...rawBytes.subarray(i, i + 32768));
            }
            const ext = name.split('.').pop().toLowerCase();
            const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
            return { dataUrl: `data:${mime};base64,${btoa(binary)}`, filename: name };
        }

        offset = dataStart + compSize;
    }

    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 32768) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
        }
        return { dataUrl: `data:image/png;base64,${btoa(binary)}`, filename: 'image_0.png' };
    }

    throw new Error('NovelAI 响应中未找到有效图片（非标准 ZIP 或 PNG）');
}

function parseSize(sizeStr, fallbackW, fallbackH) {
    const m = String(sizeStr || '').match(/(\d+)\s*[x×X]\s*(\d+)/);
    if (!m) return { width: fallbackW, height: fallbackH };
    const w = Math.max(256, Math.min(2048, Math.round(Number(m[1]) / 64) * 64));
    const h = Math.max(256, Math.min(2048, Math.round(Number(m[2]) / 64) * 64));
    return { width: w, height: h };
}

function normalizeNaiUrl(baseUrl) {
    const clean = String(baseUrl || 'https://image.novelai.net').trim().replace(/\/+$/, '');
    if (clean.endsWith('/ai/generate-image') || clean.endsWith('/generate-image')) return clean;
    return `${clean}/ai/generate-image`;
}

export function joinPromptTags(...parts) {
    return parts
        .map((p) =>
            String(p || '')
                .replace(/\r?\n+/g, ', ')
                .trim()
                .replace(/^,+|,+$/g, '')
                .trim()
        )
        .filter(Boolean)
        .join(', ');
}

function clampCoord(val, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.round(Math.max(0.05, Math.min(0.95, n)) * 100) / 100;
}

function normalizePanelSize(sizeRaw) {
    const s = String(sizeRaw || 'portrait').trim().toLowerCase();
    if (s === 'landscape' || s === '横图') return 'landscape';
    if (s === 'square' || s === '方图') return 'square';
    return 'portrait';
}

function buildCharCaption(charObj) {
    const tag = String(charObj?.tag || '')
        .split(',')
        .map((s) => {
            const t = s.trim();
            if (/^\d+\s*girls?$/i.test(t)) return 'girl';
            if (/^\d+\s*boys?$/i.test(t)) return 'boy';
            return t;
        })
        .filter(Boolean)
        .join(', ');
    const nl = String(charObj?.nl || '').trim();
    return nl ? `${tag}. ${nl}` : tag;
}

/**
 * Pure helper: assemble the exact NovelAI v5 request body from a planned panel + current Art Style Preset + NAI params.
 * Separates Fixed Art Style Preset (`fixedPositive` / `fixedNegative`) from LLM Dynamic Content (`base_tag`, `base_nl`, `negative`, `characters[].tag/nl/uc`).
 */
export function buildNovelAIv5Payload(panel, settingsOverride = null) {
    const settings = settingsOverride || getSettings();
    const sb = settings.storyboard || {};
    const nai = sb.nai || {};
    const activeStyle = getActiveArtStylePreset(sb);

    const normSize = normalizePanelSize(panel.size);
    const { width, height } = normSize === 'landscape'
        ? parseSize(nai.landscapeSize, 1216, 832)
        : normSize === 'square'
            ? parseSize(nai.squareSize, 1024, 1024)
            : parseSize(nai.portraitSize, 832, 1216);

    const model = nai.model || 'nai-diffusion-5-full';
    const seed = Number(nai.seed) > 0
        ? Number(nai.seed)
        : (Number(panel.seed) > 0 ? Number(panel.seed) : Math.floor(Math.random() * 2147483646) + 1);

    const fixedPos = String(activeStyle?.fixedPositive || '').trim();
    const fixedNeg = String(activeStyle?.fixedNegative || DEFAULT_NAI_NEGATIVE).trim();

    const baseTagJoined = joinPromptTags(fixedPos, panel.base_tag);
    const baseNl = String(panel.base_nl || '').trim();
    const baseCaption = baseNl ? `${baseTagJoined}. ${baseNl}` : baseTagJoined;
    const fullNegative = joinPromptTags(fixedNeg, panel.negative);

    const rawChars = Array.isArray(panel.characters) ? panel.characters : [];
    const nChars = rawChars.length;
    const characterPrompts = [];
    const v4PosChars = [];
    const v4NegChars = [];

    for (let idx = 0; idx < nChars; idx++) {
        const ch = rawChars[idx] || {};
        const cap = buildCharCaption(ch);
        if (!cap) continue;
        const uc = joinPromptTags(ch.uc);
        const defaultX = Math.round(((idx + 1) / (nChars + 1)) * 100) / 100;
        const center = {
            x: clampCoord(ch.x ?? ch.center?.x, defaultX),
            y: clampCoord(ch.y ?? ch.center?.y, 0.5),
        };
        characterPrompts.push({
            prompt: cap,
            uc,
            center,
            enabled: true,
        });
        v4PosChars.push({ char_caption: cap, centers: [center] });
        v4NegChars.push({ char_caption: uc, centers: [center] });
    }

    const useCoords = Boolean(panel.use_coords) && v4PosChars.length >= 2;
    const sampler = nai.sampler || 'k_euler_ancestral';
    const parameters = {
        params_version: 4,
        width,
        height,
        scale: Number(nai.scale ?? 5.0),
        sampler,
        steps: Number(nai.steps ?? 28),
        n_samples: 1,
        ucPreset: Number(nai.ucPreset ?? 0),
        qualityToggle: Boolean(nai.qualityToggle),
        autoSmea: false,
        dynamic_thresholding: false,
        controlnet_strength: 1,
        legacy: false,
        legacy_uc: false,
        add_original_image: true,
        cfg_rescale: Number(nai.cfgRescale ?? 0.0),
        noise_schedule: nai.noiseSchedule || 'karras',
        skip_cfg_above_sigma: nai.varietyBoost ? 58 : null,
        legacy_v3_extend: false,
        seed,
        extra_noise_seed: seed,
        negative_prompt: fullNegative,
        reference_strength_multiple: [],
        reference_image_multiple_cached: [],
        normalize_reference_strength_multiple: true,
        use_coords: useCoords,
        characterPrompts,
        v4_prompt: {
            caption: {
                base_caption: baseCaption,
                char_captions: v4PosChars,
            },
            use_coords: useCoords,
            use_order: true,
            legacy_uc: false,
        },
        v4_negative_prompt: {
            caption: {
                base_caption: fullNegative,
                char_captions: v4NegChars,
            },
            use_coords: false,
            use_order: false,
            legacy_uc: false,
        },
    };

    if (sampler === 'k_euler_ancestral') {
        parameters.deliberate_euler_ancestral_bug = false;
        parameters.prefer_brownian = true;
    }

    return {
        body: {
            input: baseCaption,
            model,
            action: 'generate',
            parameters,
            use_new_shared_trial: true,
        },
        meta: {
            seed,
            width,
            height,
            model,
            stylePresetId: activeStyle?.id || '',
            stylePresetName: activeStyle?.name || '',
            baseCaption,
            fullNegative,
            characterCount: v4PosChars.length,
        },
    };
}

/**
 * Call NovelAI v5 API (`nai-diffusion-5-full` / `nai-diffusion-5-curated` / `nai-diffusion-5-full-medium`)
 * Supports official NovelAI v5 API and custom reverse-proxy URL + custom headers.
 */
export async function generateNovelAIv5Image(panel) {
    const settings = getSettings();
    const nai = settings.storyboard?.nai || {};
    const apiKey = String(nai.apiKey || '').trim();
    if (!apiKey) {
        throw new Error('请先在绘画导演设置中填写 NovelAI v5 API Key');
    }

    const { body, meta } = buildNovelAIv5Payload(panel, settings);

    const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
    };
    if (nai.customHeadersJson && String(nai.customHeadersJson).trim()) {
        try {
            Object.assign(headers, JSON.parse(nai.customHeadersJson));
        } catch (err) {
            throw new Error(`自定义鉴权头 JSON 格式无效: ${err.message}`);
        }
    }

    const resp = await fetch(normalizeNaiUrl(nai.endpointUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
    });

    if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        throw new Error(`NovelAI v5 生图失败 HTTP ${resp.status}: ${errTxt.slice(0, 300)}`);
    }

    const buf = await resp.arrayBuffer();
    const { dataUrl, filename } = await unzipFirstImage(buf);
    return {
        dataUrl,
        filename,
        seed: meta.seed,
        width: meta.width,
        height: meta.height,
        model: meta.model,
        stylePresetId: meta.stylePresetId,
        stylePresetName: meta.stylePresetName,
        baseCaption: meta.baseCaption,
        fullNegative: meta.fullNegative,
    };
}

function formatCharacterVisualDnaBlock(dnaMap) {
    const entries = Object.entries(dnaMap || {}).filter(([, v]) => v && v.dna_tags);
    if (!entries.length) return '';
    return entries
        .map(([name, v]) => {
            const parts = [
                `${name}`,
                v.sex ? `(${v.sex})` : '',
                `: ${v.dna_tags}`,
                v.body_uc ? ` | body_uc: ${v.body_uc}` : '',
            ];
            return `- ${parts.join('')}`;
        })
        .join('\n');
}

function formatPreviousFloorVisualContinuity(state, currentFloorIndex) {
    const prevFloors = Object.keys(state.illustrations || {})
        .map(Number)
        .filter((f) => Number.isFinite(f) && f < currentFloorIndex)
        .sort((a, b) => b - a);
    if (!prevFloors.length) return '';
    const lastRec = state.illustrations[prevFloors[0]];
    const lastPanel = lastRec?.panels?.[lastRec.panels.length - 1];
    if (!lastPanel) return '';
    const charBrief = (lastPanel.characters || [])
        .map((c) => `  * ${c.name}: ${String(c.tag || '').slice(0, 260)}`)
        .join('\n');
    return [
        `上一楼（#${prevFloors[0]}）末张分镜《${lastPanel.caption}》：`,
        `- 场景基底：${String(lastPanel.base_tag || '').slice(0, 260)}`,
        charBrief ? `- 角色末态：\n${charBrief}` : '',
    ].filter(Boolean).join('\n');
}

function applyCharacterDnaUpdates(state, updates) {
    if (!Array.isArray(updates) || !updates.length) return;
    if (!state.characterVisualDna || typeof state.characterVisualDna !== 'object') {
        state.characterVisualDna = {};
    }
    for (const item of updates) {
        const name = String(item?.name || '').trim();
        const dnaTags = String(item?.dna_tags || '').trim();
        if (!name || !dnaTags) continue;
        const prev = state.characterVisualDna[name] || {};
        state.characterVisualDna[name] = {
            sex: String(item.sex || prev.sex || 'girl').trim(),
            dna_tags: dnaTags,
            body_uc: String(item.body_uc ?? prev.body_uc ?? '').trim(),
        };
    }
}

/**
 * Step 1 of Single-Floor Multi-Panel Storyboard:
 * Frontier Creative model reads the entire floor prose + Living Dossier + Visual DNA Bank,
 * outputs multiple visual panels with verbatim `insert_after` anchors and dynamic positive/negative prompts.
 */
export async function planFloorStoryboard(floorIndex) {
    const ctx = getSTContext();
    const settings = getSettings();
    const state = getChatState();
    const msg = ctx.chat?.[floorIndex];
    if (!msg || !String(msg.mes || '').trim()) {
        throw new Error(`第 ${floorIndex} 楼无有效正文`);
    }

    const prose = extractCleanProse(msg.mes);
    if (!prose) {
        throw new Error(`第 ${floorIndex} 楼清洗后无有效小说正文`);
    }
    const sb = settings.storyboard || {};
    const activeStyle = getActiveArtStylePreset(sb);
    const systemPrompt = String(sb.directorPrompt || DEFAULT_STORYBOARD_DIRECTOR_PROMPT)
        .replace(/\{\{min_panels\}\}/g, String(sb.minPanelsPerFloor ?? 2))
        .replace(/\{\{max_panels\}\}/g, String(sb.maxPanelsPerFloor ?? 4));

    const dnaBlock = formatCharacterVisualDnaBlock(state.characterVisualDna);
    const prevVisualBlock = formatPreviousFloorVisualContinuity(state, floorIndex);

    const userSections = [
        sb.characterAppearanceBank?.trim()
            ? `【用户全局角色固定外貌词库（最高优先级，原样复用）】\n${sb.characterAppearanceBank.trim()}`
            : '',
        dnaBlock
            ? `【本聊已锁定角色视觉 DNA 账本（跨图跨楼零漂移复用）】\n${dnaBlock}`
            : '',
        state.livingDossier
            ? `【活跃人物活世界档案（实时着装/破损/污渍/道具/光影以此为准）】\n${state.livingDossier}`
            : '',
        prevVisualBlock
            ? `【上一楼末帧视觉连戏参考（未换场/未换装/未清洗时保持延续）】\n${prevVisualBlock}`
            : '',
        `【本楼完整小说正文（共 ${prose.length} 字）】\n${prose}`,
    ].filter(Boolean);

    emitStatus({ phase: 'illustrating', message: `正在为第 ${floorIndex} 楼规划多分镜...` });
    let res;
    let parsed;
    try {
        res = await callLLM('storyboard', [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userSections.join('\n\n') },
        ]);
        parsed = parseJsonFromLLM(res.text);
    } catch (err) {
        logEvent('error', 'storyboard', `第 ${floorIndex} 楼分镜规划失败: ${err.message}`, err);
        emitStatus({ phase: 'error', message: `第 ${floorIndex} 楼分镜规划失败：${err.message}` });
        throw err;
    }
    applyCharacterDnaUpdates(state, parsed?.character_dna_updates);

    const rawPanels = Array.isArray(parsed?.panels) ? parsed.panels : [];
    const proseHash = simpleHash(prose);

    const panels = rawPanels.map((p, idx) => {
        const chars = (Array.isArray(p.characters) ? p.characters : []).map((c, ci, arr) => ({
            name: String(c?.name || `角色${ci + 1}`).trim(),
            x: clampCoord(c?.x ?? c?.center?.x, Math.round(((ci + 1) / (arr.length + 1)) * 100) / 100),
            y: clampCoord(c?.y ?? c?.center?.y, 0.5),
            tag: String(c?.tag || '').trim(),
            nl: String(c?.nl || '').trim(),
            uc: String(c?.uc || '').trim(),
        }));

        return {
            id: `f${floorIndex}_p${idx}_${Date.now().toString(36)}`,
            caption: String(p.caption || `分镜 ${idx + 1}`).trim(),
            insert_after: String(p.insert_after || '').trim(),
            size: normalizePanelSize(p.size),
            use_coords: Boolean(p.use_coords),
            base_tag: String(p.base_tag || '').trim(),
            base_nl: String(p.base_nl || '').trim(),
            negative: String(p.negative || '').trim(),
            characters: chars,
            imageKey: null,
            stylePresetId: activeStyle?.id || '',
            stylePresetName: activeStyle?.name || '',
            status: 'planned', // 'planned' | 'generating' | 'done' | 'error'
            error: '',
        };
    });

    state.illustrations[floorIndex] = {
        proseHash,
        stylePresetId: activeStyle?.id || '',
        stylePresetName: activeStyle?.name || '',
        panels,
        updatedAt: Date.now(),
    };
    await saveChatState(true);
    logEvent('info', 'storyboard', `第 ${floorIndex} 楼分镜规划完成，共 ${panels.length} 张`);
    emitStatus({ phase: 'illustrated', message: `第 ${floorIndex} 楼分镜规划完成（${panels.length} 张）` });
    return state.illustrations[floorIndex];
}

/**
 * Render one panel via NovelAI v5 using the CURRENTLY active Art Style Preset and persist in IndexedDB.
 */
export async function renderStoryboardPanel(floorIndex, panelId) {
    const state = getChatState();
    const record = state.illustrations?.[floorIndex];
    const panel = record?.panels?.find((p) => p.id === panelId);
    if (!panel) throw new Error(`找不到分镜 ${panelId}`);

    panel.status = 'generating';
    panel.error = '';
    const idx = record.panels.indexOf(panel);
    emitStatus({
        phase: 'illustrating',
        message: `正在绘制第 ${floorIndex} 楼第 ${idx + 1}/${record.panels.length} 张插图《${panel.caption}》...`,
    });
    try {
        const img = await generateNovelAIv5Image(panel);
        const imageKey = `img_${floorIndex}_${panel.id}`;
        await idbPut('images', {
            key: imageKey,
            dataUrl: img.dataUrl,
            seed: img.seed,
            width: img.width,
            height: img.height,
            model: img.model,
            stylePresetId: img.stylePresetId,
            stylePresetName: img.stylePresetName,
            createdAt: Date.now(),
        });
        panel.imageKey = imageKey;
        panel.status = 'done';
        panel.seed = img.seed;
        panel.stylePresetId = img.stylePresetId;
        panel.stylePresetName = img.stylePresetName;
        await saveChatState(true);
        await mountFloorIllustrationsInDOM(floorIndex);
        logEvent('info', 'storyboard', `第 ${floorIndex} 楼第 ${idx + 1}/${record.panels.length} 张绘制完成 (${img.width}x${img.height}, ${img.stylePresetName})`);
        return panel;
    } catch (err) {
        panel.status = 'error';
        panel.error = err.message;
        await saveChatState(true);
        logEvent('error', 'storyboard', `第 ${floorIndex} 楼第 ${idx + 1} 张绘制失败: ${err.message}`, err);
        emitStatus({ phase: 'error', message: `第 ${floorIndex} 楼插图绘制失败：${err.message}` });
        throw err;
    }
}

/**
 * Full floor pipeline: Plan multi-panel storyboard -> Render all panels via NovelAI v5 -> Mount inline below matched paragraphs.
 */
export async function illustrateFloor(floorIndex, { force = false, renderImages = true, replan = true } = {}) {
    const ctx = getSTContext();
    const state = getChatState();
    const prose = extractCleanProse(ctx.chat?.[floorIndex]?.mes || '');
    const currentHash = simpleHash(prose);

    let record = state.illustrations?.[floorIndex];
    if (!record || record.proseHash !== currentHash || !record.panels?.length || (force && replan)) {
        record = await planFloorStoryboard(floorIndex);
    }

    if (renderImages && record.panels.length > 0) {
        for (const panel of record.panels) {
            if (!force && panel.status === 'done' && panel.imageKey) continue;
            await renderStoryboardPanel(floorIndex, panel.id);
        }
    }

    await mountFloorIllustrationsInDOM(floorIndex);
    emitStatus({
        phase: 'illustrated',
        message: `第 ${floorIndex} 楼已完成 ${record.panels.length} 张插图渲染`,
    });
    return record;
}

/**
 * Re-render an already-planned floor with the currently selected Art Style Preset without re-running the LLM storyboard planner.
 */
export async function rerenderFloorWithCurrentStyle(floorIndex) {
    return illustrateFloor(floorIndex, { force: true, renderImages: true, replan: false });
}

/**
 * Non-destructively mount persisted illustrations inline after matching `insert_after` paragraphs inside ST's `.mes[mesid="..."] .mes_text`.
 */
export async function mountFloorIllustrationsInDOM(floorIndex) {
    const state = getChatState();
    const record = state.illustrations?.[floorIndex];
    if (!record || !Array.isArray(record.panels) || record.panels.length === 0) return;

    const mesEl = document.querySelector(`.mes[mesid="${floorIndex}"] .mes_text`);
    if (!mesEl) return;

    mesEl.querySelectorAll('.ad-inline-illust').forEach((el) => el.remove());

    const paragraphs = Array.from(mesEl.querySelectorAll('p'));

    for (const panel of record.panels) {
        if (panel.status !== 'done' || !panel.imageKey) continue;
        const imgRec = await idbGet('images', panel.imageKey);
        if (!imgRec?.dataUrl) continue;

        const styleTag = panel.stylePresetName ? ` · ${panel.stylePresetName}` : '';
        const figure = document.createElement('figure');
        figure.className = 'ad-inline-illust';
        figure.dataset.panelId = panel.id;
        figure.innerHTML = `
            <img src="${imgRec.dataUrl}" alt="${escapeHtml(panel.caption)}" loading="lazy" />
            <figcaption class="ad-illust-caption">
                <span>${escapeHtml(panel.caption)}${escapeHtml(styleTag)}</span>
                <button type="button" class="ad-illust-regen" title="用当前画风预设重绘此图">重绘</button>
            </figcaption>
        `;
        figure.querySelector('.ad-illust-regen')?.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            const btn = ev.currentTarget;
            btn.disabled = true;
            btn.textContent = '重绘中...';
            try {
                await renderStoryboardPanel(floorIndex, panel.id);
            } catch (err) {
                alert(`重绘失败: ${err.message}`);
                btn.disabled = false;
                btn.textContent = '重绘';
            }
        });

        const anchor = String(panel.insert_after || '').trim();
        let targetP = null;
        if (anchor && paragraphs.length > 0) {
            const shortAnchor = anchor.slice(-16);
            targetP =
                paragraphs.find((p) => p.textContent.includes(anchor)) ||
                paragraphs.find((p) => p.textContent.includes(shortAnchor));
        }

        if (targetP && targetP.parentNode) {
            targetP.parentNode.insertBefore(figure, targetP.nextSibling);
        } else {
            mesEl.appendChild(figure);
        }
    }
}

function escapeHtml(s) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

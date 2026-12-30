import { DEFAULT_STORYBOARD_DIRECTOR_PROMPT, DEFAULT_NAI_NEGATIVE } from './constants.js';
import { getChatState, getSettings, getSTContext, idbGet, idbPut, saveChatState, simpleHash } from './storage.js';
import { callLLM, parseJsonFromLLM } from './llm-client.js';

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
        if (sig !== 0x04034b50) break; // Local file header signature

        const method = view.getUint16(offset + 8, true);
        let compSize = view.getUint32(offset + 18, true);
        const nameLen = view.getUint16(offset + 26, true);
        const extraLen = view.getUint16(offset + 28, true);
        const nameStart = offset + 30;
        const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLen));
        const dataStart = nameStart + nameLen + extraLen;

        // If data descriptor bit is set and compSize is 0, scan for next signature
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

    // Fallback: if a custom relay returned raw PNG/JPEG directly instead of ZIP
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

    const isLandscape = String(panel.size || '').toLowerCase() === 'landscape';
    const { width, height } = isLandscape
        ? parseSize(nai.landscapeSize, 1216, 832)
        : parseSize(nai.portraitSize, 832, 1216);

    const model = nai.model || 'nai-diffusion-5-full';
    const seed = Number(nai.seed) > 0 ? Number(nai.seed) : Math.floor(Math.random() * 2 ** 32);
    const artist = String(nai.artistPrefix || '').trim();
    const quality = String(nai.qualityTags || '').trim();
    const baseTag = [artist, String(panel.base_tag || '').trim(), quality].filter(Boolean).join(', ');
    const baseNl = String(panel.base_nl || '').trim();
    const baseCaption = baseNl ? `${baseTag}. ${baseNl}` : baseTag;
    const negative = String(nai.negativePrompt || DEFAULT_NAI_NEGATIVE).trim();

    const charCaptions = (Array.isArray(panel.characters) ? panel.characters : [])
        .map((c) => buildCharCaption(c))
        .filter(Boolean)
        .map((cap) => ({ char_caption: cap, centers: [{ x: 0.5, y: 0.5 }] }));

    const sampler = nai.sampler || 'k_euler_ancestral';
    const parameters = {
        params_version: 4,
        width,
        height,
        scale: Number(nai.scale ?? 5.0),
        sampler,
        steps: Number(nai.steps ?? 28),
        n_samples: 1,
        ucPreset: 3,
        qualityToggle: true,
        dynamic_thresholding: false,
        controlnet_strength: 1,
        legacy: false,
        legacy_uc: false,
        add_original_image: true,
        cfg_rescale: Number(nai.cfgRescale ?? 0.18),
        noise_schedule: nai.noiseSchedule || 'karras',
        skip_cfg_above_sigma: nai.varietyBoost ? 58 : null,
        legacy_v3_extend: false,
        seed,
        negative_prompt: negative,
        reference_strength_multiple: [],
        reference_image_multiple_cached: [],
        normalize_reference_strength_multiple: true,
        use_coords: false,
        characterPrompts: [],
        v4_prompt: {
            caption: {
                base_caption: baseCaption,
                char_captions: charCaptions,
            },
            use_coords: false,
            use_order: true,
        },
        v4_negative_prompt: {
            caption: {
                base_caption: negative,
                char_captions: charCaptions.map(() => ({ char_caption: '', centers: [{ x: 0.5, y: 0.5 }] })),
            },
            legacy_uc: false,
        },
    };

    if (sampler === 'k_euler_ancestral') {
        parameters.deliberate_euler_ancestral_bug = false;
        parameters.prefer_brownian = true;
    }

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
        body: JSON.stringify({
            input: baseCaption,
            model,
            action: 'generate',
            parameters,
            use_new_shared_trial: true,
        }),
    });

    if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        throw new Error(`NovelAI v5 生图失败 HTTP ${resp.status}: ${errTxt.slice(0, 300)}`);
    }

    const buf = await resp.arrayBuffer();
    const { dataUrl, filename } = await unzipFirstImage(buf);
    return { dataUrl, filename, seed, width, height, model, baseCaption };
}

/**
 * Step 1 of Single-Floor Multi-Panel Storyboard:
 * Frontier Creative model reads the entire floor prose + Living Dossier + Character Appearance Bank,
 * outputs multiple visual panels with verbatim `insert_after` paragraph anchors.
 */
export async function planFloorStoryboard(floorIndex) {
    const ctx = getSTContext();
    const settings = getSettings();
    const state = getChatState();
    const msg = ctx.chat?.[floorIndex];
    if (!msg || !String(msg.mes || '').trim()) {
        throw new Error(`第 ${floorIndex} 楼无有效正文`);
    }

    const prose = String(msg.mes).trim();
    const sb = settings.storyboard || {};
    const systemPrompt = String(sb.directorPrompt || DEFAULT_STORYBOARD_DIRECTOR_PROMPT)
        .replace(/\{\{min_panels\}\}/g, String(sb.minPanelsPerFloor ?? 2))
        .replace(/\{\{max_panels\}\}/g, String(sb.maxPanelsPerFloor ?? 4));

    const userSections = [
        sb.characterAppearanceBank?.trim() ? `【角色固定外貌词库（优先照抄英文特征锚点）】\n${sb.characterAppearanceBank.trim()}` : '',
        state.livingDossier ? `【活跃人物活世界档案（实时着装/破损/道具/光影以此为准）】\n${state.livingDossier}` : '',
        `【本楼完整小说正文（共 ${prose.length} 字）】\n${prose}`,
    ].filter(Boolean);

    const res = await callLLM('storyboard', [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userSections.join('\n\n') },
    ]);

    const parsed = parseJsonFromLLM(res.text);
    const rawPanels = Array.isArray(parsed?.panels) ? parsed.panels : [];
    const proseHash = simpleHash(prose);

    const panels = rawPanels.map((p, idx) => ({
        id: `f${floorIndex}_p${idx}_${Date.now().toString(36)}`,
        caption: String(p.caption || `分镜 ${idx + 1}`).trim(),
        insert_after: String(p.insert_after || '').trim(),
        size: String(p.size || 'portrait').toLowerCase() === 'landscape' ? 'landscape' : 'portrait',
        base_tag: String(p.base_tag || '').trim(),
        base_nl: String(p.base_nl || '').trim(),
        characters: Array.isArray(p.characters) ? p.characters : [],
        imageKey: null,
        status: 'planned', // 'planned' | 'generating' | 'done' | 'error'
        error: '',
    }));

    state.illustrations[floorIndex] = {
        proseHash,
        panels,
        updatedAt: Date.now(),
    };
    await saveChatState(true);
    return state.illustrations[floorIndex];
}

/**
 * Render one panel via NovelAI v5 and persist in IndexedDB.
 */
export async function renderStoryboardPanel(floorIndex, panelId) {
    const state = getChatState();
    const record = state.illustrations?.[floorIndex];
    const panel = record?.panels?.find((p) => p.id === panelId);
    if (!panel) throw new Error(`找不到分镜 ${panelId}`);

    panel.status = 'generating';
    panel.error = '';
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
            createdAt: Date.now(),
        });
        panel.imageKey = imageKey;
        panel.status = 'done';
        panel.seed = img.seed;
        await saveChatState(true);
        await mountFloorIllustrationsInDOM(floorIndex);
        return panel;
    } catch (err) {
        panel.status = 'error';
        panel.error = err.message;
        await saveChatState(true);
        throw err;
    }
}

/**
 * Full floor pipeline: Plan multi-panel storyboard -> Render all panels via NovelAI v5 -> Mount inline below matched paragraphs.
 * Prose-only hash idempotency lock prevents re-running if prose hasn't changed (unless force=true).
 */
export async function illustrateFloor(floorIndex, { force = false, renderImages = true } = {}) {
    const ctx = getSTContext();
    const state = getChatState();
    const prose = String(ctx.chat?.[floorIndex]?.mes || '').trim();
    const currentHash = simpleHash(prose);

    let record = state.illustrations?.[floorIndex];
    if (force || !record || record.proseHash !== currentHash || !record.panels?.length) {
        record = await planFloorStoryboard(floorIndex);
    }

    if (renderImages && record.panels.length > 0) {
        for (const panel of record.panels) {
            if (!force && panel.status === 'done' && panel.imageKey) continue;
            await renderStoryboardPanel(floorIndex, panel.id);
        }
    }

    await mountFloorIllustrationsInDOM(floorIndex);
    return record;
}

/**
 * Non-destructively mount persisted illustrations inline after matching `insert_after` paragraphs inside ST's `.mes[mesid="..."] .mes_text`.
 * Never mutates chat[floorIndex].mes and never hijacks #chat virtual scrolling!
 */
export async function mountFloorIllustrationsInDOM(floorIndex) {
    const state = getChatState();
    const record = state.illustrations?.[floorIndex];
    if (!record || !Array.isArray(record.panels) || record.panels.length === 0) return;

    const mesEl = document.querySelector(`.mes[mesid="${floorIndex}"] .mes_text`);
    if (!mesEl) return;

    // Remove previous AutoDirector mounts inside this message only
    mesEl.querySelectorAll('.ad-inline-illust').forEach((el) => el.remove());

    const paragraphs = Array.from(mesEl.querySelectorAll('p'));

    for (const panel of record.panels) {
        if (panel.status !== 'done' || !panel.imageKey) continue;
        const imgRec = await idbGet('images', panel.imageKey);
        if (!imgRec?.dataUrl) continue;

        const figure = document.createElement('figure');
        figure.className = 'ad-inline-illust';
        figure.dataset.panelId = panel.id;
        figure.innerHTML = `
            <img src="${imgRec.dataUrl}" alt="${escapeHtml(panel.caption)}" loading="lazy" />
            <figcaption class="ad-illust-caption">
                <span>${escapeHtml(panel.caption)}</span>
                <button type="button" class="ad-illust-regen" title="重绘此图">重绘</button>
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

        // Match `insert_after` to paragraph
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

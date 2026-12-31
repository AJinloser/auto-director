import { getChatState, getSettings, getSTContext } from './storage.js';
import { extractPresetSkeleton } from './preset-compat.js';
import { parseCustomHeaders } from './text-utils.js';
import { logEvent } from './logger.js';

const REFUSAL_PATTERNS = [
    /^(?:I(?:'m| am)\s+sorry|Sorry),?\s+(?:but\s+)?I\s+(?:can(?:'t|not)|am\s+unable\s+to)/i,
    /^I\s+(?:can(?:'t|not)|will\s+not|am\s+unable\s+to)\s+(?:fulfill|comply|assist|generate|write|create|continue|index|process|summarize)/i,
    /^As\s+an\s+AI(?:\s+language\s+model)?,?\s+I\s+(?:can(?:'t|not)|am\s+unable)/i,
    /^(?:很)?抱歉[，,]?\s*我(?:无法|不能|不便|无法满足|无法生成|无法继续|无法协助|无法照做|无法配合)/,
    /^对不起[，,]?\s*我(?:无法|不能|无法生成|无法照做)/,
    /^(?:这个请求|该请求|此请求|这项请求)?我(?:无法|不能)(?:照做|满足|配合|处理|完成|生成|协助|提供|索引)/,
    /违反(?:了)?(?:安全|内容|使用)(?:政策|准则|规范)/,
    /露骨的性(?:内容|描写|行为)|非自愿性(?:行为|内容)|explicit\s+sexual\s+content|sexually\s+explicit|non-consensual/i,
];

/**
 * Inspect model prose/response for safety refusal or severe truncation.
 */
export function detectRefusalOrTruncation(text, { minChars = 0 } = {}) {
    const clean = String(text || '').trim();
    if (!clean) {
        return { refused: false, truncated: true, reason: '返回内容为空' };
    }
    const head = clean.slice(0, 260);
    for (const rx of REFUSAL_PATTERNS) {
        if (rx.test(head)) {
            return { refused: true, truncated: false, reason: `命中拒答/道歉模式: ${head.slice(0, 80)}` };
        }
    }
    if (minChars > 0 && clean.length < minChars) {
        return { refused: false, truncated: true, reason: `正文长度异常偏短 (${clean.length} < ${minChars} 字)` };
    }
    return { refused: false, truncated: false, reason: '' };
}

/**
 * Robustly extract a JSON object from an LLM response (handles ```json fences, reasoning blocks, trailing text).
 */
export function parseJsonFromLLM(rawText) {
    let s = String(rawText || '').trim();
    // Strip <think>...</think> or <thinking>...</thinking> blocks
    s = s.replace(/<(?:think|thinking|thought)>[\s\S]*?<\/(?:think|thinking|thought)>/gi, '').trim();

    // Prefer fenced json block if present
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
        try {
            return JSON.parse(fence[1].trim());
        } catch {
            // fall through to brace matching
        }
    }

    // Try direct parse
    try {
        return JSON.parse(s);
    } catch {
        // Balanced brace extraction for the first top-level JSON object
        const start = s.indexOf('{');
        if (start === -1) {
            throw new Error(`LLM 未输出合法 JSON 对象，原始开头: ${s.slice(0, 180)}`);
        }
        let depth = 0;
        let inStr = false;
        let escaped = false;
        for (let i = start; i < s.length; i++) {
            const ch = s[i];
            if (inStr) {
                if (escaped) {
                    escaped = false;
                } else if (ch === '\\') {
                    escaped = true;
                } else if (ch === '"') {
                    inStr = false;
                }
                continue;
            }
            if (ch === '"') {
                inStr = true;
            } else if (ch === '{') {
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth === 0) {
                    const candidate = s.slice(start, i + 1);
                    return JSON.parse(candidate);
                }
            }
        }
        throw new Error(`JSON 对象括号未闭合（疑似截断），尾部: ${s.slice(-160)}`);
    }
}

export function resolveSlotProfile(slotName) {
    const settings = getSettings();
    const tierName = settings.models?.slots?.[slotName] || 'frontier';
    const profile = settings.models?.[tierName] || settings.models?.frontier;
    // If utility tier has no direct API key configured, fall back cleanly to frontier tier
    if (tierName === 'utility' && profile?.mode === 'direct_api' && !String(profile?.apiKey || '').trim()) {
        return { tierName: 'frontier', profile: settings.models.frontier };
    }
    return { tierName, profile };
}

function wrapWithPresetSkeleton(messages, slotName = '') {
    const settings = getSettings();
    if (settings.reusePresetSkeleton === false) return messages;
    const { prefixMessages, suffixMessages } = extractPresetSkeleton();
    if (!prefixMessages.length && !suffixMessages.length) return messages;

    const expectsJson = ['indexer', 'director', 'storyboard'].includes(slotName);
    const wrapped = [
        ...prefixMessages,
        ...messages,
        ...suffixMessages,
    ];

    if (expectsJson && suffixMessages.length > 0 && wrapped[wrapped.length - 1]?.role !== 'assistant') {
        wrapped.push({
            role: 'user',
            content: '【输出格式提醒】请严格按照上方任务要求直接输出合法 JSON 对象，不要附加正文或多余说明。',
        });
    }
    return wrapped;
}

function extractTextFromCompletionJson(data) {
    if (!data) return '';
    if (typeof data === 'string') return data;
    const choice = data.choices?.[0];
    if (choice) {
        const msg = choice.message?.content ?? choice.text ?? '';
        if (typeof msg === 'string') return msg;
        if (Array.isArray(msg)) {
            return msg.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('');
        }
    }
    // Anthropic / Google fallback shapes from ST backend
    if (Array.isArray(data.content)) {
        return data.content.map((p) => p?.text || '').join('');
    }
    if (data.candidates?.[0]?.content?.parts) {
        return data.candidates[0].content.parts.map((p) => p?.text || '').join('');
    }
    return '';
}

async function fetchWithTransientRetry(url, init, maxRetries = 2) {
    let lastResp = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const resp = await fetch(url, init);
            lastResp = resp;
            if (resp.ok || ![429, 502, 503, 504].includes(resp.status) || attempt === maxRetries) {
                return resp;
            }
        } catch (err) {
            const msg = String(err?.message || err || '');
            const isTransient = /(upstream_error|overloaded|timeout|Failed to fetch|network|ECONNRESET|502|503|504|429)/i.test(msg);
            if (!isTransient || attempt === maxRetries) {
                throw err;
            }
        }
        await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
    }
    return lastResp;
}

function recordCallDiagnostic(entry) {
    try {
        const state = getChatState();
        if (!Array.isArray(state.callDiagnostics)) state.callDiagnostics = [];
        state.callDiagnostics.unshift({ ts: Date.now(), ...entry });
        if (state.callDiagnostics.length > 10) state.callDiagnostics.length = 10;
    } catch {
        // Ignore when chat metadata is not ready yet
    }
}

const UTILITY_SLOTS = new Set(['indexer', 'settler', 'summarizer']);

function isNonRetryableError(err) {
    if (!err) return false;
    if (err.name === 'AbortError') return true;
    const msg = String(err.message || err);
    if (/HTTP\s+(?:400|401|403|404)\b/.test(msg)) return true;
    if (msg.includes('直连模式配置不完整')) return true;
    return false;
}

async function executeSingleLLMCall(slotName, finalMessages, { tierName, profile, temp, maxTok, signal, customHeaders }) {
    const ctx = getSTContext();
    const startedAt = Date.now();

    if (profile.mode === 'st_pipeline') {
        const oai = ctx.chatCompletionSettings || {};
        const source = oai.chat_completion_source || 'custom';
        let activeModel = String(profile.model || '').trim();
        if (!activeModel) {
            if (source === 'custom') activeModel = oai.custom_model;
            else if (source === 'openrouter') activeModel = oai.openrouter_model;
            else if (source === 'openai') activeModel = oai.openai_model;
            else if (source === 'claude') activeModel = oai.claude_model;
            else if (source === 'makersuite') activeModel = oai.google_model;
            else if (source === 'deepseek') activeModel = oai.deepseek_model;
            else activeModel = oai.custom_model || oai.openai_model || '';
        }

        let mergedCustomHeaders = oai.custom_include_headers || '';
        if (Object.keys(customHeaders).length > 0) {
            let baseObj = {};
            try {
                if (mergedCustomHeaders && String(mergedCustomHeaders).trim().startsWith('{')) {
                    baseObj = JSON.parse(mergedCustomHeaders);
                }
            } catch {
                baseObj = {};
            }
            mergedCustomHeaders = JSON.stringify({ ...baseObj, ...customHeaders });
        }

        const payload = {
            messages: finalMessages,
            model: activeModel,
            temperature: temp,
            max_tokens: maxTok,
            stream: false,
            chat_completion_source: source,
            custom_url: oai.custom_url || '',
            reverse_proxy: oai.reverse_proxy || '',
            proxy_password: oai.proxy_password || '',
            custom_include_body: oai.custom_include_body || '',
            custom_exclude_body: oai.custom_exclude_body || '',
            custom_include_headers: mergedCustomHeaders,
            type: 'quiet',
        };

        if (ctx.eventSource && ctx.eventTypes?.CHAT_COMPLETION_SETTINGS_READY) {
            await ctx.eventSource.emit(ctx.eventTypes.CHAT_COMPLETION_SETTINGS_READY, payload);
        }

        try {
            const resp = await fetchWithTransientRetry('/api/backends/chat-completions/generate', {
                method: 'POST',
                headers: ctx.getRequestHeaders(),
                body: JSON.stringify(payload),
                signal: signal || undefined,
            });

            if (!resp.ok) {
                const errTxt = await resp.text().catch(() => '');
                throw new Error(`[AutoDirector:${slotName}] ST管线请求失败 HTTP ${resp.status}: ${errTxt.slice(0, 300)}`);
            }

            const data = await resp.json();
            const text = extractTextFromCompletionJson(data).trim();
            if (!text) {
                const fr = data?.choices?.[0]?.finish_reason || data?.error?.message || JSON.stringify(data).slice(0, 260);
                const err = new Error(`[AutoDirector:${slotName}] ST管线返回空内容 (finish_reason/detail: ${fr})`);
                err.isEmpty = true;
                throw err;
            }
            const check = detectRefusalOrTruncation(text);
            if (check.refused) {
                const err = new Error(`[AutoDirector:${slotName}] 模型触发拒答: ${check.reason}`);
                err.isRefusal = true;
                err.rawText = text;
                throw err;
            }
            recordCallDiagnostic({
                slot: slotName,
                mode: 'st_pipeline',
                model: activeModel,
                ok: true,
                ms: Date.now() - startedAt,
                outChars: text.length,
            });
            return { text, usage: data.usage || null, tierName, mode: 'st_pipeline', model: activeModel };
        } catch (err) {
            recordCallDiagnostic({
                slot: slotName,
                mode: 'st_pipeline',
                model: activeModel,
                ok: false,
                ms: Date.now() - startedAt,
                error: String(err?.message || err).slice(0, 220),
            });
            throw err;
        }
    }

    // Direct OpenAI-compatible API call (OpenRouter / DeepSeek / custom)
    const baseUrl = String(profile.apiUrl || '').trim().replace(/\/+$/, '');
    const apiKey = String(profile.apiKey || '').trim();
    const model = String(profile.model || '').trim();
    if (!baseUrl || !apiKey || !model) {
        throw new Error(`[AutoDirector:${slotName}] 直连模式配置不完整（需填写 apiUrl / apiKey / model），或请切换为 st_pipeline 模式。`);
    }

    const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
    try {
        const resp = await fetchWithTransientRetry(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
                ...customHeaders,
            },
            body: JSON.stringify({
                model,
                messages: finalMessages,
                temperature: temp,
                max_tokens: maxTok,
                stream: false,
            }),
            signal: signal || undefined,
        });

        if (!resp.ok) {
            const errTxt = await resp.text().catch(() => '');
            throw new Error(`[AutoDirector:${slotName}] API请求失败 HTTP ${resp.status}: ${errTxt.slice(0, 300)}`);
        }

        const data = await resp.json();
        const text = extractTextFromCompletionJson(data).trim();
        if (!text) {
            const fr = data?.choices?.[0]?.finish_reason || data?.error?.message || JSON.stringify(data).slice(0, 260);
            const err = new Error(`[AutoDirector:${slotName}] API返回空内容 (finish_reason/detail: ${fr})`);
            err.isEmpty = true;
            throw err;
        }
        const check = detectRefusalOrTruncation(text);
        if (check.refused) {
            const err = new Error(`[AutoDirector:${slotName}] 模型触发拒答: ${check.reason}`);
            err.isRefusal = true;
            err.rawText = text;
            throw err;
        }
        recordCallDiagnostic({
            slot: slotName,
            mode: 'direct_api',
            model,
            ok: true,
            ms: Date.now() - startedAt,
            outChars: text.length,
        });
        return { text, usage: data.usage || null, tierName, mode: 'direct_api', model };
    } catch (err) {
        recordCallDiagnostic({
            slot: slotName,
            mode: 'direct_api',
            model,
            ok: false,
            ms: Date.now() - startedAt,
            error: String(err?.message || err).slice(0, 220),
        });
        throw err;
    }
}

/**
 * Unified LLM call routed by cognitive slot ('director' | 'storyboard' | 'indexer' | 'settler' | 'summarizer').
 * Utility sub-model slots automatically retry up to 2 times on transient/empty/refusal errors;
 * deterministic auth/config errors fast-fail immediately.
 */
export async function callLLM(slotName, messages, { signal = null, temperature = null, maxTokens = null, retries = null } = {}) {
    const { tierName, profile } = resolveSlotProfile(slotName);
    const finalMessages = wrapWithPresetSkeleton(messages, slotName);
    const temp = temperature ?? Number(profile.temperature ?? 0.7);
    const maxTok = maxTokens ?? Number(profile.maxTokens ?? 4096);
    const customHeaders = parseCustomHeaders(profile.customHeaders);

    const maxRetries = retries ?? (UTILITY_SLOTS.has(slotName) ? 2 : 0);
    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            return await executeSingleLLMCall(slotName, finalMessages, {
                tierName,
                profile,
                temp,
                maxTok,
                signal,
                customHeaders,
            });
        } catch (err) {
            lastErr = err;
            if (attempt >= maxRetries || isNonRetryableError(err)) {
                logEvent('error', slotName, `LLM 调用失败: ${err.message}`, err);
                throw err;
            }
            logEvent('warn', slotName, `第 ${attempt + 1} 次调用失败，准备重试 (${attempt + 1}/${maxRetries}): ${err.message}`);
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        }
    }
    throw lastErr;
}

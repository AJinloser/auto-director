/**
 * Pure text, budget, EJS cleanup, and HTTP header utilities for AutoDirector.
 * Zero DOM / zero network dependencies.
 */

const THOUGHT_TAG_NAMES = [
    'think',
    'thinking',
    'thought',
    'thought_process',
    'cot',
    'analysis',
    'scratchpad',
    'reasoning',
    '思考',
    '思维链',
    '推理',
];

const AUX_BLOCK_TAG_NAMES = [
    'status',
    'status_block',
    'UpdateVariable',
    'GM变量',
    'mise-en-scene',
    'gm_dispatch',
];

const THOUGHT_PAIR_RE = new RegExp(
    `<(${THOUGHT_TAG_NAMES.join('|')})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1>`,
    'gi',
);
const THOUGHT_ORPHAN_CLOSE_RE = new RegExp(
    `^[\\s\\S]{0,12000}?<\\/(?:${THOUGHT_TAG_NAMES.join('|')})>\\s*`,
    'i',
);
const AUX_PAIR_RE = new RegExp(
    `<(${AUX_BLOCK_TAG_NAMES.join('|')})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1>`,
    'gi',
);

/**
 * Extract pure story prose from a raw SillyTavern message.
 * Strips CoT/reasoning blocks, status/variable tags, HTML comments, and inline image tags
 * so background Dossier Settler, Episode Summarizer, and Storyboard Director only read actual narrative text.
 */
export function extractCleanProse(rawMes) {
    let s = String(rawMes ?? '').replace(/\r\n/g, '\n');
    if (!s.trim()) return '';

    // 1. Strip paired CoT/thinking blocks
    s = s.replace(THOUGHT_PAIR_RE, '');

    // 2. Strip orphan closing CoT prefix (common when presets prefill an opening <think>)
    if (THOUGHT_ORPHAN_CLOSE_RE.test(s)) {
        const after = s.replace(THOUGHT_ORPHAN_CLOSE_RE, '').trim();
        if (after.length >= 40) s = after;
    }

    // 3. Strip auxiliary status/variable/director tags
    s = s.replace(AUX_PAIR_RE, '');

    // 4. Strip HTML comments
    s = s.replace(/<!--[\s\S]*?-->/g, '');

    // 5. Strip inline illustration HTML / Markdown images
    s = s.replace(/<figure[^>]*class=["'][^"']*ad-inline-illust[^"']*["'][^>]*>[\s\S]*?<\/figure>/gi, '');
    s = s.replace(/<img\b[^>]*>/gi, '');
    s = s.replace(/!\[[^\]]*\]\([^)]+\)/g, '');

    // 6. Unwrap common prose wrapper tags while keeping their inner text
    s = s.replace(/<\/?(?:content|prose|story|narrative|正文)>/gi, '');

    return s.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Strip unexecuted EJS scriptlet tags (`<% ... %>`) from Worldbook entries
 * so MVU / scripted cards never inject raw template syntax into prompts.
 */
export function stripEjsTemplates(rawContent) {
    const s = String(rawContent ?? '');
    if (!s.includes('<%')) return s.trim();
    return s
        .replace(/<%#[\s\S]*?%>/g, '')
        .replace(/<%[\s\S]*?%>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Priority-based, line-safe character budget trimmer.
 * - priority 0: protected (never trimmed)
 * - priority 3 -> 2 -> 1: trimmed from lowest priority upward
 * - keepTail: preserves the tail (most recent lines) instead of the head
 */
export function enforceSectionBudget(sections, maxTotalChars) {
    const list = (sections || [])
        .filter((s) => s && typeof s.text === 'string' && s.text.trim())
        .map((s) => ({
            priority: Number.isFinite(s.priority) ? s.priority : 2,
            minChars: Math.max(120, Number(s.minChars ?? 400)),
            keepTail: Boolean(s.keepTail),
            text: s.text,
        }));

    const sepLen = 2; // '\n\n'
    const totalLen = () => list.reduce((sum, s, i) => sum + s.text.length + (i > 0 ? sepLen : 0), 0);

    if (!maxTotalChars || maxTotalChars <= 0 || totalLen() <= maxTotalChars) {
        return list.map((s) => s.text).join('\n\n');
    }

    const notice = '\n…[已按上下文预算压缩部分旧内容]…\n';
    for (const prio of [3, 2, 1]) {
        const overflow = totalLen() - maxTotalChars;
        if (overflow <= 0) break;

        const candidates = list.filter((s) => s.priority === prio);
        const totalSpare = candidates.reduce((sum, s) => sum + Math.max(0, s.text.length - s.minChars), 0);
        if (totalSpare <= 0) continue;

        const cutRatio = Math.min(1, overflow / totalSpare);
        for (const s of candidates) {
            const spare = Math.max(0, s.text.length - s.minChars);
            if (spare <= 0) continue;
            const cut = Math.min(spare, Math.ceil(spare * cutRatio));
            const targetLen = Math.max(s.minChars, s.text.length - cut);
            if (targetLen >= s.text.length) continue;

            if (s.keepTail) {
                const firstNl = s.text.indexOf('\n');
                const header = firstNl > 0 && firstNl < 90 ? s.text.slice(0, firstNl + 1) : '';
                const tailBudget = Math.max(120, targetLen - header.length - notice.length);
                let start = Math.max(header.length, s.text.length - tailBudget);
                const nlAfter = s.text.indexOf('\n', start);
                if (nlAfter > start && nlAfter < s.text.length - 40) {
                    start = nlAfter + 1;
                }
                s.text = `${header}${notice}${s.text.slice(start)}`;
            } else {
                const headBudget = Math.max(120, targetLen - notice.length);
                const nlBefore = s.text.lastIndexOf('\n', headBudget);
                const end = nlBefore > Math.floor(headBudget * 0.5) ? nlBefore : headBudget;
                s.text = `${s.text.slice(0, end)}${notice}`;
            }
        }
    }

    return list.map((s) => s.text).join('\n\n');
}

const RESTRICTED_HEADER_RE = /^(?:host|content-length|origin|referer|user-agent|cookie|connection)$/i;

/**
 * Parse optional custom HTTP headers from either JSON object or `Key: Value` lines.
 */
export function parseCustomHeaders(rawText) {
    const clean = String(rawText ?? '').trim();
    if (!clean) return {};
    const out = {};

    if (clean.startsWith('{')) {
        const parsed = JSON.parse(clean);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('自定义请求头 JSON 必须是键值对象');
        }
        for (const [k, v] of Object.entries(parsed)) {
            const key = String(k || '').trim();
            const val = String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
            if (!key || RESTRICTED_HEADER_RE.test(key)) continue;
            out[key] = val;
        }
        return out;
    }

    for (const line of clean.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
        const colon = trimmed.indexOf(':');
        if (colon <= 0) continue;
        const key = trimmed.slice(0, colon).trim();
        const val = trimmed.slice(colon + 1).replace(/[\r\n]+/g, ' ').trim();
        if (!key || RESTRICTED_HEADER_RE.test(key)) continue;
        out[key] = val;
    }
    return out;
}

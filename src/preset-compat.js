import { MACRO_NAMES } from './constants.js';
import { getSTContext } from './storage.js';

// Patterns identifying prose-specific preset entries that should be stripped when
// borrowing a user's ST Chat Completion preset skeleton for background creative calls (Director / Storyboard).
const PROSE_CLUTTER_NAME_RX = /(文风|字数|篇幅|状态栏|思维链|cot|format|输出格式|排版|视角|人称|推进|节奏|代写|length|pace|pov|style|word\s*count)/i;
const PROSE_CLUTTER_ID_RX = /^(pov-|pace-|len-|player-|lang-|style-|cot|format|status)/i;

/**
 * Extract a clean jailbreak/compliance skeleton from a SillyTavern OpenAI/CC preset.
 * Never invents or hardcodes any standalone jailbreak—strictly reuses the user's installed preset.
 * Inspired by random-event-director's preset-filter.js.
 */
export function extractPresetSkeleton(presetName = '') {
    const ctx = getSTContext();
    let rawPreset = null;

    if (presetName && typeof ctx.getPresetManager === 'function') {
        const pm = ctx.getPresetManager('openai');
        if (pm && typeof pm.getCompletionPresetByName === 'function') {
            rawPreset = pm.getCompletionPresetByName(presetName);
        }
    }
    if (!rawPreset) {
        rawPreset = ctx.chatCompletionSettings;
    }
    if (!rawPreset || !Array.isArray(rawPreset.prompts)) {
        return { prefixMessages: [], suffixMessages: [] };
    }

    const orders = Array.isArray(rawPreset.prompt_order) ? rawPreset.prompt_order : [];
    const charId = ctx.characterId;
    const orderObj =
        orders.find((o) => charId != null && String(o?.character_id) === String(charId)) ||
        orders.find((o) => Number(o?.character_id) === 100001) ||
        orders.find((o) => Number(o?.character_id) === 100000) ||
        orders[orders.length - 1];

    const byId = new Map(rawPreset.prompts.filter(Boolean).map((p) => [p.identifier, p]));
    const orderedIds = Array.isArray(orderObj?.order)
        ? orderObj.order.filter((item) => item && item.enabled !== false).map((item) => item.identifier)
        : rawPreset.prompts.filter((p) => p && p.enabled !== false).map((p) => p.identifier);

    const prefixMessages = [];
    const suffixMessages = [];
    let seenChatHistory = false;

    for (const ident of orderedIds) {
        if (ident === 'chatHistory') {
            seenChatHistory = true;
            continue;
        }
        const entry = byId.get(ident);
        if (!entry || entry.marker) continue;
        const content = String(entry.content || '').trim();
        if (!content) continue;
        const role = ['system', 'user', 'assistant'].includes(entry.role) ? entry.role : 'system';
        const name = String(entry.name || ident || '');

        // Skip prose-length / POV / style / pace entries so they don't hijack JSON director/storyboard output
        if (PROSE_CLUTTER_ID_RX.test(ident) || PROSE_CLUTTER_NAME_RX.test(name)) {
            continue;
        }
        // Keep core premise, handshake pairs, compliance anchors
        const msg = { role, content };
        if (seenChatHistory) {
            suffixMessages.push(msg);
        } else {
            prefixMessages.push(msg);
        }
    }

    return { prefixMessages, suffixMessages };
}

/**
 * Locate exact semantic injection anchors in eventData.chat during CHAT_COMPLETION_PROMPT_READY.
 * - staticIndex: after header jailbreaks & character/world definitions, strictly BEFORE handshake pair / chatHistory-0
 *   (protects header jailbreaks AND maximizes Prefix Cache hit rate).
 * - dynamicIndex: strictly AFTER chatHistory-last, BEFORE preset tail functional blocks (CoT / closing-lock / Prefill).
 */
export function locatePromptAnchors(chatArray, promptManagerRef = null) {
    const ctx = getSTContext();
    const n = chatArray.length;
    const diag = {
        method: 'fallback_structure',
        totalMessages: n,
        staticIndex: 0,
        dynamicIndex: n,
        identifiersSample: [],
    };

    // Method 1: Read exact message identifiers from SillyTavern's PromptManager if exposed & un-squashed
    let pmMessages = null;
    try {
        const pm = promptManagerRef || ctx.promptManager || window?.promptManager;
        const coll = pm?.messages;
        if (coll && typeof coll.flatten === 'function') {
            pmMessages = coll.flatten();
        } else if (Array.isArray(coll?.collection)) {
            pmMessages = coll.collection;
        }
    } catch {
        pmMessages = null;
    }

    if (Array.isArray(pmMessages) && pmMessages.length === n) {
        const ids = pmMessages.map((m) => String(m?.identifier || m?.name || ''));
        diag.identifiersSample = ids.slice(0, 12).concat(ids.length > 12 ? ['...'].concat(ids.slice(-6)) : []);

        const firstChatIdx = ids.findIndex((id) => id === 'chatHistory' || id.startsWith('chatHistory-'));
        let lastChatIdx = -1;
        for (let i = ids.length - 1; i >= 0; i--) {
            if (ids[i] === 'chatHistory' || ids[i].startsWith('chatHistory-')) {
                lastChatIdx = i;
                break;
            }
        }

        if (firstChatIdx !== -1 && lastChatIdx !== -1) {
            // Look backwards from firstChatIdx to avoid splitting a handshake user/assistant pair right before chatHistory
            let staticIdx = firstChatIdx;
            if (staticIdx >= 2 && chatArray[staticIdx - 1]?.role === 'assistant' && chatArray[staticIdx - 2]?.role === 'user') {
                const prevId = ids[staticIdx - 1] || '';
                if (!prevId.startsWith('chatHistory')) {
                    staticIdx = staticIdx - 2;
                }
            }
            // Also check worldInfoAfter marker if present before staticIdx
            const wiAfterIdx = ids.indexOf('worldInfoAfter');
            if (wiAfterIdx !== -1 && wiAfterIdx < staticIdx) {
                staticIdx = wiAfterIdx + 1;
            }

            diag.method = 'prompt_manager_identifiers';
            diag.staticIndex = Math.max(0, Math.min(staticIdx, n));
            diag.dynamicIndex = Math.max(diag.staticIndex, Math.min(lastChatIdx + 1, n));
            return diag;
        }
    }

    // Method 2: Structural matching against ctx.chat (works cleanly even when Squash merged system messages!)
    const visibleChat = (ctx.chat || []).filter((m) => m && !m.is_system && String(m.mes || '').trim());
    if (visibleChat.length > 0) {
        const firstAnchor = String(visibleChat[0].mes || '').trim().slice(0, 48);
        const lastAnchor = String(visibleChat[visibleChat.length - 1].mes || '').trim().slice(0, 48);

        let firstIdx = -1;
        let lastIdx = -1;
        for (let i = 0; i < n; i++) {
            const c = String(chatArray[i]?.content || '');
            if (firstIdx === -1 && firstAnchor && c.includes(firstAnchor)) {
                firstIdx = i;
            }
            if (lastAnchor && c.includes(lastAnchor)) {
                lastIdx = i;
            }
        }

        if (firstIdx !== -1 && lastIdx !== -1) {
            let staticIdx = firstIdx;
            // Don't split a preset handshake pair (user + assistant) immediately preceding chat[0]
            if (staticIdx >= 2 && chatArray[staticIdx - 1]?.role === 'assistant' && chatArray[staticIdx - 2]?.role === 'user') {
                staticIdx = staticIdx - 2;
            }
            diag.method = 'chat_content_anchor';
            diag.staticIndex = Math.max(0, staticIdx);
            diag.dynamicIndex = Math.min(n, lastIdx + 1);
            return diag;
        }
    }

    // Method 3: Safe fallback — static after leading system messages, dynamic before trailing assistant prefill / closing user block
    let staticIdx = 0;
    while (staticIdx < n && chatArray[staticIdx]?.role === 'system') {
        staticIdx++;
    }
    let dynamicIdx = n;
    if (dynamicIdx > 0 && chatArray[dynamicIdx - 1]?.role === 'assistant') {
        // Never overwrite or jump past an Assistant Prefill
        dynamicIdx--;
    }
    diag.staticIndex = staticIdx;
    diag.dynamicIndex = Math.max(staticIdx, dynamicIdx);
    return diag;
}

/**
 * Detect whether the user's preset already placed any {{ad_*}} macro slot so we yield cleanly without duplicating.
 */
export function detectMacroPresence(chatArray, renderedBlocks) {
    const used = { lore: false, memory: false, style: false, director: false };
    const fullText = chatArray.map((m) => String(m?.content || '')).join('\n');
    const checks = [
        ['lore', renderedBlocks.loreMarker],
        ['memory', renderedBlocks.memoryMarker],
        ['style', renderedBlocks.styleMarker],
        ['director', renderedBlocks.directorMarker],
    ];
    for (const [k, marker] of checks) {
        if (marker && fullText.includes(marker)) {
            used[k] = true;
        }
    }
    return used;
}

export function registerAutoDirectorMacros(getBlockFn) {
    const ctx = getSTContext();
    if (typeof ctx.registerMacro !== 'function') return;
    const map = [
        [MACRO_NAMES.LORE, 'lore'],
        [MACRO_NAMES.MEMORY, 'memory'],
        [MACRO_NAMES.STYLE, 'style'],
        [MACRO_NAMES.DIRECTOR, 'director'],
    ];
    for (const [macroName, blockKey] of map) {
        try {
            ctx.registerMacro(macroName, () => getBlockFn(blockKey) || '');
        } catch (err) {
            console.warn(`[AutoDirector] Failed to register macro {{${macroName}}}:`, err);
        }
    }
}

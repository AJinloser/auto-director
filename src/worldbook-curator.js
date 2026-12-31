import { LORE_CATEGORIES } from './constants.js';
import { getSettings, getSTContext, idbGet, idbPut, simpleHash } from './storage.js';
import { callLLM, parseJsonFromLLM } from './llm-client.js';
import { buildWorldbookIndexPrompt } from './prompts.js';
import { stripEjsTemplates } from './text-utils.js';
import { logEvent } from './logger.js';

let _wiModule = null;
async function getWorldInfoModule() {
    if (_wiModule) return _wiModule;
    try {
        _wiModule = await import('../../../../world-info.js');
    } catch (err) {
        logEvent('warn', 'worldbook', '无法直接导入 ../../../../world-info.js', err);
        _wiModule = {};
    }
    return _wiModule;
}

export function makeEntryKey(worldName, uid) {
    return `${worldName}::${uid}`;
}

/**
 * Collect all managed worldbook names for the current character/chat/settings.
 */
export async function getManagedWorldNames() {
    const ctx = getSTContext();
    const settings = getSettings();
    const wi = await getWorldInfoModule();
    const names = new Set();

    // 1. Active character embedded/linked worldbook + extra charLore
    const char = ctx.characters?.[ctx.characterId];
    const baseCharWorld = char?.data?.extensions?.world;
    if (baseCharWorld) names.add(baseCharWorld);

    const charAvatar = char?.avatar;
    if (charAvatar && wi.world_info?.charLore) {
        const fileName = charAvatar.replace(/\.[^.]+$/, '');
        const extra = wi.world_info.charLore.find((e) => e.name === fileName || e.name === charAvatar);
        if (Array.isArray(extra?.extraBooks)) {
            for (const b of extra.extraBooks) if (b) names.add(b);
        }
    }

    // 2. Active chat lorebook
    const chatWorld = ctx.chatMetadata?.world_info;
    if (chatWorld) names.add(chatWorld);

    // 3. Globally selected lorebooks in ST
    if (Array.isArray(wi.selected_world_info)) {
        for (const b of wi.selected_world_info) if (b) names.add(b);
    }

    // 4. Extra external worldbooks explicitly enabled inside AutoDirector
    if (Array.isArray(settings.extraManagedWorlds)) {
        for (const b of settings.extraManagedWorlds) if (b) names.add(b);
    }

    return Array.from(names);
}

export async function listAllAvailableWorldNames() {
    const wi = await getWorldInfoModule();
    return Array.isArray(wi.world_names) ? [...wi.world_names] : [];
}

/**
 * Load all enabled entries across all managed worldbooks (plus inline character_book if not linked to a world file).
 */
export async function loadManagedEntries() {
    const ctx = getSTContext();
    const wi = await getWorldInfoModule();
    const worldNames = await getManagedWorldNames();
    const entries = [];
    const seen = new Set();

    if (typeof wi.loadWorldInfo === 'function') {
        for (const worldName of worldNames) {
            const data = await wi.loadWorldInfo(worldName);
            if (!data || !data.entries) continue;
            for (const raw of Object.values(data.entries)) {
                if (!raw || raw.disable) continue;
                const content = stripEjsTemplates(raw.content);
                if (!content) continue;
                const key = makeEntryKey(worldName, raw.uid);
                if (seen.has(key)) continue;
                seen.add(key);
                entries.push({
                    key,
                    world: worldName,
                    uid: raw.uid,
                    comment: String(raw.comment || raw.name || '').trim(),
                    keys: Array.isArray(raw.key) ? raw.key : [],
                    constant: Boolean(raw.constant),
                    order: Number(raw.order ?? 100),
                    content,
                    contentHash: simpleHash(content),
                });
            }
        }
    }

    // Fallback: if character has embedded character_book entries not yet saved as a separate world file
    const char = ctx.characters?.[ctx.characterId];
    const embedded = char?.data?.character_book?.entries;
    if (entries.length === 0 && Array.isArray(embedded) && embedded.length > 0) {
        const wName = char?.name || 'character_embedded';
        for (let i = 0; i < embedded.length; i++) {
            const raw = embedded[i];
            if (!raw || raw.enabled === false) continue;
            const content = stripEjsTemplates(raw.content);
            if (!content) continue;
            const uid = raw.id ?? i;
            const key = makeEntryKey(wName, uid);
            entries.push({
                key,
                world: wName,
                uid,
                comment: String(raw.comment || raw.name || '').trim(),
                keys: Array.isArray(raw.keys) ? raw.keys : [],
                constant: Boolean(raw.constant),
                order: Number(raw.insertion_order ?? 100),
                content,
                contentHash: simpleHash(content),
            });
        }
    }

    entries.sort((a, b) => a.order - b.order || String(a.key).localeCompare(String(b.key)));
    return entries;
}

/**
 * Determine whether an entry belongs to the constant Foundation (常驻基座),
 * the active L1 Curated Pool, or is excluded (e.g. giant standalone style guide).
 */
export function resolveEntryRole(entry, indexRecord, settings, isLightweightCard = false) {
    const override = settings.foundationOverrides?.[entry.key];
    if (override === 'pin') return 'foundation';
    if (override === 'exclude') return 'excluded';

    if (isLightweightCard) return 'foundation';

    const cat = indexRecord?.category || '';
    const isStyleCategory = cat === '风格与写作指令';
    const looksLikeGiantStyle =
        entry.content.length > 6000 &&
        (isStyleCategory || /(文风|修辞|词库|骨架|语法规则|style\s*guide)/i.test(entry.comment));

    if (looksLikeGiantStyle || isStyleCategory) {
        // Isolate standalone writing-style entries out of plot curation & foundation so Style Engine controls style cleanly
        return 'style_isolated';
    }

    if (entry.constant) {
        return 'foundation';
    }
    return 'curated';
}

/**
 * Build or incrementally refresh the universal L1 Semantic Index in IndexedDB.
 * Lightweight single-character cards (<=6 entries and <6000 total chars) skip LLM indexing cleanly.
 */
export async function ensureWorldbookIndex({ forceRebuild = false, onProgress = null } = {}) {
    const entries = await loadManagedEntries();
    const totalChars = entries.reduce((sum, e) => sum + e.content.length, 0);
    const isLightweight = entries.length <= 6 && totalChars < 6000;

    const indexMap = new Map();
    const toIndex = [];

    for (const entry of entries) {
        if (isLightweight) {
            indexMap.set(entry.key, {
                key: entry.key,
                world: entry.world,
                uid: entry.uid,
                contentHash: entry.contentHash,
                category: '规则与设定',
                title: entry.comment || `条目#${entry.uid}`,
                summary: entry.content.slice(0, 48).replace(/\s+/g, ' '),
            });
            continue;
        }
        const cached = forceRebuild ? null : await idbGet('lore_index', entry.key);
        if (cached && cached.contentHash === entry.contentHash && cached.category && cached.summary) {
            indexMap.set(entry.key, cached);
        } else {
            toIndex.push(entry);
        }
    }

    if (toIndex.length > 0) {
        const BATCH_SIZE = 16;
        const CONCURRENCY = 3;
        const batches = [];
        for (let i = 0; i < toIndex.length; i += BATCH_SIZE) {
            batches.push(toIndex.slice(i, i + BATCH_SIZE));
        }
        let completedBatches = 0;

        async function processBatch(batch, bIdx) {
            onProgress?.({
                phase: 'indexing',
                currentBatch: bIdx + 1,
                totalBatches: batches.length,
                doneEntries: completedBatches * BATCH_SIZE,
                totalToIndex: toIndex.length,
            });
            const prompt = buildWorldbookIndexPrompt(batch);
            let parsed = null;
            for (let parseAttempt = 0; parseAttempt <= 2; parseAttempt++) {
                const res = await callLLM('indexer', [
                    { role: 'system', content: prompt.system },
                    { role: 'user', content: prompt.user },
                ]);
                try {
                    parsed = parseJsonFromLLM(res.text);
                    break;
                } catch (err) {
                    if (parseAttempt >= 2) {
                        logEvent('error', 'indexer', `批次 ${bIdx + 1}/${batches.length} JSON 解析失败且重试耗尽: ${err.message}`);
                        throw err;
                    }
                    logEvent('warn', 'indexer', `批次 ${bIdx + 1}/${batches.length} JSON 解析失败，重试 (${parseAttempt + 1}/2): ${err.message}`);
                }
            }
            const items = Array.isArray(parsed?.items) ? parsed.items : [];
            const byId = new Map(items.map((it) => [String(it.id), it]));

            for (const entry of batch) {
                const it = byId.get(entry.key);
                const cat = LORE_CATEGORIES.includes(it?.category) ? it.category : '规则与设定';
                const rec = {
                    key: entry.key,
                    world: entry.world,
                    uid: entry.uid,
                    contentHash: entry.contentHash,
                    category: cat,
                    title: String(it?.title || entry.comment || `条目#${entry.uid}`).trim().slice(0, 28),
                    summary: String(it?.summary || entry.content.slice(0, 45).replace(/\s+/g, ' ')).trim().slice(0, 80),
                    updatedAt: Date.now(),
                };
                await idbPut('lore_index', rec);
                indexMap.set(entry.key, rec);
            }
            completedBatches++;
        }

        let nextIdx = 0;
        const workers = Array.from({ length: Math.min(CONCURRENCY, batches.length) }, async () => {
            while (nextIdx < batches.length) {
                const idx = nextIdx++;
                await processBatch(batches[idx], idx);
            }
        });
        await Promise.all(workers);
    }

    onProgress?.({
        phase: 'done',
        totalEntries: entries.length,
        newlyIndexed: toIndex.length,
    });

    return { entries, indexMap, isLightweight };
}

function shuffleArray(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/**
 * Format curated L1 entries into a compact category-grouped catalog for the Director.
 * Shuffles non-cooldown entries within each category when shuffle=true to eliminate LLM primacy bias
 * on large worldbooks, while placing recently-used cooldown entries at the bottom of each category.
 */
export function formatCuratedCatalogText({
    curatedEntries,
    loreCooldowns = {},
    currentEpisodeNumber = 1,
    shuffle = false,
} = {}) {
    const settings = getSettings();
    const cdWindow = settings.loreCooldownEpisodes || 2;
    const byCat = new Map();
    for (const cat of LORE_CATEGORIES) byCat.set(cat, []);
    for (const item of curatedEntries || []) {
        const cat = item.rec?.category || '规则与设定';
        if (!byCat.has(cat)) byCat.set(cat, []);
        byCat.get(cat).push(item);
    }

    const lines = [];
    for (const [cat, list] of byCat.entries()) {
        if (!list.length || cat === '风格与写作指令') continue;
        const fresh = [];
        const cooled = [];
        for (const item of list) {
            const cd = loreCooldowns[item.entry.key];
            if (cd && currentEpisodeNumber - cd.lastEpisode <= cdWindow) {
                cooled.push(item);
            } else {
                fresh.push(item);
            }
        }
        const ordered = [...(shuffle ? shuffleArray(fresh) : fresh), ...cooled];
        lines.push(`### 【${cat}】（${ordered.length}条）`);
        for (const { entry, rec } of ordered) {
            const cd = loreCooldowns[entry.key];
            let cdTag = '';
            if (cd && currentEpisodeNumber - cd.lastEpisode <= cdWindow) {
                cdTag = ` [近期已用:第${cd.lastEpisode}章]`;
            } else if (cd && cd.useCount > 0) {
                cdTag = ` [曾用${cd.useCount}次]`;
            }
            lines.push(`- [${entry.key}] ${rec?.title || entry.comment}：${rec?.summary || ''}${cdTag}`);
        }
    }
    return lines.join('\n');
}

/**
 * Build a card-agnostic random exploration spotlight from fresh (unexplored) L1 entries.
 * Breaks LLM language-prior mode collapse on large worldbooks while keeping the full catalog available
 * so the Director can pair spotlight seeds with any matching companion entries from the full worldbook.
 */
export function buildExplorationSpotlightText({
    curatedEntries = [],
    recentExploredKeys = [],
    loreCooldowns = {},
    currentEpisodeNumber = 1,
} = {}) {
    if (curatedEntries.length < 20) return '';
    const settings = getSettings();
    const cdWindow = settings.loreCooldownEpisodes || 2;
    const recentSet = new Set(Array.isArray(recentExploredKeys) ? recentExploredKeys : []);

    const perCatQuota = {
        '地点与场域': 3,
        '角色与势力': 4,
        '规则与设定': 2,
        '事件与玩法素材': 4,
        '物品与道具': 2,
    };

    const byCat = new Map();
    for (const item of curatedEntries) {
        const cat = item.rec?.category || '规则与设定';
        if (cat === '风格与写作指令') continue;
        if (!byCat.has(cat)) byCat.set(cat, []);
        byCat.get(cat).push(item);
    }

    const lines = [];
    for (const [cat, quota] of Object.entries(perCatQuota)) {
        const list = byCat.get(cat) || [];
        if (!list.length) continue;
        const fresh = list.filter(({ entry }) => {
            if (recentSet.has(entry.key)) return false;
            const cd = loreCooldowns[entry.key];
            return !(cd && currentEpisodeNumber - cd.lastEpisode <= cdWindow);
        });
        const pool = fresh.length >= quota ? fresh : list;
        const picked = shuffleArray(pool).slice(0, quota);
        for (const { entry, rec } of picked) {
            lines.push(`- [${entry.key}] (${cat}) ${rec?.title || entry.comment}：${rec?.summary || ''}`);
        }
    }
    return lines.join('\n');
}

/**
 * Assemble:
 * - foundationEntries: always injected in static prefix
 * - curatedCatalogText: compact L1 catalog for the Director (~2.5k tokens for 160 entries)
 * - entryByKey: fast lookup map
 */
export async function getWorldbookView({ loreCooldowns = {}, currentEpisodeNumber = 1 } = {}) {
    const settings = getSettings();
    const { entries, indexMap, isLightweight } = await ensureWorldbookIndex({ forceRebuild: false });

    const foundationEntries = [];
    const curatedEntries = [];
    const isolatedStyleEntries = [];
    const entryByKey = new Map();

    for (const entry of entries) {
        entryByKey.set(entry.key, entry);
        const rec = indexMap.get(entry.key);
        const role = resolveEntryRole(entry, rec, settings, isLightweight);
        if (role === 'foundation') {
            foundationEntries.push({ entry, rec });
        } else if (role === 'curated') {
            curatedEntries.push({ entry, rec });
        } else if (role === 'style_isolated') {
            isolatedStyleEntries.push({ entry, rec });
        }
    }

    const curatedCatalogText = formatCuratedCatalogText({
        curatedEntries,
        loreCooldowns,
        currentEpisodeNumber,
        shuffle: false,
    });

    return {
        entries,
        indexMap,
        isLightweight,
        foundationEntries,
        curatedEntries,
        isolatedStyleEntries,
        entryByKey,
        curatedCatalogText,
    };
}

/**
 * Format Foundation lore + Chapter-selected full worldbook entries for static prefix injection.
 */
export function buildStaticLorePrompt({ foundationEntries, selectedIds = [], entryByKey, maxSelectedChars = 16000 }) {
    const blocks = [];

    if (foundationEntries && foundationEntries.length > 0) {
        const fText = foundationEntries
            .map(({ entry, rec }) => `### ${rec?.title || entry.comment || entry.key}\n${entry.content}`)
            .join('\n\n');
        blocks.push(`<world_foundation_lore>\n${fText}\n</world_foundation_lore>`);
    }

    const selectedBlocks = [];
    const seen = new Set(foundationEntries.map((x) => x.entry.key));
    let usedChars = 0;
    for (const id of selectedIds || []) {
        const key = String(id).trim();
        if (!key || seen.has(key)) continue;
        const entry = entryByKey?.get(key);
        if (!entry) continue;
        seen.add(key);
        const remaining = maxSelectedChars - usedChars;
        if (remaining < 400) break;
        const body = entry.content.length > remaining ? `${entry.content.slice(0, remaining)}\n...（因预算截断）` : entry.content;
        usedChars += body.length;
        selectedBlocks.push(`### ${entry.comment || key}\n${body}`);
    }

    if (selectedBlocks.length > 0) {
        blocks.push(`<episode_active_lore>\n以下为本章导演按需调度的世界书完整设定（请有机融合与拓展演绎，严禁生搬硬套）：\n\n${selectedBlocks.join('\n\n')}\n</episode_active_lore>`);
    }

    return blocks.join('\n\n');
}

/**
 * Official ST WORLDINFO_ENTRIES_LOADED hook handler:
 * Non-destructively suppresses native keyword-triggered scanning for managed books so AutoDirector has clean, zero-waste control.
 */
export async function handleWorldInfoEntriesLoaded(payload) {
    const settings = getSettings();
    if (!settings.enabled || !settings.takeoverWorldbook) return;
    if (!payload || typeof payload !== 'object') return;

    const managedWorlds = new Set(await getManagedWorldNames());
    if (managedWorlds.size === 0) return;

    for (const bucket of ['globalLore', 'characterLore', 'chatLore', 'personaLore']) {
        const arr = payload[bucket];
        if (!Array.isArray(arr) || arr.length === 0) continue;
        for (let i = arr.length - 1; i >= 0; i--) {
            const e = arr[i];
            if (e && managedWorlds.has(e.world)) {
                arr.splice(i, 1);
            }
        }
    }
}

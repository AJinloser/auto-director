import {
    EXT_ID,
    DB_NAME,
    DB_VERSION,
    DEFAULT_SETTINGS,
    DEFAULT_STORYBOARD_DIRECTOR_PROMPT,
    STORYBOARD_PROMPT_VERSION,
    createEmptyChatState,
} from './constants.js';
import { migrateLegacyPlotSettings } from './plot-framework.js';
import { DEFAULT_ART_STYLE_ID, upsertCustomArtStylePreset } from './presets/art-styles.js';

let _dbPromise = null;

function openDB() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('lore_index')) {
                db.createObjectStore('lore_index', { keyPath: 'key' });
            }
            if (!db.objectStoreNames.contains('images')) {
                db.createObjectStore('images', { keyPath: 'key' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return _dbPromise;
}

export async function idbGet(storeName, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
    });
}

export async function idbPut(storeName, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).put(value);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
    });
}

export async function idbGetAll(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

export async function idbDelete(storeName, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
    });
}

function fillDefaultsInPlace(target, defaults) {
    if (!target || typeof target !== 'object') return structuredClone(defaults);
    if (Array.isArray(defaults)) return Array.isArray(target) ? target : structuredClone(defaults);
    for (const [k, v] of Object.entries(defaults)) {
        if (target[k] === undefined) {
            target[k] = structuredClone(v);
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
            if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
                target[k] = structuredClone(v);
            } else {
                fillDefaultsInPlace(target[k], v);
            }
        }
    }
    return target;
}

function normalizeEpisodeInPlace(ep) {
    if (!ep || typeof ep !== 'object') return;
    if (!ep.chapter_title && ep.episode_title) ep.chapter_title = ep.episode_title;
    if (!ep.chapter_summary && ep.episode_premise) ep.chapter_summary = ep.episode_premise;
    if (!ep.dossier_impact_goal && ep.world_impact_goal) ep.dossier_impact_goal = ep.world_impact_goal;
    if (!Array.isArray(ep.sections) && Array.isArray(ep.beats)) {
        ep.sections = ep.beats.map((b, i) => ({
            section_number: b.beat_number || i + 1,
            section_title: b.beat_title || `第 ${i + 1} 节`,
            pov: b.pov || '',
            location_and_cast: b.scene_setting || '',
            plot_content: [b.scene_goal, b.obstacle_and_twist].filter(Boolean).join(' '),
            continuity_notes: b.required_continuity || '',
            style_modules: Array.isArray(b.style_modules) ? b.style_modules : [],
            auto_user_action: b.auto_user_action || '',
        }));
    }
    if (ep.sectionIndex === undefined && ep.beatIndex !== undefined) {
        ep.sectionIndex = Number(ep.beatIndex) || 0;
    }
    if (ep.sectionIndex === undefined) ep.sectionIndex = 0;
}

export function getSTContext() {
    if (typeof SillyTavern === 'undefined' || !SillyTavern.getContext) {
        throw new Error('[AutoDirector] SillyTavern.getContext() is unavailable.');
    }
    return SillyTavern.getContext();
}

function migrateStoryboardSettings(cur) {
    const sb = cur?.storyboard;
    if (!sb || typeof sb !== 'object') return;

    if (!sb.directorPromptCustomized && Number(sb.promptVersion || 1) < STORYBOARD_PROMPT_VERSION) {
        sb.directorPrompt = DEFAULT_STORYBOARD_DIRECTOR_PROMPT;
        sb.promptVersion = STORYBOARD_PROMPT_VERSION;
    }

    const nai = sb.nai;
    if (nai && typeof nai === 'object' && !sb.activeArtStyleId) {
        const legacyArtist = String(nai.artistPrefix || '').trim();
        const legacyQuality = String(nai.qualityTags || '').trim();
        const legacyNeg = String(nai.negativePrompt || '').trim();
        if (legacyArtist) {
            upsertCustomArtStylePreset(sb, {
                id: 'migrated_custom_style',
                name: '旧版自定义画风',
                description: '由旧版画师前缀配置自动迁移',
                fixedPositive: [legacyArtist, legacyQuality].filter(Boolean).join(', '),
                fixedNegative: legacyNeg,
            });
        } else {
            sb.activeArtStyleId = DEFAULT_ART_STYLE_ID;
        }
        delete nai.artistPrefix;
        delete nai.qualityTags;
        delete nai.negativePrompt;
    }
}

export function getSettings() {
    const ctx = getSTContext();
    if (!ctx.extensionSettings[EXT_ID]) {
        ctx.extensionSettings[EXT_ID] = structuredClone(DEFAULT_SETTINGS);
    } else {
        const cur = ctx.extensionSettings[EXT_ID];
        migrateLegacyPlotSettings(cur);
        migrateStoryboardSettings(cur);
        if (cur.targetSectionsPerChapter === undefined && cur.targetBeatsPerEpisode !== undefined) {
            cur.targetSectionsPerChapter = Number(cur.targetBeatsPerEpisode) || 4;
        }
        fillDefaultsInPlace(cur, DEFAULT_SETTINGS);
    }
    return ctx.extensionSettings[EXT_ID];
}

export function saveSettings() {
    const ctx = getSTContext();
    ctx.saveSettingsDebounced();
}

export function getChatState() {
    const ctx = getSTContext();
    if (!ctx.chatMetadata) return createEmptyChatState();
    if (!ctx.chatMetadata[EXT_ID] || typeof ctx.chatMetadata[EXT_ID] !== 'object') {
        ctx.chatMetadata[EXT_ID] = createEmptyChatState();
    } else {
        const st = ctx.chatMetadata[EXT_ID];
        if (!st.volumeOutline && st.volumeBlueprint) {
            st.volumeOutline = {
                scale_mode: 'long_serial',
                volume_title: st.volumeBlueprint.volume_title || '',
                core_premise: st.volumeBlueprint.macro_arc || '',
                lore_anchor_plan: { focus_lore_ids: [], world_extension_direction: '' },
                cast_arcs: [],
                chapter_roadmap: [],
                ending_and_hooks: Array.isArray(st.volumeBlueprint.upcoming_hooks)
                    ? st.volumeBlueprint.upcoming_hooks.join('；')
                    : '',
            };
        }
        fillDefaultsInPlace(st, createEmptyChatState());
        normalizeEpisodeInPlace(st.currentEpisode);
    }
    return ctx.chatMetadata[EXT_ID];
}

export async function saveChatState(immediate = false) {
    const ctx = getSTContext();
    if (immediate && typeof ctx.saveMetadata === 'function') {
        await ctx.saveMetadata();
    } else if (typeof ctx.saveMetadataDebounced === 'function') {
        ctx.saveMetadataDebounced();
    }
}

export function resetChatState() {
    const ctx = getSTContext();
    if (ctx.chatMetadata) {
        ctx.chatMetadata[EXT_ID] = createEmptyChatState();
    }
    return getChatState();
}

export function captureFloorSnapshot(floorIndex, swipeId = 0) {
    const state = getChatState();
    const key = `${floorIndex}:${swipeId}`;
    state.snapshots[key] = {
        ts: Date.now(),
        volumeNumber: state.volumeNumber,
        volumeOutline: structuredClone(state.volumeOutline),
        episodeNumber: state.episodeNumber,
        turnCount: state.turnCount,
        currentEpisode: structuredClone(state.currentEpisode),
        livingDossier: state.livingDossier,
        characterVisualDna: structuredClone(state.characterVisualDna || {}),
        episodeSummaries: structuredClone(state.episodeSummaries),
        volumeMetaSummaries: structuredClone(state.volumeMetaSummaries),
        recentGameplayLog: structuredClone(state.recentGameplayLog || []),
        loreCooldowns: structuredClone(state.loreCooldowns),
        lastSettledFloor: state.lastSettledFloor ?? -1,
        lastSettledSwipe: state.lastSettledSwipe ?? -1,
        lastSettledHash: state.lastSettledHash || '',
    };
    const keys = Object.keys(state.snapshots);
    if (keys.length > 60) {
        keys.sort((a, b) => (state.snapshots[a]?.ts || 0) - (state.snapshots[b]?.ts || 0));
        for (const oldKey of keys.slice(0, keys.length - 60)) {
            delete state.snapshots[oldKey];
        }
    }
}

export function restoreFloorSnapshot(floorIndex, swipeId = 0) {
    const state = getChatState();
    const exactKey = `${floorIndex}:${swipeId}`;
    let snap = state.snapshots[exactKey];
    if (!snap) {
        const candidates = Object.entries(state.snapshots)
            .map(([k, v]) => {
                const [f] = k.split(':').map(Number);
                return { f, k, v };
            })
            .filter((x) => Number.isFinite(x.f) && x.f <= floorIndex)
            .sort((a, b) => b.f - a.f || (b.v?.ts || 0) - (a.v?.ts || 0));
        snap = candidates[0]?.v ?? null;
    }
    if (!snap) return false;
    state.volumeNumber = snap.volumeNumber ?? state.volumeNumber;
    state.volumeOutline = structuredClone(snap.volumeOutline ?? null);
    state.episodeNumber = snap.episodeNumber;
    state.turnCount = snap.turnCount;
    state.currentEpisode = structuredClone(snap.currentEpisode);
    normalizeEpisodeInPlace(state.currentEpisode);
    state.livingDossier = snap.livingDossier;
    state.characterVisualDna = structuredClone(snap.characterVisualDna || {});
    state.episodeSummaries = structuredClone(snap.episodeSummaries);
    state.volumeMetaSummaries = structuredClone(snap.volumeMetaSummaries);
    state.recentGameplayLog = structuredClone(snap.recentGameplayLog || []);
    state.loreCooldowns = structuredClone(snap.loreCooldowns);
    state.lastSettledFloor = snap.lastSettledFloor ?? -1;
    state.lastSettledSwipe = snap.lastSettledSwipe ?? -1;
    state.lastSettledHash = snap.lastSettledHash || '';
    return true;
}

export function simpleHash(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(36);
}

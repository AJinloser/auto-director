import { EXT_ID, DB_NAME, DB_VERSION, DEFAULT_SETTINGS, createEmptyChatState } from './constants.js';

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

export function getSTContext() {
    if (typeof SillyTavern === 'undefined' || !SillyTavern.getContext) {
        throw new Error('[AutoDirector] SillyTavern.getContext() is unavailable.');
    }
    return SillyTavern.getContext();
}

export function getSettings() {
    const ctx = getSTContext();
    if (!ctx.extensionSettings[EXT_ID]) {
        ctx.extensionSettings[EXT_ID] = structuredClone(DEFAULT_SETTINGS);
    } else {
        fillDefaultsInPlace(ctx.extensionSettings[EXT_ID], DEFAULT_SETTINGS);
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
        fillDefaultsInPlace(ctx.chatMetadata[EXT_ID], createEmptyChatState());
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

// Snapshot key bound to (floorIndex, swipeId) for clean Swipe / Delete / Branch rollback
export function captureFloorSnapshot(floorIndex, swipeId = 0) {
    const state = getChatState();
    const key = `${floorIndex}:${swipeId}`;
    state.snapshots[key] = {
        ts: Date.now(),
        episodeNumber: state.episodeNumber,
        turnCount: state.turnCount,
        volumeBlueprint: structuredClone(state.volumeBlueprint),
        currentEpisode: structuredClone(state.currentEpisode),
        livingDossier: state.livingDossier,
        episodeSummaries: structuredClone(state.episodeSummaries),
        volumeMetaSummaries: structuredClone(state.volumeMetaSummaries),
        loreCooldowns: structuredClone(state.loreCooldowns),
    };
    // Keep snapshots bounded to last 60 floor-swipes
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
        // Find nearest snapshot <= floorIndex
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
    state.episodeNumber = snap.episodeNumber;
    state.turnCount = snap.turnCount;
    state.volumeBlueprint = structuredClone(snap.volumeBlueprint);
    state.currentEpisode = structuredClone(snap.currentEpisode);
    state.livingDossier = snap.livingDossier;
    state.episodeSummaries = structuredClone(snap.episodeSummaries);
    state.volumeMetaSummaries = structuredClone(snap.volumeMetaSummaries);
    state.loreCooldowns = structuredClone(snap.loreCooldowns);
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

/**
 * Unified Status Bus & Sanitized Diagnostic Logger for AutoDirector.
 * Keeps a ring buffer of recent runtime events, errors, and phase transitions,
 * and exports a strictly secret-free diagnostic report for debugging.
 */

const MAX_LOGS = 200;
const SESSION_KEY = 'ad_diag_logs_v1';

const _logs = [];
const _statusListeners = new Set();
let _currentStatus = { phase: 'idle', message: '就绪', ts: Date.now() };

// Restore recent session logs if available (survives accidental soft refreshes)
try {
    if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) _logs.push(...arr.slice(-MAX_LOGS));
        }
    }
} catch {
    // Ignore storage unavailability
}

export function sanitizeSecretString(text) {
    return String(text ?? '')
        .replace(/Bearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, 'Bearer [REDACTED]')
        .replace(/\b(?:sk-[A-Za-z0-9\-_]{10,}|pst-[A-Za-z0-9\-_]{10,}|AIza[0-9A-Za-z\-_]{20,})\b/g, '[REDACTED_KEY]');
}

function sanitizeDetail(detail) {
    if (detail == null) return undefined;
    if (typeof detail === 'string') return sanitizeSecretString(detail).slice(0, 800);
    if (detail instanceof Error) {
        return {
            name: detail.name,
            message: sanitizeSecretString(detail.message).slice(0, 500),
            stack: sanitizeSecretString(detail.stack || '').split('\n').slice(0, 6).join('\n'),
        };
    }
    try {
        const json = JSON.stringify(detail, (k, v) => {
            if (/apiKey|password|secret|token|authorization|customHeaders/i.test(k)) {
                return v ? '[REDACTED]' : '';
            }
            if (typeof v === 'string' && v.startsWith('data:image/')) {
                return `[IMAGE_DATA_URL:${v.length}B]`;
            }
            return typeof v === 'string' ? sanitizeSecretString(v).slice(0, 500) : v;
        });
        return JSON.parse(json);
    } catch {
        return sanitizeSecretString(String(detail)).slice(0, 500);
    }
}

function persistSessionLogs() {
    try {
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(_logs.slice(-80)));
        }
    } catch {
        // Ignore quota/sandbox errors
    }
}

export function logEvent(level, scope, message, detail = null) {
    const normLevel = ['info', 'warn', 'error'].includes(level) ? level : 'info';
    const cleanMsg = sanitizeSecretString(message).slice(0, 600);
    const entry = {
        ts: new Date().toISOString(),
        level: normLevel,
        scope: String(scope || 'core'),
        message: cleanMsg,
        ...(detail != null ? { detail: sanitizeDetail(detail) } : {}),
    };
    _logs.push(entry);
    if (_logs.length > MAX_LOGS) _logs.splice(0, _logs.length - MAX_LOGS);
    persistSessionLogs();

    const prefix = `[AutoDirector:${entry.scope}]`;
    if (normLevel === 'error') console.error(prefix, cleanMsg, detail ?? '');
    else if (normLevel === 'warn') console.warn(prefix, cleanMsg, detail ?? '');
    else console.log(prefix, cleanMsg);
    return entry;
}

export function getLogs() {
    return _logs.slice();
}

export function clearLogs() {
    _logs.length = 0;
    try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_KEY);
    } catch {
        // Ignore
    }
}

export function onStatusChange(fn) {
    _statusListeners.add(fn);
    return () => _statusListeners.delete(fn);
}

export function getCurrentStatus() {
    return { ..._currentStatus };
}

export function emitStatus(statusObj) {
    const next = {
        phase: String(statusObj?.phase || 'idle'),
        message: sanitizeSecretString(statusObj?.message || statusObj?.phase || '就绪'),
        ts: Date.now(),
        ...statusObj,
    };
    next.message = sanitizeSecretString(next.message);
    _currentStatus = { phase: next.phase, message: next.message, ts: next.ts };

    const lvl = next.phase === 'error' ? 'error' : next.phase === 'warn' ? 'warn' : 'info';
    _logs.push({
        ts: new Date(next.ts).toISOString(),
        level: lvl,
        scope: `status:${next.phase}`,
        message: next.message.slice(0, 600),
    });
    if (_logs.length > MAX_LOGS) _logs.splice(0, _logs.length - MAX_LOGS);
    persistSessionLogs();

    for (const fn of _statusListeners) {
        try {
            fn(next);
        } catch (err) {
            console.warn('[AutoDirector] status listener error:', err);
        }
    }
}

/**
 * Build a strictly secret-free diagnostic JSON bundle for troubleshooting.
 */
export function buildDiagnosticsReport({ version = '1.4.2', settings = null, state = null, chatLength = 0 } = {}) {
    const safeSettings = settings
        ? {
            enabled: Boolean(settings.enabled),
            takeoverWorldbook: Boolean(settings.takeoverWorldbook),
            reusePresetSkeleton: settings.reusePresetSkeleton !== false,
            storyScale: settings.storyScale,
            plotRecipe: settings.plotRecipe,
            plotAxes: settings.plotAxes,
            autoRunMode: settings.autoRunMode,
            manualChatAutoSettle: settings.manualChatAutoSettle !== false,
            interruptStrategy: settings.interruptStrategy,
            targetVolumeChapters: settings.targetVolumeChapters,
            targetSectionsPerChapter: settings.targetSectionsPerChapter,
            targetEpisodes: settings.targetEpisodes,
            workingWindowFloors: settings.workingWindowFloors,
            autoHideOldFloors: Boolean(settings.autoHideOldFloors),
            styleMode: settings.styleMode,
            activeStylePresetId: settings.activeStylePresetId,
            models: {
                frontier: {
                    mode: settings.models?.frontier?.mode,
                    apiUrl: settings.models?.frontier?.apiUrl ? '[SET]' : '',
                    hasApiKey: Boolean(String(settings.models?.frontier?.apiKey || '').trim()),
                    hasCustomHeaders: Boolean(String(settings.models?.frontier?.customHeaders || '').trim()),
                    model: settings.models?.frontier?.model || '',
                },
                utility: {
                    mode: settings.models?.utility?.mode,
                    apiUrl: settings.models?.utility?.apiUrl ? '[SET]' : '',
                    hasApiKey: Boolean(String(settings.models?.utility?.apiKey || '').trim()),
                    hasCustomHeaders: Boolean(String(settings.models?.utility?.customHeaders || '').trim()),
                    model: settings.models?.utility?.model || '',
                },
                slots: settings.models?.slots,
            },
            storyboard: {
                enabled: Boolean(settings.storyboard?.enabled),
                autoTriggerAfterBeat: Boolean(settings.storyboard?.autoTriggerAfterBeat),
                minPanelsPerFloor: settings.storyboard?.minPanelsPerFloor,
                maxPanelsPerFloor: settings.storyboard?.maxPanelsPerFloor,
                activeArtStyleId: settings.storyboard?.activeArtStyleId,
                naiModel: settings.storyboard?.nai?.model,
                hasNaiKey: Boolean(String(settings.storyboard?.nai?.apiKey || '').trim()),
                hasNaiCustomHeaders: Boolean(String(settings.storyboard?.nai?.customHeadersJson || '').trim()),
            },
        }
        : null;

    const ep = state?.currentEpisode;
    const illustSummary = {};
    for (const [floor, rec] of Object.entries(state?.illustrations || {})) {
        illustSummary[floor] = {
            stylePresetId: rec?.stylePresetId || '',
            updatedAt: rec?.updatedAt || 0,
            panels: (rec?.panels || []).map((p) => ({
                id: p.id,
                size: p.size,
                status: p.status,
                hasImageKey: Boolean(p.imageKey),
                error: p.error ? sanitizeSecretString(p.error).slice(0, 200) : '',
            })),
        };
    }

    return {
        exportedAt: new Date().toISOString(),
        version,
        environment: typeof navigator !== 'undefined'
            ? {
                userAgent: navigator.userAgent,
                viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '',
            }
            : { runtime: 'node' },
        currentStatus: getCurrentStatus(),
        chatSnapshot: {
            chatLength,
            running: Boolean(state?.running),
            turnCount: state?.turnCount || 0,
            volumeNumber: state?.volumeNumber || 0,
            episodeNumber: state?.episodeNumber || 0,
            currentEpisode: ep
                ? {
                    number: ep.number,
                    title: ep.chapter_title,
                    sectionIndex: ep.sectionIndex,
                    totalSections: ep.sections?.length || 0,
                    lastAdvancedFloor: ep.lastAdvancedFloor ?? -1,
                    startFloor: ep.startFloor ?? 0,
                    completed: Boolean(ep.completed),
                    selectedLoreCount: ep.selected_lore_ids?.length || 0,
                }
                : null,
            livingDossierChars: String(state?.livingDossier || '').length,
            episodeSummariesCount: state?.episodeSummaries?.length || 0,
            volumeMetaSummariesCount: state?.volumeMetaSummaries?.length || 0,
            lastSettledFloor: state?.lastSettledFloor ?? -1,
            lastSettledSwipe: state?.lastSettledSwipe ?? -1,
            illustrations: illustSummary,
            lastInjectionDiag: state?.lastInjectionDiag || null,
            callDiagnostics: state?.callDiagnostics || [],
        },
        settings: safeSettings,
        logs: getLogs(),
    };
}

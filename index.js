import {
    getChatState,
    getSettings,
    getSTContext,
    resetChatState,
    restoreFloorSnapshot,
    saveChatState,
    saveSettings,
} from './src/storage.js';
import { registerAutoDirectorMacros } from './src/preset-compat.js';
import { handleWorldInfoEntriesLoaded } from './src/worldbook-curator.js';
import {
    finalizeEpisodeAndFoldMemory,
    getRenderedPromptBlocks,
    handleChatCompletionPromptReady,
    handleManualChatFloorSettled,
    handleUserManualInterrupt,
    invalidateWorldbookCache,
    isInternalSectionRunning,
    planChapterOutline,
    planNextEpisode,
    planVolumeOutline,
    refreshWorldbookView,
    replanFromInterrupt,
    requestStopAutoRun,
    runSingleBeat,
    runSingleSection,
    startAutoRunLoop,
    unhideAllFoldedFloors,
    updateLivingDossierFromFloor,
} from './src/director-engine.js';
import { extractCleanProse, stripEjsTemplates } from './src/text-utils.js';
import { buildDiagnosticsReport, clearLogs, getLogs, logEvent } from './src/logger.js';
import {
    buildNovelAIv5Payload,
    generateNovelAIv5Image,
    illustrateFloor,
    mountFloorIllustrationsInDOM,
    planFloorStoryboard,
    renderStoryboardPanel,
    rerenderFloorWithCurrentStyle,
} from './src/storyboard-nai.js';
import {
    BUILTIN_ART_STYLES,
    getActiveArtStylePreset,
    listArtStylePresets,
    parseArtStyleText,
} from './src/presets/art-styles.js';
import { initAutoDirectorUI, renderDrawer, toggleDrawer } from './src/ui.js';
import {
    PLOT_AXES,
    PLOT_RECIPES,
    STORY_SCALES,
    composePlotFramework,
    getPlotRecipe,
    getStoryScale,
} from './src/plot-framework.js';

let _promptManagerRef = null;

async function tryImportPromptManager() {
    try {
        const oai = await import('../../../openai.js');
        if (oai?.promptManager) _promptManagerRef = oai.promptManager;
    } catch {
        // Fallback handled inside locatePromptAnchors
    }
}

async function bootstrap() {
    const ctx = getSTContext();
    const { eventSource, eventTypes } = ctx;

    await tryImportPromptManager();
    getSettings();

    registerAutoDirectorMacros((key) => {
        const blocks = getRenderedPromptBlocks();
        if (key === 'lore') return blocks.lore;
        if (key === 'memory') return blocks.memory;
        if (key === 'style') return blocks.styleCombined;
        if (key === 'director') return blocks.director;
        return '';
    });

    if (eventTypes.WORLDINFO_ENTRIES_LOADED) {
        eventSource.on(eventTypes.WORLDINFO_ENTRIES_LOADED, async (payload) => {
            try {
                await handleWorldInfoEntriesLoaded(payload);
            } catch (err) {
                logEvent('error', 'hook', `WORLDINFO_ENTRIES_LOADED 错误: ${err.message}`, err);
            }
        });
    }

    if (eventTypes.CHAT_COMPLETION_PROMPT_READY) {
        eventSource.on(eventTypes.CHAT_COMPLETION_PROMPT_READY, async (eventData) => {
            try {
                await handleChatCompletionPromptReady(eventData, _promptManagerRef);
            } catch (err) {
                logEvent('error', 'hook', `CHAT_COMPLETION_PROMPT_READY 错误: ${err.message}`, err);
            }
        });
    }

    if (eventTypes.CHAT_CHANGED) {
        eventSource.on(eventTypes.CHAT_CHANGED, async () => {
            invalidateWorldbookCache();
            getChatState();
            renderDrawer();
            const state = getChatState();
            for (const fIdx of Object.keys(state.illustrations || {})) {
                mountFloorIllustrationsInDOM(Number(fIdx)).catch(() => {});
            }
        });
    }

    if (eventTypes.MESSAGE_SWIPED) {
        eventSource.on(eventTypes.MESSAGE_SWIPED, async (floorIndex) => {
            const msg = ctx.chat?.[floorIndex];
            const swipeId = msg?.swipe_id || 0;
            if (restoreFloorSnapshot(floorIndex, swipeId)) {
                await saveChatState();
                renderDrawer();
            }
        });
    }

    if (eventTypes.MESSAGE_DELETED) {
        eventSource.on(eventTypes.MESSAGE_DELETED, async () => {
            const lastFloor = Math.max(0, (ctx.chat?.length || 1) - 1);
            const msg = ctx.chat?.[lastFloor];
            if (restoreFloorSnapshot(lastFloor, msg?.swipe_id || 0)) {
                await saveChatState();
                renderDrawer();
            }
        });
    }

    if (eventTypes.MESSAGE_RENDERED) {
        eventSource.on(eventTypes.MESSAGE_RENDERED, (floorIndex) => {
            mountFloorIllustrationsInDOM(floorIndex).catch(() => {});
        });
    }

    let _realGenActive = false;
    let _lastReceivedFloor = -1;

    if (eventTypes.GENERATION_STARTED) {
        eventSource.on(eventTypes.GENERATION_STARTED, (type, _opts, dryRun) => {
            if (dryRun || ['quiet', 'impersonate', 'background'].includes(String(type || '').toLowerCase())) {
                return;
            }
            _realGenActive = true;
            _lastReceivedFloor = -1;
        });
    }

    if (eventTypes.MESSAGE_RECEIVED) {
        eventSource.on(eventTypes.MESSAGE_RECEIVED, (floorIndex) => {
            if (_realGenActive && Number.isFinite(Number(floorIndex))) {
                _lastReceivedFloor = Number(floorIndex);
            }
        });
    }

    if (eventTypes.GENERATION_ENDED) {
        eventSource.on(eventTypes.GENERATION_ENDED, async () => {
            if (!_realGenActive) return;
            _realGenActive = false;
            if (isInternalSectionRunning()) return;
            const targetFloor = _lastReceivedFloor >= 0
                ? _lastReceivedFloor
                : Math.max(0, (ctx.chat?.length || 1) - 1);
            if (targetFloor <= 0) return;
            try {
                await handleManualChatFloorSettled(targetFloor, {
                    onStoryboardHook: (f) => illustrateFloor(f),
                });
            } catch (err) {
                logEvent('error', 'manual', `手聊自动结算失败: ${err.message}`, err);
            }
        });
    }

    if (eventTypes.GENERATION_STOPPED) {
        eventSource.on(eventTypes.GENERATION_STOPPED, () => {
            _realGenActive = false;
            _lastReceivedFloor = -1;
        });
    }

    if (eventTypes.MESSAGE_SENT) {
        eventSource.on(eventTypes.MESSAGE_SENT, async (floorIndex) => {
            const msg = ctx.chat?.[floorIndex];
            if (!msg || !msg.is_user || msg.extra?.ad_auto_user) return;
            try {
                await handleUserManualInterrupt(msg.mes);
            } catch (err) {
                logEvent('error', 'manual', `手聊插话处理失败: ${err.message}`, err);
            }
        });
    }

    initAutoDirectorUI();

    if (typeof ctx.registerSlashCommand === 'function') {
        ctx.registerSlashCommand(
            'ad',
            async (_args, value) => {
                const cmd = String(value || '').trim().toLowerCase();
                if (cmd === 'run') await startAutoRunLoop({ onStoryboardHook: (f) => illustrateFloor(f) });
                else if (cmd === 'stop') requestStopAutoRun();
                else if (cmd === 'section' || cmd === 'beat') await runSingleSection({ onStoryboardHook: (f) => illustrateFloor(f) });
                else if (cmd === 'volume') await planVolumeOutline();
                else if (cmd === 'plan') await planChapterOutline();
                else toggleDrawer();
                return '';
            },
            [],
            'AutoDirector 控制命令：/ad [open|volume|plan|section|run|stop]',
            true,
            true,
        );
    }

    window.AutoDirector = {
        version: '1.4.2',
        getSettings,
        saveSettings,
        getChatState,
        saveChatState,
        resetChatState,
        extractCleanProse,
        stripEjsTemplates,
        STORY_SCALES,
        PLOT_AXES,
        PLOT_RECIPES,
        getStoryScale,
        getPlotRecipe,
        composePlotFramework,
        BUILTIN_ART_STYLES,
        listArtStylePresets,
        getActiveArtStylePreset,
        parseArtStyleText,
        refreshWorldbookView,
        planVolumeOutline,
        planChapterOutline,
        planNextEpisode,
        replanFromInterrupt,
        handleManualChatFloorSettled,
        runSingleSection: (opts = {}) => runSingleSection({ onStoryboardHook: (f) => illustrateFloor(f), ...opts }),
        runSingleBeat: (opts = {}) => runSingleBeat({ onStoryboardHook: (f) => illustrateFloor(f), ...opts }),
        startAutoRunLoop: (opts = {}) => startAutoRunLoop({ onStoryboardHook: (f) => illustrateFloor(f), ...opts }),
        requestStopAutoRun,
        updateLivingDossierFromFloor,
        finalizeEpisodeAndFoldMemory,
        unhideAllFoldedFloors,
        buildNovelAIv5Payload,
        planFloorStoryboard,
        renderStoryboardPanel,
        rerenderFloorWithCurrentStyle,
        illustrateFloor,
        generateNovelAIv5Image,
        getRenderedPromptBlocks,
        getLogs,
        clearLogs,
        exportDiagnostics: () => buildDiagnosticsReport({
            version: '1.4.2',
            settings: getSettings(),
            state: getChatState(),
            chatLength: (getSTContext().chat || []).length,
        }),
        toggleDrawer,
    };

    logEvent('info', 'boot', 'AutoDirector v1.4.2 initialized cleanly.');
}

(function init() {
    if (typeof jQuery !== 'undefined') {
        jQuery(async () => {
            try {
                await bootstrap();
            } catch (err) {
                console.error('[AutoDirector] Bootstrap failed:', err);
            }
        });
    } else {
        window.addEventListener('DOMContentLoaded', () => {
            bootstrap().catch((err) => console.error('[AutoDirector] Bootstrap failed:', err));
        });
    }
})();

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
    invalidateWorldbookCache,
    planNextEpisode,
    refreshWorldbookView,
    replanFromInterrupt,
    requestStopAutoRun,
    runSingleBeat,
    startAutoRunLoop,
    unhideAllFoldedFloors,
    updateLivingDossierFromFloor,
} from './src/director-engine.js';
import {
    generateNovelAIv5Image,
    illustrateFloor,
    mountFloorIllustrationsInDOM,
    planFloorStoryboard,
    renderStoryboardPanel,
} from './src/storyboard-nai.js';
import { initAutoDirectorUI, renderDrawer, toggleDrawer } from './src/ui.js';
import { getPlotMode, listPlotModes } from './src/plot-modes.js';

let _promptManagerRef = null;

async function tryImportPromptManager() {
    try {
        const oai = await import('../../../openai.js');
        if (oai?.promptManager) _promptManagerRef = oai.promptManager;
    } catch {
        // Safe fallback: locatePromptAnchors falls back to content/structure anchoring
    }
}

async function bootstrap() {
    const ctx = getSTContext();
    const { eventSource, eventTypes } = ctx;

    await tryImportPromptManager();
    getSettings();

    // Register optional preset macro slots: {{ad_lore}}, {{ad_memory}}, {{ad_style}}, {{ad_director}}
    registerAutoDirectorMacros((key) => {
        const blocks = getRenderedPromptBlocks();
        if (key === 'lore') return blocks.lore;
        if (key === 'memory') return blocks.memory;
        if (key === 'style') return blocks.styleCombined;
        if (key === 'director') return blocks.director;
        return '';
    });

    // 1. Suppress native keyword-triggered World Info for managed books cleanly
    if (eventTypes.WORLDINFO_ENTRIES_LOADED) {
        eventSource.on(eventTypes.WORLDINFO_ENTRIES_LOADED, async (payload) => {
            try {
                await handleWorldInfoEntriesLoaded(payload);
            } catch (err) {
                console.error('[AutoDirector] WORLDINFO_ENTRIES_LOADED error:', err);
            }
        });
    }

    // 2. Prefix-cache-friendly Static/Dynamic prompt injection
    if (eventTypes.CHAT_COMPLETION_PROMPT_READY) {
        eventSource.on(eventTypes.CHAT_COMPLETION_PROMPT_READY, async (eventData) => {
            try {
                await handleChatCompletionPromptReady(eventData, _promptManagerRef);
            } catch (err) {
                console.error('[AutoDirector] CHAT_COMPLETION_PROMPT_READY error:', err);
            }
        });
    }

    // 3. Chat switch & Character switch synchronization
    if (eventTypes.CHAT_CHANGED) {
        eventSource.on(eventTypes.CHAT_CHANGED, async () => {
            invalidateWorldbookCache();
            getChatState();
            renderDrawer();
            // Remount saved illustrations for visible floors
            const state = getChatState();
            for (const fIdx of Object.keys(state.illustrations || {})) {
                mountFloorIllustrationsInDOM(Number(fIdx)).catch(() => {});
            }
        });
    }

    // 4. Swipe & Delete rollback synced to (floorIndex, swipeId)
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

    // 5. Re-mount persisted inline illustrations whenever a message DOM renders
    if (eventTypes.MESSAGE_RENDERED) {
        eventSource.on(eventTypes.MESSAGE_RENDERED, (floorIndex) => {
            mountFloorIllustrationsInDOM(floorIndex).catch(() => {});
        });
    }

    // 6. User manual interrupt: if user sends a real message mid-auto-run, pause & allow re-plan
    if (eventTypes.MESSAGE_SENT) {
        eventSource.on(eventTypes.MESSAGE_SENT, async (floorIndex) => {
            const msg = ctx.chat?.[floorIndex];
            if (!msg || !msg.is_user || msg.extra?.ad_auto_user) return;
            const state = getChatState();
            if (state.running) {
                requestStopAutoRun();
            }
        });
    }

    // Initialize Drawer UI once DOM is ready
    initAutoDirectorUI();

    // Register slash command /ad
    if (typeof ctx.registerSlashCommand === 'function') {
        ctx.registerSlashCommand(
            'ad',
            async (_args, value) => {
                const cmd = String(value || '').trim().toLowerCase();
                if (cmd === 'run') await startAutoRunLoop({ onStoryboardHook: (f) => illustrateFloor(f) });
                else if (cmd === 'stop') requestStopAutoRun();
                else if (cmd === 'beat') await runSingleBeat({ onStoryboardHook: (f) => illustrateFloor(f) });
                else if (cmd === 'plan') await planNextEpisode();
                else toggleDrawer();
                return '';
            },
            [],
            'AutoDirector 控制命令：/ad [open|plan|beat|run|stop]',
            true,
            true,
        );
    }

    // Expose clean programmatic API on window for console debugging & automated E2E verification
    window.AutoDirector = {
        version: '1.1.0',
        getSettings,
        saveSettings,
        getChatState,
        saveChatState,
        resetChatState,
        listPlotModes,
        getPlotMode,
        refreshWorldbookView,
        planNextEpisode,
        replanFromInterrupt,
        runSingleBeat: (opts = {}) => runSingleBeat({ onStoryboardHook: (f) => illustrateFloor(f), ...opts }),
        startAutoRunLoop: (opts = {}) => startAutoRunLoop({ onStoryboardHook: (f) => illustrateFloor(f), ...opts }),
        requestStopAutoRun,
        updateLivingDossierFromFloor,
        finalizeEpisodeAndFoldMemory,
        unhideAllFoldedFloors,
        planFloorStoryboard,
        renderStoryboardPanel,
        illustrateFloor,
        generateNovelAIv5Image,
        getRenderedPromptBlocks,
        toggleDrawer,
    };

    console.log('[AutoDirector] Extension initialized cleanly.');
}

// Wait for SillyTavern APP_READY or run immediately if already loaded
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

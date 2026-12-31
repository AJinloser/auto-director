import {
    getChatState,
    getSettings,
    getSTContext,
    resetChatState,
    saveChatState,
    saveSettings,
} from './storage.js';
import {
    getCachedWorldbookView,
    getRenderedPromptBlocks,
    onStatusChange,
    planChapterOutline,
    planVolumeOutline,
    refreshWorldbookView,
    requestStopAutoRun,
    runSingleSection,
    startAutoRunLoop,
    unhideAllFoldedFloors,
} from './director-engine.js';
import { listAllAvailableWorldNames } from './worldbook-curator.js';
import {
    getActiveStylePreset,
    listStylePresets,
    upsertCustomStylePreset,
} from './style-engine.js';
import {
    illustrateFloor,
    planFloorStoryboard,
    renderStoryboardPanel,
    rerenderFloorWithCurrentStyle,
} from './storyboard-nai.js';
import {
    DEFAULT_STORYBOARD_DIRECTOR_PROMPT,
    STORYBOARD_PROMPT_VERSION,
} from './constants.js';
import {
    buildDiagnosticsReport,
    clearLogs,
    emitStatus,
    getLogs,
} from './logger.js';
import {
    deleteOrResetArtStylePreset,
    getActiveArtStylePreset,
    getBuiltinArtStyleById,
    listArtStylePresets,
    parseArtStyleText,
    updateArtStylePresetContent,
    upsertCustomArtStylePreset,
} from './presets/art-styles.js';
import {
    AUTO_OPTION_ID,
    CUSTOM_RECIPE_ID,
    PLOT_AXES,
    PLOT_RECIPES,
    STORY_SCALES,
    composePlotFramework,
    detectMatchingRecipe,
    getPlotRecipe,
    getStoryScale,
} from './plot-framework.js';

let _drawerEl = null;
let _fabEl = null;
let _activeTab = 'director';
let _statusText = '就绪';
let _statusPhase = 'idle';

function esc(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function updateFabCapsule() {
    if (!_fabEl) return;
    let state;
    try {
        state = getChatState();
    } catch {
        return;
    }
    const ep = state?.currentEpisode;
    const isBusy = Boolean(state?.running) || ['indexing', 'planning', 'planning_volume', 'writing', 'settling', 'summarizing', 'meta_summarizing', 'illustrating', 'retrying'].includes(_statusPhase);
    const isError = _statusPhase === 'error';
    const isWarn = _statusPhase === 'warn';
    const phaseMap = {
        indexing: '索引中',
        planning: '策划中',
        planning_volume: '卷纲中',
        writing: '执笔中',
        settling: '记档中',
        summarizing: '摘要中',
        meta_summarizing: '折叠中',
        illustrating: '出图中',
        retrying: '重试中',
        warn: '有告警',
        error: '出错',
        stopped: '已暂停',
        paused_cocreate: '待确认',
    };
    const chapPart = ep ? `第${ep.number || 1}章 ${Math.min((ep.sectionIndex || 0) + (ep.completed ? 0 : 1), ep.sections?.length || 1)}/${ep.sections?.length || 1}节` : '导演';
    const stateLabel = phaseMap[_statusPhase] || (state?.running ? '连载中' : '就绪');

    _fabEl.classList.toggle('is-busy', isBusy);
    _fabEl.classList.toggle('is-error', isError);
    _fabEl.classList.toggle('is-warn', isWarn);
    _fabEl.innerHTML = `
        <span class="ad-fab-dot"></span>
        <span class="ad-fab-text">🎬 ${esc(chapPart)} · ${esc(stateLabel)}</span>
        ${state?.running ? '<button type="button" class="ad-fab-stop" title="暂停连载">⏹</button>' : ''}
    `;
    _fabEl.querySelector('.ad-fab-stop')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        requestStopAutoRun();
    });
}

function makeFabDraggable(el) {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origRight = 16;
    let origBottom = 76;

    el.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.ad-fab-stop')) return;
        dragging = true;
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        const rect = el.getBoundingClientRect();
        origRight = Math.max(8, window.innerWidth - rect.right);
        origBottom = Math.max(8, window.innerHeight - rect.bottom);
        el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (!moved) return;
        const nextRight = Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, origRight - dx));
        const nextBottom = Math.max(8, Math.min(window.innerHeight - el.offsetHeight - 8, origBottom - dy));
        el.style.right = `${nextRight}px`;
        el.style.bottom = `${nextBottom}px`;
    });
    el.addEventListener('pointerup', () => {
        if (!dragging) return;
        dragging = false;
        if (!moved) toggleDrawer();
    });
}

export function initAutoDirectorUI() {
    if (document.getElementById('ad-drawer-root')) return;

    const fab = document.createElement('div');
    fab.id = 'ad-fab-btn';
    fab.className = 'ad-fab-btn';
    fab.setAttribute('role', 'button');
    fab.title = '点击展开/收起 AutoDirector 控制台（可拖动）';
    document.body.appendChild(fab);
    _fabEl = fab;
    makeFabDraggable(fab);
    updateFabCapsule();

    _drawerEl = document.createElement('div');
    _drawerEl.id = 'ad-drawer-root';
    _drawerEl.className = 'ad-drawer ad-hidden';
    document.body.appendChild(_drawerEl);

    onStatusChange((st) => {
        _statusPhase = st.phase || 'idle';
        _statusText = st.message || st.phase || '就绪';
        const badge = _drawerEl?.querySelector('.ad-status-bar');
        if (badge) badge.textContent = _statusText;
        updateFabCapsule();
        if (['planned', 'section_done', 'illustrated', 'episode_done', 'idle', 'stopped', 'warn', 'error'].includes(st.phase) && !_drawerEl.classList.contains('ad-hidden')) {
            renderDrawer();
        }
    });

    const extContainer = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (extContainer && !document.getElementById('ad-st-settings-stub')) {
        const stub = document.createElement('div');
        stub.id = 'ad-st-settings-stub';
        stub.className = 'inline-drawer';
        stub.innerHTML = `
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>AutoDirector 全自动叙事导演</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <button type="button" class="menu_button ad-open-from-ext">打开导演控制台</button>
            </div>
        `;
        stub.querySelector('.ad-open-from-ext')?.addEventListener('click', () => {
            _drawerEl.classList.remove('ad-hidden');
            renderDrawer();
        });
        extContainer.appendChild(stub);
    }
}

export function toggleDrawer() {
    if (!_drawerEl) return;
    const willOpen = _drawerEl.classList.contains('ad-hidden');
    _drawerEl.classList.toggle('ad-hidden');
    if (willOpen) renderDrawer();
}

export async function renderDrawer() {
    if (!_drawerEl) return;
    const settings = getSettings();
    const state = getChatState();

    const tabs = [
        ['director', '🎬 导演总控'],
        ['memory', '📚 活档案与记忆'],
        ['lore', '🗺️ 世界书索引'],
        ['style', '✒️ 模块化文风'],
        ['storyboard', '🎨 绘画导演/NAI5'],
        ['models', '⚙️ 模型与兼容'],
    ];

    _drawerEl.innerHTML = `
        <div class="ad-header">
            <div class="ad-title">
                <strong>AutoDirector</strong>
                <label class="ad-switch-inline">
                    <input type="checkbox" id="ad-global-enable" ${settings.enabled ? 'checked' : ''} />
                    <span>启用插件</span>
                </label>
            </div>
            <button type="button" class="ad-close-btn" id="ad-close-drawer">✕</button>
        </div>
        <div class="ad-status-bar">${esc(_statusText)}</div>
        <div class="ad-tabs">
            ${tabs.map(([id, label]) => `<button type="button" class="ad-tab ${_activeTab === id ? 'active' : ''}" data-tab="${id}">${label}</button>`).join('')}
        </div>
        <div class="ad-body" id="ad-tab-body"></div>
    `;

    _drawerEl.querySelector('#ad-close-drawer')?.addEventListener('click', () => _drawerEl.classList.add('ad-hidden'));
    _drawerEl.querySelector('#ad-global-enable')?.addEventListener('change', (e) => {
        settings.enabled = e.target.checked;
        saveSettings();
    });
    _drawerEl.querySelectorAll('.ad-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            _activeTab = btn.dataset.tab;
            renderDrawer();
        });
    });

    const body = _drawerEl.querySelector('#ad-tab-body');
    if (_activeTab === 'director') renderDirectorTab(body, settings, state);
    else if (_activeTab === 'memory') renderMemoryTab(body, settings, state);
    else if (_activeTab === 'lore') await renderLoreTab(body, settings, state);
    else if (_activeTab === 'style') renderStyleTab(body, settings);
    else if (_activeTab === 'storyboard') renderStoryboardTab(body, settings, state);
    else if (_activeTab === 'models') renderModelsTab(body, settings, state);
    updateFabCapsule();
}

function renderDirectorTab(el, settings, state) {
    const vol = state.volumeOutline;
    const ep = state.currentEpisode;
    const fw = composePlotFramework(settings);
    const activeRecipeId = detectMatchingRecipe(settings.storyScale, settings.plotAxes);
    const activeScale = getStoryScale(settings.storyScale);

    const sectionsHtml = ep?.sections?.length
        ? ep.sections.map((s, i) => {
            const cls = i < ep.sectionIndex ? 'done' : i === ep.sectionIndex ? 'current' : 'pending';
            const badgeText = cls === 'done' ? '已写' : cls === 'current' ? '当前节' : '待写';
            return `
                <div class="ad-beat-card ${cls}">
                    <div class="ad-beat-head">
                        <span>第 ${s.section_number || i + 1} 节 · ${esc(s.section_title)}</span>
                        <span class="ad-badge">${badgeText}</span>
                    </div>
                    <div class="ad-beat-meta">视角：${esc(s.pov)} ｜ 舞台：${esc(s.location_and_cast)}</div>
                    ${(s.style_modules || []).length ? `<div class="ad-beat-meta">文风模块：${esc(s.style_modules.join(', '))}</div>` : ''}
                    <div class="ad-beat-desc">${esc(s.plot_content)}</div>
                    ${s.continuity_notes ? `<div class="ad-beat-stop"><b>连续性要点：</b>${esc(s.continuity_notes)}</div>` : ''}
                </div>
            `;
        }).join('')
        : '<div class="ad-empty">尚未生成本章细纲。点击「📋 策划本章细纲」或「▶ 一键全自动连载」开始。</div>';

    const volumeHtml = vol
        ? `
        <details class="ad-section ad-details" open>
            <summary class="ad-details-sum">
                <b>《${esc(vol.volume_title)}》</b>
                <span class="ad-badge">${vol.scale_mode === 'short_medium' ? '中短篇闭环' : `长篇 · 第 ${vol.volume_number || 1} 卷`}</span>
            </summary>
            <p class="ad-small"><b>核心主轴：</b>${esc(vol.core_premise)}</p>
            ${vol.lore_anchor_plan?.focus_lore_ids?.length ? `<p class="ad-small"><b>卷级核心世界书：</b>${esc(vol.lore_anchor_plan.focus_lore_ids.join('、'))}</p>` : ''}
            ${vol.lore_anchor_plan?.world_extension_direction ? `<p class="ad-small"><b>玩法与生态延展：</b>${esc(vol.lore_anchor_plan.world_extension_direction)}</p>` : ''}
            ${vol.cast_arcs?.length ? `
            <div class="ad-subblock">
                <div class="ad-label">人物弧光（${vol.cast_arcs.length}）</div>
                ${vol.cast_arcs.map((c) => `<div class="ad-small">• <b>${esc(c.name)}</b>（${esc(c.role_in_arc)}）：${esc(c.start_to_end_arc)}</div>`).join('')}
            </div>` : ''}
            ${vol.chapter_roadmap?.length ? `
            <div class="ad-subblock">
                <div class="ad-label">分章路线图（${vol.chapter_roadmap.length} 章）</div>
                ${vol.chapter_roadmap.map((r) => `<div class="ad-small">• <b>第 ${r.chapter_number} 章 [${esc(r.stage)}]</b>${r.progression_tier ? ` <span class="ad-badge">${esc(r.progression_tier)}</span>` : ''}：${esc(r.mission)}${r.carryover_leverage ? ` <i>→ 杠杆：${esc(r.carryover_leverage)}</i>` : ''}</div>`).join('')}
            </div>` : ''}
            ${vol.ending_and_hooks ? `<p class="ad-small"><b>收束与引线：</b>${esc(vol.ending_and_hooks)}</p>` : ''}
        </details>`
        : '';

    el.innerHTML = `
        <div class="ad-section">
            <div class="ad-row ad-row-between">
                <label class="ad-label">篇幅体量</label>
                <div class="ad-scale-pills">
                    ${STORY_SCALES.map((sc) => `
                        <button type="button" class="ad-scale-pill ${settings.storyScale === sc.id ? 'active' : ''}" data-scale="${esc(sc.id)}" title="${esc(sc.summary)}">${esc(sc.name)}</button>
                    `).join('')}
                </div>
            </div>
            <p class="ad-small">${esc(activeScale.summary)}</p>

            <label class="ad-label">一键快捷配方（选后可在下方自由微调任意维度）</label>
            <select id="ad-plot-recipe" class="ad-select">
                ${PLOT_RECIPES.map((r) => `<option value="${esc(r.id)}" ${activeRecipeId === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
                <option value="${CUSTOM_RECIPE_ID}" ${activeRecipeId === CUSTOM_RECIPE_ID ? 'selected' : ''}>自由组合（自定义 6 维配置）</option>
            </select>

            <div class="ad-axis-grid">
                ${PLOT_AXES.map((axis) => {
                    const curVal = settings.plotAxes?.[axis.key] || AUTO_OPTION_ID;
                    const curOpt = axis.options.find((o) => o.id === curVal) || axis.options[0];
                    return `
                        <div class="ad-axis-item">
                            <label class="ad-label">${esc(axis.label)}</label>
                            <select class="ad-select ad-axis-select" data-axis="${esc(axis.key)}" title="${esc(curOpt.brief)}">
                                ${axis.options.map((o) => `<option value="${esc(o.id)}" ${curVal === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
                            </select>
                            <div class="ad-axis-brief">${esc(curOpt.brief)}</div>
                        </div>
                    `;
                }).join('')}
            </div>

            <label class="ad-label">补充剧情偏好 / 方向许愿（可选，留空由导演按上述 6 维自由原创）</label>
            <textarea id="ad-wish" class="ad-textarea" rows="2" placeholder="可选：输入想切入的舞台、人物或特殊偏好，留空则完全自动原创...">${esc(state.initialWish)}</textarea>

            <div class="ad-row">
                <label>推进模式
                    <select id="ad-run-mode" class="ad-select">
                        <option value="pure_novel" ${settings.autoRunMode === 'pure_novel' ? 'selected' : ''}>纯小说连载（无User气泡）</option>
                        <option value="auto_user" ${settings.autoRunMode === 'auto_user' ? 'selected' : ''}>自动代演主角</option>
                        <option value="co_create" ${settings.autoRunMode === 'co_create' ? 'selected' : ''}>半自动共创（每章停顿）</option>
                    </select>
                </label>
                <label>${settings.storyScale === 'short_medium' ? '全篇章数' : '每卷章数'}
                    <input id="ad-vol-chaps" type="number" min="${activeScale.minChapters}" max="${activeScale.maxChapters}" value="${fw.targetChapters}" class="ad-num" />
                </label>
                <label>每章分节 <input id="ad-sec-num" type="number" min="2" max="8" value="${settings.targetSectionsPerChapter}" class="ad-num" /></label>
                <label>连载章数 <input id="ad-ep-num" type="number" min="1" max="20" value="${settings.targetEpisodes}" class="ad-num" /></label>
            </div>
            <div class="ad-row">
                <label class="ad-switch-inline"><input type="checkbox" id="ad-manual-settle" ${settings.manualChatAutoSettle !== false ? 'checked' : ''} /> 手聊回复自动更新活档案</label>
                <label>中途插话策略
                    <select id="ad-interrupt-strategy" class="ad-select">
                        <option value="replan" ${settings.interruptStrategy !== 'steer_back' ? 'selected' : ''}>顺势改道（重算后续细纲）</option>
                        <option value="steer_back" ${settings.interruptStrategy === 'steer_back' ? 'selected' : ''}>自然拉回（保留原纲顺势引导）</option>
                    </select>
                </label>
            </div>

            <div class="ad-btn-group">
                <button type="button" class="ad-btn primary" id="ad-btn-autorun">${state.running ? '连载中...' : '▶ 一键全自动连载'}</button>
                <button type="button" class="ad-btn" id="ad-btn-onesec">⏭ 写下一节</button>
                <button type="button" class="ad-btn" id="ad-btn-plan-vol">🗺️ 策划卷大纲</button>
                <button type="button" class="ad-btn" id="ad-btn-plan-chap">📋 策划本章细纲</button>
                <button type="button" class="ad-btn danger" id="ad-btn-stop">⏹ 暂停</button>
                <button type="button" class="ad-btn" id="ad-btn-reset">🗑️ 重置本聊</button>
            </div>
        </div>

        ${volumeHtml}

        <div class="ad-section">
            <h4>当前章细纲：${esc(ep?.chapter_title || '未启动')} ${ep?.framework_label ? `<span class="ad-badge">${esc(ep.framework_label)}</span>` : ''}</h4>
            ${ep ? `
                <p class="ad-small"><b>选调世界书（${(ep.selected_lore_ids || []).length}）：</b>${esc((ep.selected_lore_ids || []).join('、') || '无')}</p>
                <p class="ad-small"><b>本章脉络：</b>${esc(ep.chapter_summary || '')}</p>
                ${ep.lore_fusion_and_innovation ? `<p class="ad-small"><b>跨维融合与玩法创新：</b>${esc(ep.lore_fusion_and_innovation)}</p>` : ''}
                ${ep.tension_and_contrast_design ? `<p class="ad-small"><b>戏剧张力与信息差：</b>${esc(ep.tension_and_contrast_design)}</p>` : ''}
                ${ep.dossier_impact_goal ? `<p class="ad-small"><b>活档案不可逆变化：</b>${esc(ep.dossier_impact_goal)}</p>` : ''}
                ${ep.next_chapter_hook ? `<p class="ad-small"><b>章末接力引线：</b>${esc(ep.next_chapter_hook)}</p>` : ''}
            ` : ''}
            <div class="ad-beats-list">${sectionsHtml}</div>
        </div>
    `;

    el.querySelectorAll('.ad-scale-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
            const sc = getStoryScale(btn.dataset.scale);
            settings.storyScale = sc.id;
            settings.targetVolumeChapters = sc.defaultChapters;
            settings.plotRecipe = detectMatchingRecipe(settings.storyScale, settings.plotAxes);
            saveSettings();
            renderDrawer();
        });
    });

    el.querySelector('#ad-plot-recipe')?.addEventListener('change', (e) => {
        const rec = getPlotRecipe(e.target.value);
        if (rec) {
            settings.plotRecipe = rec.id;
            settings.storyScale = rec.scale;
            settings.targetVolumeChapters = getStoryScale(rec.scale).defaultChapters;
            settings.plotAxes = { ...rec.axes };
        } else {
            settings.plotRecipe = CUSTOM_RECIPE_ID;
        }
        saveSettings();
        renderDrawer();
    });

    el.querySelectorAll('.ad-axis-select').forEach((sel) => {
        sel.addEventListener('change', () => {
            if (!settings.plotAxes) settings.plotAxes = {};
            settings.plotAxes[sel.dataset.axis] = sel.value;
            settings.plotRecipe = detectMatchingRecipe(settings.storyScale, settings.plotAxes);
            saveSettings();
            renderDrawer();
        });
    });

    el.querySelector('#ad-wish')?.addEventListener('change', (e) => {
        state.initialWish = e.target.value;
        saveChatState();
    });
    el.querySelector('#ad-run-mode')?.addEventListener('change', (e) => {
        settings.autoRunMode = e.target.value;
        saveSettings();
    });
    el.querySelector('#ad-vol-chaps')?.addEventListener('change', (e) => {
        const sc = getStoryScale(settings.storyScale);
        settings.targetVolumeChapters = Math.max(sc.minChapters, Math.min(sc.maxChapters, Number(e.target.value) || sc.defaultChapters));
        saveSettings();
    });
    el.querySelector('#ad-sec-num')?.addEventListener('change', (e) => {
        settings.targetSectionsPerChapter = Math.max(2, Math.min(8, Number(e.target.value) || 4));
        saveSettings();
    });
    el.querySelector('#ad-ep-num')?.addEventListener('change', (e) => {
        settings.targetEpisodes = Math.max(1, Math.min(20, Number(e.target.value) || 1));
        saveSettings();
    });
    el.querySelector('#ad-manual-settle')?.addEventListener('change', (e) => {
        settings.manualChatAutoSettle = e.target.checked;
        saveSettings();
    });
    el.querySelector('#ad-interrupt-strategy')?.addEventListener('change', (e) => {
        settings.interruptStrategy = e.target.value;
        saveSettings();
    });

    el.querySelector('#ad-btn-plan-vol')?.addEventListener('click', async () => {
        try {
            await planVolumeOutline();
            renderDrawer();
        } catch (err) {
            alert(`卷大纲策划失败：${err.message}`);
        }
    });
    el.querySelector('#ad-btn-plan-chap')?.addEventListener('click', async () => {
        try {
            await planChapterOutline();
            renderDrawer();
        } catch (err) {
            alert(`章细纲策划失败：${err.message}`);
        }
    });
    el.querySelector('#ad-btn-onesec')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        try {
            await runSingleSection({ onStoryboardHook: (f) => illustrateFloor(f) });
            renderDrawer();
        } catch (err) {
            alert(`执笔失败：${err.message}`);
            renderDrawer();
        } finally {
            btn.disabled = false;
        }
    });
    el.querySelector('#ad-btn-autorun')?.addEventListener('click', async () => {
        try {
            await startAutoRunLoop({ onStoryboardHook: (f) => illustrateFloor(f) });
            renderDrawer();
        } catch (err) {
            alert(`自动连载中断：${err.message}`);
            renderDrawer();
        }
    });
    el.querySelector('#ad-btn-stop')?.addEventListener('click', () => requestStopAutoRun());
    el.querySelector('#ad-btn-reset')?.addEventListener('click', async () => {
        if (!confirm('确认清空当前聊天的卷大纲、章细纲、活档案与摘要？（不会删除聊天楼层）')) return;
        resetChatState();
        await saveChatState(true);
        renderDrawer();
    });
}

function renderMemoryTab(el, settings, state) {
    el.innerHTML = `
        <div class="ad-section">
            <div class="ad-row">
                <label>近窗保留楼数 K <input id="ad-win-k" type="number" min="2" max="20" value="${settings.workingWindowFloors}" class="ad-num" /></label>
                <label class="ad-switch-inline"><input type="checkbox" id="ad-autohide" ${settings.autoHideOldFloors ? 'checked' : ''} /> 完章自动隐藏旧楼</label>
                <button type="button" class="ad-btn" id="ad-btn-unhide">👁️ 一键展开全部已藏楼层</button>
            </div>
        </div>
        <div class="ad-section">
            <label class="ad-label">纯文本活世界档案（可直接手工微调）</label>
            <textarea id="ad-dossier-edit" class="ad-textarea" rows="10">${esc(state.livingDossier)}</textarea>
            <button type="button" class="ad-btn" id="ad-save-dossier">保存活档案修改</button>
        </div>
        <div class="ad-section">
            <h4>卷级元总结 (${state.volumeMetaSummaries.length})</h4>
            ${state.volumeMetaSummaries.map((m) => `<div class="ad-card"><b>${esc(m.range)}</b><p>${esc(m.summary)}</p></div>`).join('') || '<div class="ad-empty">暂无卷级元总结</div>'}
            <h4>章节叶摘要 (${state.episodeSummaries.length})</h4>
            ${state.episodeSummaries.map((e) => `<div class="ad-card"><b>第 ${e.episodeNumber} 章 · ${esc(e.title)}</b> (楼 ${e.startFloor}-${e.endFloor})<p>${esc(e.summary)}</p></div>`).join('') || '<div class="ad-empty">暂无章节叶摘要</div>'}
        </div>
    `;

    el.querySelector('#ad-win-k')?.addEventListener('change', (e) => {
        settings.workingWindowFloors = Math.max(2, Number(e.target.value) || 5);
        saveSettings();
    });
    el.querySelector('#ad-autohide')?.addEventListener('change', (e) => {
        settings.autoHideOldFloors = e.target.checked;
        saveSettings();
    });
    el.querySelector('#ad-btn-unhide')?.addEventListener('click', async () => {
        const n = await unhideAllFoldedFloors();
        alert(`已展开 ${n} 个之前自动折叠的楼层。`);
    });
    el.querySelector('#ad-save-dossier')?.addEventListener('click', async () => {
        state.livingDossier = el.querySelector('#ad-dossier-edit').value;
        await saveChatState(true);
        alert('活世界档案已保存。');
    });
}

async function renderLoreTab(el, settings) {
    const view = getCachedWorldbookView();
    const allWorlds = await listAllAvailableWorldNames();
    const extraSet = new Set(settings.extraManagedWorlds || []);

    el.innerHTML = `
        <div class="ad-section">
            <label class="ad-switch-inline"><input type="checkbox" id="ad-takeover-wb" ${settings.takeoverWorldbook ? 'checked' : ''} /> 接管世界书（屏蔽原生静态绿灯触发，由导演按需调度）</label>
            <div class="ad-btn-group">
                <button type="button" class="ad-btn primary" id="ad-btn-index-inc">🔄 增量构建 L1 索引</button>
                <button type="button" class="ad-btn" id="ad-btn-index-full">♻️ 全量重建索引</button>
            </div>
            <label class="ad-label">额外挂载外部世界书库（跨书融合探索）：</label>
            <div class="ad-world-chips">
                ${allWorlds.map((w) => `<label class="ad-chip"><input type="checkbox" class="ad-extra-wb" value="${esc(w)}" ${extraSet.has(w) ? 'checked' : ''} /> ${esc(w)}</label>`).join('') || '<span class="ad-small">暂无外部世界书</span>'}
            </div>
        </div>
        <div class="ad-section">
            <h4>索引状态：${view ? `共 ${view.entries.length} 条（常驻基座 ${view.foundationEntries.length} 条｜可策展 ${view.curatedEntries.length} 条｜隔离文风 ${view.isolatedStyleEntries.length} 条）` : '尚未加载'}</h4>
            <div class="ad-lore-list">
                ${(view?.entries || []).slice(0, 120).map((e) => {
                    const rec = view.indexMap.get(e.key);
                    const ov = settings.foundationOverrides?.[e.key] || 'auto';
                    return `<div class="ad-lore-row">
                        <span class="ad-badge">${esc(rec?.category || '未索引')}</span>
                        <span class="ad-lore-title" title="${esc(e.key)}">${esc(rec?.title || e.comment)}</span>
                        <select class="ad-lore-pin" data-key="${esc(e.key)}">
                            <option value="auto" ${ov === 'auto' ? 'selected' : ''}>自动</option>
                            <option value="pin" ${ov === 'pin' ? 'selected' : ''}>钉选常驻</option>
                            <option value="exclude" ${ov === 'exclude' ? 'selected' : ''}>排除</option>
                        </select>
                    </div>`;
                }).join('')}
            </div>
        </div>
    `;

    el.querySelector('#ad-takeover-wb')?.addEventListener('change', (e) => {
        settings.takeoverWorldbook = e.target.checked;
        saveSettings();
    });
    el.querySelectorAll('.ad-extra-wb').forEach((cb) => {
        cb.addEventListener('change', () => {
            settings.extraManagedWorlds = Array.from(el.querySelectorAll('.ad-extra-wb:checked')).map((x) => x.value);
            saveSettings();
        });
    });
    el.querySelectorAll('.ad-lore-pin').forEach((sel) => {
        sel.addEventListener('change', () => {
            settings.foundationOverrides[sel.dataset.key] = sel.value;
            saveSettings();
        });
    });
    el.querySelector('#ad-btn-index-inc')?.addEventListener('click', async () => {
        try {
            await refreshWorldbookView(false);
            renderDrawer();
        } catch (err) {
            alert(`索引失败：${err.message}`);
        }
    });
    el.querySelector('#ad-btn-index-full')?.addEventListener('click', async () => {
        try {
            await refreshWorldbookView(true);
            renderDrawer();
        } catch (err) {
            alert(`重建索引失败：${err.message}`);
        }
    });
}

function renderStyleTab(el, settings) {
    const presets = listStylePresets();
    const active = getActiveStylePreset();

    el.innerHTML = `
        <div class="ad-section">
            <label class="ad-label">文风引擎模式</label>
            <select id="ad-style-mode" class="ad-select">
                <option value="modular" ${settings.styleMode === 'modular' ? 'selected' : ''}>模块化导演联动（底盘常驻 + 导演按节点选）</option>
                <option value="simple" ${settings.styleMode === 'simple' ? 'selected' : ''}>整块直通模式（单块常驻文风）</option>
                <option value="off" ${settings.styleMode === 'off' ? 'selected' : ''}>关闭（完全沿用外部酒馆预设文风）</option>
            </select>
        </div>
        ${settings.styleMode === 'simple' ? `
        <div class="ad-section">
            <label class="ad-label">整块文风提示词</label>
            <textarea id="ad-simple-style" class="ad-textarea" rows="8">${esc(settings.simpleStylePrompt)}</textarea>
        </div>` : ''}
        ${settings.styleMode === 'modular' ? `
        <div class="ad-section">
            <label class="ad-label">激活的模块化文风预设</label>
            <select id="ad-style-preset" class="ad-select">
                ${presets.map((p) => `<option value="${esc(p.id)}" ${p.id === active?.id ? 'selected' : ''}>${esc(p.name)} (${(p.modules || []).length}模块)</option>`).join('')}
            </select>
            <p class="ad-small">${esc(active?.description || '')} ｜ 底盘 ${active?.baseVoice?.length || 0} 字</p>
            <div class="ad-btn-group">
                <button type="button" class="ad-btn" id="ad-export-style">导出当前预设 JSON</button>
                <button type="button" class="ad-btn" id="ad-import-style">导入预设 JSON</button>
            </div>
            <div class="ad-lore-list">
                ${(active?.modules || []).map((m) => `
                    <div class="ad-card">
                        <b>${esc(m.name)}</b> <span class="ad-badge">${esc(m.category)}</span> ${m.alwaysAttach ? '<span class="ad-badge">常驻核心</span>' : ''} <span class="ad-small">(${m.content.length}字)</span>
                        <div class="ad-small">${esc(m.summary)}</div>
                    </div>
                `).join('')}
            </div>
        </div>` : ''}
    `;

    el.querySelector('#ad-style-mode')?.addEventListener('change', (e) => {
        settings.styleMode = e.target.value;
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-simple-style')?.addEventListener('change', (e) => {
        settings.simpleStylePrompt = e.target.value;
        saveSettings();
    });
    el.querySelector('#ad-style-preset')?.addEventListener('change', (e) => {
        settings.activeStylePresetId = e.target.value;
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-export-style')?.addEventListener('click', () => {
        if (!active) return;
        const blob = new Blob([JSON.stringify(active, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${active.id}.json`;
        a.click();
    });
    el.querySelector('#ad-import-style')?.addEventListener('click', () => {
        const raw = prompt('粘贴模块化文风预设 JSON：');
        if (!raw) return;
        try {
            const obj = JSON.parse(raw);
            upsertCustomStylePreset(obj);
            saveSettings();
            renderDrawer();
        } catch (err) {
            alert(`JSON 解析失败：${err.message}`);
        }
    });
}

function renderStoryboardTab(el, settings, state) {
    const sb = settings.storyboard;
    const nai = sb.nai;
    const ctx = getSTContext();
    const lastFloor = Math.max(0, (ctx.chat?.length || 1) - 1);
    const artStyles = listArtStylePresets(sb);
    const activeStyle = getActiveArtStylePreset(sb);
    const isBuiltIn = Boolean(getBuiltinArtStyleById(activeStyle?.id));
    const dnaEntries = Object.entries(state.characterVisualDna || {});
    const floorRecord = state.illustrations?.[lastFloor];

    const panelsPreviewHtml = floorRecord?.panels?.length
        ? floorRecord.panels.map((p, idx) => `
            <div class="ad-card">
                <div class="ad-beat-head">
                    <span>#${idx + 1} · ${esc(p.caption)}</span>
                    <span class="ad-badge">${esc(p.size)}${p.stylePresetName ? ` · ${esc(p.stylePresetName)}` : ''} · ${esc(p.status)}</span>
                </div>
                <div class="ad-small"><b>穿插锚点：</b>${esc(p.insert_after || '（文末）')}</div>
                <div class="ad-prompt-code"><b>动态正面 Base：</b>${esc(p.base_tag)}${p.base_nl ? `\n${esc(p.base_nl)}` : ''}</div>
                ${p.negative ? `<div class="ad-prompt-code"><b>动态负面 Base：</b>${esc(p.negative)}</div>` : ''}
                ${(p.characters || []).map((c, ci) => `
                    <div class="ad-prompt-code"><b>角色 ${ci + 1} · ${esc(c.name)}</b> (${c.x}, ${c.y})\n<b>Tag：</b>${esc(c.tag)}${c.nl ? `\n<b>NL：</b>${esc(c.nl)}` : ''}${c.uc ? `\n<b>UC：</b>${esc(c.uc)}` : ''}</div>
                `).join('')}
                <div class="ad-btn-group">
                    <button type="button" class="ad-btn ad-sb-render-one" data-panel-id="${esc(p.id)}">🖌️ 用当前画风绘制此张</button>
                </div>
            </div>
        `).join('')
        : '<div class="ad-empty">当前楼层尚未生成分镜规划。点击「📝 仅测试分镜规划」或「🎨 为最新楼分镜并出图」。</div>';

    el.innerHTML = `
        <div class="ad-section">
            <div class="ad-row">
                <label class="ad-switch-inline"><input type="checkbox" id="ad-sb-enable" ${sb.enabled ? 'checked' : ''} /> 启用绘画导演</label>
                <label class="ad-switch-inline"><input type="checkbox" id="ad-sb-auto" ${sb.autoTriggerAfterBeat ? 'checked' : ''} /> 每节正文后自动分镜出图</label>
            </div>
            <div class="ad-row">
                <label>单楼最少 <input id="ad-sb-min" type="number" min="0" max="6" value="${sb.minPanelsPerFloor}" class="ad-num" /> 张</label>
                <label>最多 <input id="ad-sb-max" type="number" min="1" max="8" value="${sb.maxPanelsPerFloor}" class="ad-num" /> 张</label>
            </div>
            <div class="ad-btn-group">
                <button type="button" class="ad-btn primary" id="ad-sb-run-last">🎨 为最新楼(#${lastFloor})分镜并出图</button>
                <button type="button" class="ad-btn" id="ad-sb-plan-only">📝 仅测试分镜规划</button>
                <button type="button" class="ad-btn" id="ad-sb-rerender-style" ${floorRecord?.panels?.length ? '' : 'disabled'}>🖌️ 用当前画风重绘本楼</button>
            </div>
        </div>

        <div class="ad-section">
            <h4>画风预设（固定正面画师串 + 固定负面提示词 · 与动态分镜正交热切换）</h4>
            <select id="ad-art-style" class="ad-select">
                ${artStyles.map((st) => `<option value="${esc(st.id)}" ${st.id === activeStyle?.id ? 'selected' : ''}>${esc(st.name)}${st.builtIn ? (st.isOverridden ? ' [内置·已修改]' : ' [内置]') : ' [自定义]'}</option>`).join('')}
            </select>
            ${activeStyle?.description ? `<p class="ad-small">${esc(activeStyle.description)}</p>` : ''}
            <div class="ad-btn-group">
                <button type="button" class="ad-btn" id="ad-art-new">+ 新建画风</button>
                <button type="button" class="ad-btn" id="ad-art-import">📥 导入柏宝绘 TXT / JSON</button>
                <button type="button" class="ad-btn" id="ad-art-export">📤 导出 JSON</button>
                ${isBuiltIn
                    ? (activeStyle?.isOverridden ? '<button type="button" class="ad-btn" id="ad-art-reset">↺ 恢复内置默认</button>' : '')
                    : '<button type="button" class="ad-btn danger" id="ad-art-del">🗑️ 删除预设</button>'}
            </div>
            <label class="ad-label">固定正面画师串（Fixed Positive · 自动拼在动态分镜前）</label>
            <textarea id="ad-art-fixed-pos" class="ad-textarea" rows="4">${esc(activeStyle?.fixedPositive || '')}</textarea>
            <label class="ad-label">固定负面提示词（Fixed Negative · 自动拼在动态负面词前）</label>
            <textarea id="ad-art-fixed-neg" class="ad-textarea" rows="4">${esc(activeStyle?.fixedNegative || '')}</textarea>
        </div>

        <div class="ad-section">
            <h4>NovelAI v5 参数配置</h4>
            <label class="ad-label">接口端点（官方或反代中转）</label>
            <input id="ad-nai-url" class="ad-input" value="${esc(nai.endpointUrl)}" />
            <label class="ad-label">NovelAI API Key</label>
            <input id="ad-nai-key" type="password" class="ad-input" value="${esc(nai.apiKey)}" />
            <div class="ad-row">
                <label>模型
                    <select id="ad-nai-model" class="ad-select">
                        <option value="nai-diffusion-5-full" ${nai.model === 'nai-diffusion-5-full' ? 'selected' : ''}>nai-diffusion-5-full</option>
                        <option value="nai-diffusion-5-curated" ${nai.model === 'nai-diffusion-5-curated' ? 'selected' : ''}>nai-diffusion-5-curated</option>
                        <option value="nai-diffusion-5-full-medium" ${nai.model === 'nai-diffusion-5-full-medium' ? 'selected' : ''}>nai-diffusion-5-full-medium</option>
                    </select>
                </label>
                <label>竖图 <input id="ad-nai-port" class="ad-input-sm" value="${esc(nai.portraitSize)}" /></label>
                <label>横图 <input id="ad-nai-land" class="ad-input-sm" value="${esc(nai.landscapeSize)}" /></label>
                <label>方图 <input id="ad-nai-sq" class="ad-input-sm" value="${esc(nai.squareSize || '1024x1024')}" /></label>
            </div>
            <div class="ad-row">
                <label>Steps <input id="ad-nai-steps" type="number" min="10" max="50" value="${nai.steps ?? 28}" class="ad-num" /></label>
                <label>Scale <input id="ad-nai-scale" type="number" step="0.5" min="1" max="12" value="${nai.scale ?? 5.0}" class="ad-num" /></label>
                <label>CFG Rescale <input id="ad-nai-cfg" type="number" step="0.02" min="0" max="1" value="${nai.cfgRescale ?? 0.0}" class="ad-num" /></label>
                <label class="ad-switch-inline"><input type="checkbox" id="ad-nai-qt" ${nai.qualityToggle ? 'checked' : ''} /> 附加官方 QualityToggle</label>
            </div>
        </div>

        <div class="ad-section">
            <h4>角色视觉 DNA 与绘画导演提示词</h4>
            <label class="ad-label">全局角色固定外貌词库（可选，每行“角色名: english tags”，最高优先级）</label>
            <textarea id="ad-sb-chars" class="ad-textarea" rows="3" placeholder="例：沈清微: girl, long black hair, hairpin, sharp eyes, pale skin, huge breasts">${esc(sb.characterAppearanceBank)}</textarea>
            <details class="ad-details">
                <summary class="ad-details-sum">
                    <span>本聊自动锁定角色视觉 DNA（${dnaEntries.length} 位）</span>
                </summary>
                <div class="ad-subblock">
                    ${dnaEntries.length
                        ? dnaEntries.map(([name, v]) => `<div class="ad-small">• <b>${esc(name)}</b> (${esc(v.sex)}): ${esc(v.dna_tags)}${v.body_uc ? ` <i>| uc: ${esc(v.body_uc)}</i>` : ''}</div>`).join('')
                        : '<div class="ad-empty">尚无自动登记角色 DNA（分镜导演首次出图后自动锁定）。</div>'}
                    ${dnaEntries.length ? '<button type="button" class="ad-btn" id="ad-sb-clear-dna">清空本聊自动 DNA</button>' : ''}
                </div>
            </details>
            <div class="ad-row ad-row-between">
                <label class="ad-label">绘画导演系统提示词（支持自定义）</label>
                <button type="button" class="ad-btn" id="ad-sb-reset-prompt">↺ 恢复默认提示词</button>
            </div>
            <textarea id="ad-sb-prompt" class="ad-textarea" rows="8">${esc(sb.directorPrompt)}</textarea>
        </div>

        <details class="ad-section ad-details" ${floorRecord?.panels?.length ? 'open' : ''}>
            <summary class="ad-details-sum">
                <b>最新楼层 (#${lastFloor}) 分镜与动态提示词预览</b>
                <span class="ad-badge">${floorRecord?.panels?.length || 0} 张</span>
            </summary>
            ${panelsPreviewHtml}
        </details>
    `;

    el.querySelector('#ad-sb-enable')?.addEventListener('change', (e) => { sb.enabled = e.target.checked; saveSettings(); });
    el.querySelector('#ad-sb-auto')?.addEventListener('change', (e) => { sb.autoTriggerAfterBeat = e.target.checked; saveSettings(); });
    el.querySelector('#ad-sb-min')?.addEventListener('change', (e) => { sb.minPanelsPerFloor = Math.max(0, Number(e.target.value) || 0); saveSettings(); });
    el.querySelector('#ad-sb-max')?.addEventListener('change', (e) => { sb.maxPanelsPerFloor = Math.max(1, Number(e.target.value) || 4); saveSettings(); });

    el.querySelector('#ad-art-style')?.addEventListener('change', (e) => {
        sb.activeArtStyleId = e.target.value;
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-art-fixed-pos')?.addEventListener('change', (e) => {
        updateArtStylePresetContent(sb, activeStyle.id, {
            fixedPositive: e.target.value,
            fixedNegative: el.querySelector('#ad-art-fixed-neg')?.value ?? activeStyle.fixedNegative,
        });
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-art-fixed-neg')?.addEventListener('change', (e) => {
        updateArtStylePresetContent(sb, activeStyle.id, {
            fixedPositive: el.querySelector('#ad-art-fixed-pos')?.value ?? activeStyle.fixedPositive,
            fixedNegative: e.target.value,
        });
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-art-new')?.addEventListener('click', () => {
        const name = prompt('请输入新画风预设名称（如：赛璐璐日漫风）：');
        if (!name || !name.trim()) return;
        upsertCustomArtStylePreset(sb, {
            name: name.trim(),
            description: '用户新建自定义画风预设',
            fixedPositive: activeStyle?.fixedPositive || '',
            fixedNegative: activeStyle?.fixedNegative || '',
        });
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-art-import')?.addEventListener('click', () => {
        const raw = prompt('粘贴柏宝绘 .txt 画师串（「正面画师串 ... 负面：...」）或 JSON 预设：');
        if (!raw || !raw.trim()) return;
        try {
            let fallbackName = '导入画风';
            if (!raw.trim().startsWith('{')) {
                const inputName = prompt('为导入的柏宝绘画师串命名：', '自定义画风');
                if (inputName && inputName.trim()) fallbackName = inputName.trim();
            }
            const parsed = parseArtStyleText(raw, fallbackName);
            upsertCustomArtStylePreset(sb, parsed);
            saveSettings();
            renderDrawer();
        } catch (err) {
            alert(`导入画风预设失败：${err.message}`);
        }
    });
    el.querySelector('#ad-art-export')?.addEventListener('click', () => {
        if (!activeStyle) return;
        const payload = {
            id: activeStyle.id,
            name: activeStyle.name,
            description: activeStyle.description || '',
            fixedPositive: activeStyle.fixedPositive || '',
            fixedNegative: activeStyle.fixedNegative || '',
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `art_style_${activeStyle.id}.json`;
        a.click();
    });
    el.querySelector('#ad-art-reset')?.addEventListener('click', () => {
        if (!confirm(`恢复内置画风「${activeStyle.name}」的默认固定正负面提示词？`)) return;
        deleteOrResetArtStylePreset(sb, activeStyle.id);
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-art-del')?.addEventListener('click', () => {
        if (!confirm(`确认删除自定义画风「${activeStyle.name}」？`)) return;
        deleteOrResetArtStylePreset(sb, activeStyle.id);
        saveSettings();
        renderDrawer();
    });

    el.querySelector('#ad-nai-url')?.addEventListener('change', (e) => { nai.endpointUrl = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-key')?.addEventListener('change', (e) => { nai.apiKey = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-model')?.addEventListener('change', (e) => { nai.model = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-port')?.addEventListener('change', (e) => { nai.portraitSize = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-land')?.addEventListener('change', (e) => { nai.landscapeSize = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-sq')?.addEventListener('change', (e) => { nai.squareSize = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-steps')?.addEventListener('change', (e) => { nai.steps = Math.max(10, Math.min(50, Number(e.target.value) || 28)); saveSettings(); });
    el.querySelector('#ad-nai-scale')?.addEventListener('change', (e) => { nai.scale = Math.max(1, Math.min(12, Number(e.target.value) || 5.0)); saveSettings(); });
    el.querySelector('#ad-nai-cfg')?.addEventListener('change', (e) => { nai.cfgRescale = Math.max(0, Math.min(1, Number(e.target.value) || 0)); saveSettings(); });
    el.querySelector('#ad-nai-qt')?.addEventListener('change', (e) => { nai.qualityToggle = e.target.checked; saveSettings(); });

    el.querySelector('#ad-sb-chars')?.addEventListener('change', (e) => { sb.characterAppearanceBank = e.target.value; saveSettings(); });
    el.querySelector('#ad-sb-clear-dna')?.addEventListener('click', async () => {
        if (!confirm('确认清空当前聊天的自动锁定角色视觉 DNA？')) return;
        state.characterVisualDna = {};
        await saveChatState(true);
        renderDrawer();
    });
    el.querySelector('#ad-sb-prompt')?.addEventListener('change', (e) => {
        sb.directorPrompt = e.target.value;
        sb.directorPromptCustomized = true;
        saveSettings();
    });
    el.querySelector('#ad-sb-reset-prompt')?.addEventListener('click', () => {
        if (!confirm('确认恢复最新版默认绘画导演提示词？')) return;
        sb.directorPrompt = DEFAULT_STORYBOARD_DIRECTOR_PROMPT;
        sb.directorPromptCustomized = false;
        sb.promptVersion = STORYBOARD_PROMPT_VERSION;
        saveSettings();
        renderDrawer();
    });

    el.querySelector('#ad-sb-plan-only')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        try {
            const rec = await planFloorStoryboard(lastFloor);
            renderDrawer();
            alert(`分镜策划完成，共 ${rec.panels.length} 张：\n` + rec.panels.map((p, i) => `${i + 1}. ${p.caption} (${p.size})`).join('\n'));
        } catch (err) {
            alert(`分镜规划失败：${err.message}`);
            renderDrawer();
        } finally {
            btn.disabled = false;
        }
    });
    el.querySelector('#ad-sb-run-last')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        try {
            const rec = await illustrateFloor(lastFloor, { force: true, renderImages: true });
            renderDrawer();
            alert(`第 ${lastFloor} 楼已完成 ${rec.panels.length} 张 NovelAI v5 插图渲染（画风：${activeStyle?.name || '默认'}）！`);
        } catch (err) {
            alert(`出图失败：${err.message}`);
            renderDrawer();
        } finally {
            btn.disabled = false;
        }
    });
    el.querySelector('#ad-sb-rerender-style')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        try {
            const rec = await rerenderFloorWithCurrentStyle(lastFloor);
            renderDrawer();
            alert(`已复用原分镜并以「${activeStyle?.name || '默认'}」重绘 ${rec.panels.length} 张插图！`);
        } catch (err) {
            alert(`重绘失败：${err.message}`);
            renderDrawer();
        } finally {
            btn.disabled = false;
        }
    });
    el.querySelectorAll('.ad-sb-render-one').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const pid = btn.dataset.panelId;
            btn.disabled = true;
            btn.textContent = '绘制中...';
            try {
                await renderStoryboardPanel(lastFloor, pid);
                emitStatus({ phase: 'illustrated', message: `第 ${lastFloor} 楼单张插图绘制完成` });
                renderDrawer();
            } catch (err) {
                alert(`单张绘制失败：${err.message}`);
                renderDrawer();
            }
        });
    });
}

function renderModelsTab(el, settings, state) {
    const f = settings.models.frontier;
    const u = settings.models.utility;
    const diag = state.lastInjectionDiag;
    const traces = Array.isArray(state.callDiagnostics) ? state.callDiagnostics : [];
    const blocks = getRenderedPromptBlocks();
    const staticPreview = [blocks.lore, blocks.memory, blocks.staticStyle].filter(Boolean).join('\n\n');
    const dynamicPreview = [blocks.dynamicStyle, blocks.director].filter(Boolean).join('\n\n');
    const logs = getLogs();
    const recentLogs = logs.slice(-40).reverse();

    el.innerHTML = `
        <div class="ad-section">
            <h4>创意核心档（卷大纲 / 章细纲 / 绘画导演）</h4>
            <label class="ad-label">调用通道</label>
            <select id="ad-f-mode" class="ad-select">
                <option value="st_pipeline" ${f.mode === 'st_pipeline' ? 'selected' : ''}>复用酒馆管线（自动兼容当前预设与破甲插件）</option>
                <option value="direct_api" ${f.mode === 'direct_api' ? 'selected' : ''}>直连 OpenAI 兼容端点</option>
            </select>
            <label class="ad-label">模型名（st_pipeline 留空则沿用酒馆当前模型）</label>
            <input id="ad-f-model" class="ad-input" value="${esc(f.model)}" placeholder="留空沿用酒馆当前模型，或填指定模型名" />
            ${f.mode === 'direct_api' ? `
            <label class="ad-label">API URL</label><input id="ad-f-url" class="ad-input" value="${esc(f.apiUrl)}" />
            <label class="ad-label">API Key</label><input id="ad-f-key" type="password" class="ad-input" value="${esc(f.apiKey)}" />` : ''}
            <label class="ad-label">自定义请求头（可选，支持每行 <code>Key: Value</code> 或 JSON 对象）</label>
            <textarea id="ad-f-headers" class="ad-textarea" rows="2" placeholder="例：X-Title: AutoDirector">${esc(f.customHeaders || '')}</textarea>
        </div>
        <div class="ad-section">
            <h4>轻量工具档（副模型：索引建库 / 活档案更新 / 记忆摘要）</h4>
            <select id="ad-u-mode" class="ad-select">
                <option value="direct_api" ${u.mode === 'direct_api' ? 'selected' : ''}>直连副模型 OpenAI 兼容端点</option>
                <option value="st_pipeline" ${u.mode === 'st_pipeline' ? 'selected' : ''}>复用酒馆管线（可填同渠道轻量副模型，自动兼容当前预设与破甲插件）</option>
            </select>
            ${u.mode === 'direct_api' ? `
            <label class="ad-label">API URL</label><input id="ad-u-url" class="ad-input" value="${esc(u.apiUrl)}" placeholder="如 https://openrouter.ai/api/v1 或其它兼容端点" />
            <label class="ad-label">API Key（留空则自动复用创意核心档）</label><input id="ad-u-key" type="password" class="ad-input" value="${esc(u.apiKey)}" />` : ''}
            <label class="ad-label">副模型名（复用酒馆管线时可填同渠道轻量模型，留空则沿用酒馆当前模型）</label>
            <input id="ad-u-model" class="ad-input" value="${esc(u.model)}" placeholder="如 deepseek-flash / 轻量副模型名" />
            <label class="ad-label">自定义请求头（可选，支持每行 <code>Key: Value</code> 或 JSON 对象）</label>
            <textarea id="ad-u-headers" class="ad-textarea" rows="2" placeholder="留空即不附加">${esc(u.customHeaders || '')}</textarea>
        </div>
        <div class="ad-section">
            <h4>主流预设兼容与 Prompt 诊断</h4>
            <label class="ad-switch-inline"><input type="checkbox" id="ad-reuse-preset" ${settings.reusePresetSkeleton !== false ? 'checked' : ''} /> 后台调用统一借壳复用当前酒馆预设破甲骨架（涵盖导演 / 分镜 / 索引 / 活档案 / 摘要）</label>
            <div class="ad-row">
                <label>静态层角色 <select id="ad-s-role" class="ad-select"><option value="system" ${settings.staticRole === 'system' ? 'selected' : ''}>system</option><option value="user" ${settings.staticRole === 'user' ? 'selected' : ''}>user</option></select></label>
                <label>@D0动态层角色 <select id="ad-d-role" class="ad-select"><option value="user" ${settings.dynamicRole === 'user' ? 'selected' : ''}>user</option><option value="system" ${settings.dynamicRole === 'system' ? 'selected' : ''}>system</option></select></label>
            </div>
            <p class="ad-small">可用进阶自定义宏槽位：<code>{{ad_lore}}</code> <code>{{ad_memory}}</code> <code>{{ad_style}}</code> <code>{{ad_director}}</code></p>
            <details class="ad-details">
                <summary class="ad-details-sum"><span>Prompt 注入预览（静态 ${staticPreview.length} 字 ｜ @D0动态 ${dynamicPreview.length} 字）</span></summary>
                <div class="ad-subblock">
                    <div class="ad-label">静态前缀层（世界书 + 记忆 + 常驻文风）</div>
                    <pre class="ad-pre">${esc(staticPreview ? staticPreview.slice(0, 4000) + (staticPreview.length > 4000 ? '\n...(预览截断)' : '') : '（空）')}</pre>
                    <div class="ad-label">@D0 动态层（本节文风模块 + 活档案 + 本节任务卡）</div>
                    <pre class="ad-pre">${esc(dynamicPreview ? dynamicPreview.slice(0, 4000) + (dynamicPreview.length > 4000 ? '\n...(预览截断)' : '') : '（空）')}</pre>
                </div>
            </details>
            <details class="ad-details">
                <summary class="ad-details-sum"><span>诊断日志与状态追踪（共 ${logs.length} 条｜调用记录 ${traces.length} 条）</span></summary>
                <div class="ad-subblock">
                    <div class="ad-btn-group">
                        <button type="button" class="ad-btn primary" id="ad-log-export">📥 导出诊断日志 JSON</button>
                        <button type="button" class="ad-btn" id="ad-log-copy">📋 复制日志（已自动脱敏）</button>
                        <button type="button" class="ad-btn" id="ad-log-clear">🗑️ 清空日志</button>
                    </div>
                    <div class="ad-label">运行事件与报错日志（最新在前，不含任何 API Key）</div>
                    <div class="ad-log-list">
                        ${recentLogs.length
                            ? recentLogs.map((l) => `<div class="ad-log-item ad-log-${esc(l.level)}">[${esc(l.ts.slice(11, 19))}] [${esc(l.scope)}] ${esc(l.message)}</div>`).join('')
                            : '<div class="ad-empty">暂无运行日志</div>'}
                    </div>
                    <div class="ad-label">后台模型调用记录（最近 ${traces.length} 条）</div>
                    ${traces.length
                        ? traces.map((t) => `<div class="ad-small">• [${esc(t.slot)}/${esc(t.mode)}] ${esc(t.model || '主模型')} — ${t.ok ? `✅ ${t.ms}ms (${t.outChars}字)` : `❌ ${t.ms}ms · ${esc(t.error)}`}</div>`).join('')
                        : '<div class="ad-empty">暂无后台调用记录</div>'}
                    <div class="ad-label">最近一次正文注入落点诊断</div>
                    <pre class="ad-pre">${esc(diag ? JSON.stringify(diag, null, 2) : '尚未触发正文注入诊断')}</pre>
                </div>
            </details>
        </div>
    `;

    el.querySelector('#ad-f-mode')?.addEventListener('change', (e) => { f.mode = e.target.value; saveSettings(); renderDrawer(); });
    el.querySelector('#ad-f-model')?.addEventListener('change', (e) => { f.model = e.target.value; saveSettings(); });
    el.querySelector('#ad-f-url')?.addEventListener('change', (e) => { f.apiUrl = e.target.value; saveSettings(); });
    el.querySelector('#ad-f-key')?.addEventListener('change', (e) => { f.apiKey = e.target.value; saveSettings(); });
    el.querySelector('#ad-f-headers')?.addEventListener('change', (e) => { f.customHeaders = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-mode')?.addEventListener('change', (e) => { u.mode = e.target.value; saveSettings(); renderDrawer(); });
    el.querySelector('#ad-u-url')?.addEventListener('change', (e) => { u.apiUrl = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-key')?.addEventListener('change', (e) => { u.apiKey = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-model')?.addEventListener('change', (e) => { u.model = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-headers')?.addEventListener('change', (e) => { u.customHeaders = e.target.value; saveSettings(); });
    el.querySelector('#ad-reuse-preset')?.addEventListener('change', (e) => { settings.reusePresetSkeleton = e.target.checked; saveSettings(); });
    el.querySelector('#ad-s-role')?.addEventListener('change', (e) => { settings.staticRole = e.target.value; saveSettings(); });
    el.querySelector('#ad-d-role')?.addEventListener('change', (e) => { settings.dynamicRole = e.target.value; saveSettings(); });

    const makeReportJson = () => JSON.stringify(buildDiagnosticsReport({
        version: window.AutoDirector?.version || '1.4.2',
        settings,
        state,
        chatLength: (getSTContext().chat || []).length,
    }), null, 2);

    el.querySelector('#ad-log-export')?.addEventListener('click', () => {
        const jsonText = makeReportJson();
        const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        a.download = `autodirector-diagnostics-${stamp}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
    el.querySelector('#ad-log-copy')?.addEventListener('click', async () => {
        const jsonText = makeReportJson();
        try {
            await navigator.clipboard.writeText(jsonText);
            alert('已复制脱敏诊断日志到剪贴板，直接粘贴发送即可排查。');
        } catch {
            const ta = document.createElement('textarea');
            ta.value = jsonText;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            alert('已复制脱敏诊断日志到剪贴板，直接粘贴发送即可排查。');
        }
    });
    el.querySelector('#ad-log-clear')?.addEventListener('click', () => {
        clearLogs();
        renderDrawer();
    });
}

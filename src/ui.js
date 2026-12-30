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
    onStatusChange,
    planNextEpisode,
    refreshWorldbookView,
    replanFromInterrupt,
    requestStopAutoRun,
    runSingleBeat,
    startAutoRunLoop,
    unhideAllFoldedFloors,
} from './director-engine.js';
import { listAllAvailableWorldNames } from './worldbook-curator.js';
import {
    getActiveStylePreset,
    listStylePresets,
    upsertCustomStylePreset,
} from './style-engine.js';
import { illustrateFloor, planFloorStoryboard } from './storyboard-nai.js';
import { CUSTOM_PLOT_MODE_ID, listPlotModes, resolvePlotModeConfig } from './plot-modes.js';

let _drawerEl = null;
let _activeTab = 'director';
let _statusText = '就绪';

function esc(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function initAutoDirectorUI() {
    if (document.getElementById('ad-drawer-root')) return;

    // Floating toggle pill in extensions bar or top-right fallback (never touches #chat virtual DOM!)
    const toggleBtn = document.createElement('button');
    toggleBtn.id = 'ad-fab-btn';
    toggleBtn.type = 'button';
    toggleBtn.className = 'ad-fab-btn';
    toggleBtn.title = '打开 AutoDirector 全自动叙事导演控制台';
    toggleBtn.innerHTML = '🎬 导演';
    toggleBtn.addEventListener('click', toggleDrawer);
    document.body.appendChild(toggleBtn);

    _drawerEl = document.createElement('div');
    _drawerEl.id = 'ad-drawer-root';
    _drawerEl.className = 'ad-drawer ad-hidden';
    document.body.appendChild(_drawerEl);

    onStatusChange((st) => {
        _statusText = st.message || st.phase || '就绪';
        const badge = _drawerEl?.querySelector('.ad-status-bar');
        if (badge) badge.textContent = _statusText;
        if (['planned', 'episode_done', 'idle', 'stopped'].includes(st.phase) && !_drawerEl.classList.contains('ad-hidden')) {
            renderDrawer();
        }
    });

    // Add entry inside ST Extensions settings panel too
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
}

function renderDirectorTab(el, settings, state) {
    const ep = state.currentEpisode;
    const plotModes = listPlotModes();
    const activeMode = resolvePlotModeConfig(settings);
    const beatsHtml = ep?.beats?.length
        ? ep.beats.map((b, i) => {
            const cls = i < ep.beatIndex ? 'done' : i === ep.beatIndex ? 'current' : 'pending';
            return `
                <div class="ad-beat-card ${cls}">
                    <div class="ad-beat-head">
                        <span>第 ${i + 1} 拍 · ${esc(b.beat_title)}</span>
                        <span class="ad-badge">${esc(b.stage_intensity || cls)}</span>
                    </div>
                    <div class="ad-beat-meta">视角：${esc(b.pov)} | 文风：${esc((b.style_modules || []).join(', ') || '默认')}</div>
                    <div class="ad-beat-desc">${esc(b.scene_goal)}</div>
                    <div class="ad-beat-stop"><b>停笔边界：</b>${esc(b.stop_line)}</div>
                </div>
            `;
        }).join('')
        : '<div class="ad-empty">尚未策划当前章节。点击「仅策划本章」或「一键全自动连载」即可开始。</div>';

    el.innerHTML = `
        <div class="ad-section">
            <label class="ad-label">剧情导演模式（按章节随时切换）</label>
            <select id="ad-plot-mode" class="ad-select">
                ${plotModes.map((m) => `<option value="${esc(m.id)}" ${settings.plotMode === m.id ? 'selected' : ''}>${esc(m.name)}（${esc(m.shortTag)}）</option>`).join('')}
            </select>
            <p class="ad-small">${esc(activeMode.description)}</p>
            ${settings.plotMode === CUSTOM_PLOT_MODE_ID ? `
            <label class="ad-label">自定义导演范式规则（叙事驱动、选调偏好与节奏结构）</label>
            <textarea id="ad-custom-plot-mode" class="ad-textarea" rows="4" placeholder="例如：轻松日常喜剧路线，侧重探索学院社团秘密与角色间的误会反差...">${esc(settings.customPlotModePrompt)}</textarea>` : ''}
            <label class="ad-label">初始方向 / 许愿提示（可选，留空则完全按所选剧情模式自由原创）</label>
            <textarea id="ad-wish" class="ad-textarea" rows="2" placeholder="例如：从某座浮空学院的新生资格考核切入，或留空完全由导演发挥...">${esc(state.initialWish)}</textarea>
            <div class="ad-row">
                <label>推进模式
                    <select id="ad-run-mode" class="ad-select">
                        <option value="pure_novel" ${settings.autoRunMode === 'pure_novel' ? 'selected' : ''}>纯小说连载（无垃圾User气泡）</option>
                        <option value="auto_user" ${settings.autoRunMode === 'auto_user' ? 'selected' : ''}>自动代演主角</option>
                        <option value="co_create" ${settings.autoRunMode === 'co_create' ? 'selected' : ''}>半自动共创（每章停顿）</option>
                    </select>
                </label>
                <label>每章拍数 <input id="ad-beats-num" type="number" min="3" max="10" value="${settings.targetBeatsPerEpisode}" class="ad-num" /></label>
                <label>连载章数 <input id="ad-ep-num" type="number" min="1" max="20" value="${settings.targetEpisodes}" class="ad-num" /></label>
            </div>
            <div class="ad-btn-group">
                <button type="button" class="ad-btn primary" id="ad-btn-autorun">${state.running ? '连载中...' : '▶ 一键全自动连载'}</button>
                <button type="button" class="ad-btn" id="ad-btn-onebeat">⏭ 执行下一拍</button>
                <button type="button" class="ad-btn" id="ad-btn-plan">📋 策划本章</button>
                <button type="button" class="ad-btn danger" id="ad-btn-stop">⏹ 暂停</button>
                <button type="button" class="ad-btn" id="ad-btn-reset">🗑️ 重置本聊进度</button>
            </div>
        </div>
        ${state.volumeBlueprint ? `
        <div class="ad-section">
            <h4>卷级蓝图：${esc(state.volumeBlueprint.volume_title || '')}</h4>
            <p class="ad-small">${esc(state.volumeBlueprint.macro_arc || '')}</p>
        </div>` : ''}
        <div class="ad-section">
            <h4>当前章剧本：${esc(ep?.episode_title || '未启动')} ${ep?.plot_mode_name ? `<span class="ad-badge">${esc(ep.plot_mode_name)}</span>` : ''}</h4>
            ${ep ? `<p class="ad-small"><b>选调世界书：</b>${esc((ep.selected_lore_ids || []).join('、') || '无')}</p>
            <p class="ad-small"><b>创新构思：</b>${esc(ep.episode_premise || '')}</p>
            ${ep.gameplay_expansion_notes ? `<p class="ad-small"><b>玩法与生态扩展：</b>${esc(ep.gameplay_expansion_notes)}</p>` : ''}` : ''}
            <div class="ad-beats-list">${beatsHtml}</div>
        </div>
    `;

    el.querySelector('#ad-plot-mode')?.addEventListener('change', (e) => {
        settings.plotMode = e.target.value;
        saveSettings();
        renderDrawer();
    });
    el.querySelector('#ad-custom-plot-mode')?.addEventListener('change', (e) => {
        settings.customPlotModePrompt = e.target.value;
        saveSettings();
    });

    el.querySelector('#ad-wish')?.addEventListener('change', (e) => {
        state.initialWish = e.target.value;
        saveChatState();
    });
    el.querySelector('#ad-run-mode')?.addEventListener('change', (e) => {
        settings.autoRunMode = e.target.value;
        saveSettings();
    });
    el.querySelector('#ad-beats-num')?.addEventListener('change', (e) => {
        settings.targetBeatsPerEpisode = Math.max(3, Math.min(10, Number(e.target.value) || 5));
        saveSettings();
    });
    el.querySelector('#ad-ep-num')?.addEventListener('change', (e) => {
        settings.targetEpisodes = Math.max(1, Math.min(20, Number(e.target.value) || 1));
        saveSettings();
    });

    el.querySelector('#ad-btn-plan')?.addEventListener('click', async () => {
        try {
            await planNextEpisode();
            renderDrawer();
        } catch (err) {
            alert(`策划失败：${err.message}`);
        }
    });
    el.querySelector('#ad-btn-onebeat')?.addEventListener('click', async () => {
        try {
            await runSingleBeat({ onStoryboardHook: (f) => illustrateFloor(f) });
            renderDrawer();
        } catch (err) {
            alert(`执笔失败：${err.message}`);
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
        if (!confirm('确认清空当前聊天的导演大纲、活档案与摘要？（不会删除聊天楼层）')) return;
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
                <option value="modular" ${settings.styleMode === 'modular' ? 'selected' : ''}>模块化导演联动（底盘常驻 + 导演按拍点选）</option>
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
            <p class="ad-small">${esc(active?.description || '')} | 底盘 ${active?.baseVoice?.length || 0} 字</p>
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

function renderStoryboardTab(el, settings) {
    const sb = settings.storyboard;
    const nai = sb.nai;
    const ctx = getSTContext();
    const lastFloor = Math.max(0, (ctx.chat?.length || 1) - 1);

    el.innerHTML = `
        <div class="ad-section">
            <div class="ad-row">
                <label class="ad-switch-inline"><input type="checkbox" id="ad-sb-enable" ${sb.enabled ? 'checked' : ''} /> 启用绘画导演</label>
                <label class="ad-switch-inline"><input type="checkbox" id="ad-sb-auto" ${sb.autoTriggerAfterBeat ? 'checked' : ''} /> 每拍正文后自动分镜出图</label>
            </div>
            <div class="ad-row">
                <label>单楼最少 <input id="ad-sb-min" type="number" min="0" max="6" value="${sb.minPanelsPerFloor}" class="ad-num" /> 张</label>
                <label>最多 <input id="ad-sb-max" type="number" min="1" max="8" value="${sb.maxPanelsPerFloor}" class="ad-num" /> 张</label>
            </div>
            <div class="ad-btn-group">
                <button type="button" class="ad-btn primary" id="ad-sb-run-last">🎨 为最新楼(#${lastFloor})分镜并出图</button>
                <button type="button" class="ad-btn" id="ad-sb-plan-only">📝 仅测试分镜规划</button>
            </div>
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
            </div>
            <label class="ad-label">画风/画师前缀（可选）</label>
            <input id="ad-nai-artist" class="ad-input" value="${esc(nai.artistPrefix)}" />
            <label class="ad-label">角色固定外貌词库（可选，每行“角色名: english tags”）</label>
            <textarea id="ad-sb-chars" class="ad-textarea" rows="3">${esc(sb.characterAppearanceBank)}</textarea>
            <label class="ad-label">绘画导演提示词（可自定义）</label>
            <textarea id="ad-sb-prompt" class="ad-textarea" rows="6">${esc(sb.directorPrompt)}</textarea>
        </div>
    `;

    el.querySelector('#ad-sb-enable')?.addEventListener('change', (e) => { sb.enabled = e.target.checked; saveSettings(); });
    el.querySelector('#ad-sb-auto')?.addEventListener('change', (e) => { sb.autoTriggerAfterBeat = e.target.checked; saveSettings(); });
    el.querySelector('#ad-sb-min')?.addEventListener('change', (e) => { sb.minPanelsPerFloor = Number(e.target.value) || 1; saveSettings(); });
    el.querySelector('#ad-sb-max')?.addEventListener('change', (e) => { sb.maxPanelsPerFloor = Number(e.target.value) || 4; saveSettings(); });
    el.querySelector('#ad-nai-url')?.addEventListener('change', (e) => { nai.endpointUrl = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-key')?.addEventListener('change', (e) => { nai.apiKey = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-model')?.addEventListener('change', (e) => { nai.model = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-port')?.addEventListener('change', (e) => { nai.portraitSize = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-land')?.addEventListener('change', (e) => { nai.landscapeSize = e.target.value; saveSettings(); });
    el.querySelector('#ad-nai-artist')?.addEventListener('change', (e) => { nai.artistPrefix = e.target.value; saveSettings(); });
    el.querySelector('#ad-sb-chars')?.addEventListener('change', (e) => { sb.characterAppearanceBank = e.target.value; saveSettings(); });
    el.querySelector('#ad-sb-prompt')?.addEventListener('change', (e) => { sb.directorPrompt = e.target.value; saveSettings(); });

    el.querySelector('#ad-sb-plan-only')?.addEventListener('click', async () => {
        try {
            const rec = await planFloorStoryboard(lastFloor);
            alert(`分镜策划完成，共 ${rec.panels.length} 张：\n` + rec.panels.map((p, i) => `${i + 1}. ${p.caption} (${p.size})`).join('\n'));
        } catch (err) {
            alert(`分镜规划失败：${err.message}`);
        }
    });
    el.querySelector('#ad-sb-run-last')?.addEventListener('click', async () => {
        try {
            const rec = await illustrateFloor(lastFloor, { force: true, renderImages: true });
            alert(`第 ${lastFloor} 楼已完成 ${rec.panels.length} 张 NovelAI v5 插图渲染！`);
        } catch (err) {
            alert(`出图失败：${err.message}`);
        }
    });
}

function renderModelsTab(el, settings, state) {
    const f = settings.models.frontier;
    const u = settings.models.utility;
    const diag = state.lastInjectionDiag;

    el.innerHTML = `
        <div class="ad-section">
            <h4>创意核心档（导演策划 / 绘画导演）</h4>
            <label class="ad-label">调用通道</label>
            <select id="ad-f-mode" class="ad-select">
                <option value="st_pipeline" ${f.mode === 'st_pipeline' ? 'selected' : ''}>复用酒馆管线（自动兼容呼噜预设与双马尾破甲插件）</option>
                <option value="direct_api" ${f.mode === 'direct_api' ? 'selected' : ''}>直连 OpenAI 兼容端点</option>
            </select>
            <label class="ad-switch-inline"><input type="checkbox" id="ad-f-preset" ${f.reusePresetSkeleton ? 'checked' : ''} /> 借壳复用当前酒馆预设破甲骨架（过滤正文文风/字数条目）</label>
            <label class="ad-label">模型名（st_pipeline 留空则沿用酒馆主模型）</label>
            <input id="ad-f-model" class="ad-input" value="${esc(f.model)}" placeholder="如 google/gemini-4-argon" />
            ${f.mode === 'direct_api' ? `
            <label class="ad-label">API URL</label><input id="ad-f-url" class="ad-input" value="${esc(f.apiUrl)}" />
            <label class="ad-label">API Key</label><input id="ad-f-key" type="password" class="ad-input" value="${esc(f.apiKey)}" />` : ''}
        </div>
        <div class="ad-section">
            <h4>轻量工具档（索引建库 / 活档案更新 / 记忆摘要）</h4>
            <select id="ad-u-mode" class="ad-select">
                <option value="direct_api" ${u.mode === 'direct_api' ? 'selected' : ''}>直连高速低价端点（如 DeepSeek）</option>
                <option value="st_pipeline" ${u.mode === 'st_pipeline' ? 'selected' : ''}>复用酒馆管线</option>
            </select>
            <label class="ad-label">API URL</label><input id="ad-u-url" class="ad-input" value="${esc(u.apiUrl)}" />
            <label class="ad-label">API Key（留空则自动复用创意核心档）</label><input id="ad-u-key" type="password" class="ad-input" value="${esc(u.apiKey)}" />
            <label class="ad-label">模型名</label><input id="ad-u-model" class="ad-input" value="${esc(u.model)}" />
        </div>
        <div class="ad-section">
            <h4>主流预设兼容与注入诊断</h4>
            <div class="ad-row">
                <label>静态层角色 <select id="ad-s-role" class="ad-select"><option value="system" ${settings.staticRole === 'system' ? 'selected' : ''}>system</option><option value="user" ${settings.staticRole === 'user' ? 'selected' : ''}>user</option></select></label>
                <label>@D0动态层角色 <select id="ad-d-role" class="ad-select"><option value="user" ${settings.dynamicRole === 'user' ? 'selected' : ''}>user</option><option value="system" ${settings.dynamicRole === 'system' ? 'selected' : ''}>system</option></select></label>
            </div>
            <p class="ad-small">可用进阶自定义宏槽位：<code>{{ad_lore}}</code> <code>{{ad_memory}}</code> <code>{{ad_style}}</code> <code>{{ad_director}}</code></p>
            <pre class="ad-pre">${esc(diag ? JSON.stringify(diag, null, 2) : '尚未触发正文注入诊断')}</pre>
        </div>
    `;

    el.querySelector('#ad-f-mode')?.addEventListener('change', (e) => { f.mode = e.target.value; saveSettings(); renderDrawer(); });
    el.querySelector('#ad-f-preset')?.addEventListener('change', (e) => { f.reusePresetSkeleton = e.target.checked; saveSettings(); });
    el.querySelector('#ad-f-model')?.addEventListener('change', (e) => { f.model = e.target.value; saveSettings(); });
    el.querySelector('#ad-f-url')?.addEventListener('change', (e) => { f.apiUrl = e.target.value; saveSettings(); });
    el.querySelector('#ad-f-key')?.addEventListener('change', (e) => { f.apiKey = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-mode')?.addEventListener('change', (e) => { u.mode = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-url')?.addEventListener('change', (e) => { u.apiUrl = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-key')?.addEventListener('change', (e) => { u.apiKey = e.target.value; saveSettings(); });
    el.querySelector('#ad-u-model')?.addEventListener('change', (e) => { u.model = e.target.value; saveSettings(); });
    el.querySelector('#ad-s-role')?.addEventListener('change', (e) => { settings.staticRole = e.target.value; saveSettings(); });
    el.querySelector('#ad-d-role')?.addEventListener('change', (e) => { settings.dynamicRole = e.target.value; saveSettings(); });
}

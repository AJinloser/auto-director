import { XINWENFENG_STYLE_PRESET } from './presets/style-xinwenfeng.js';
import { getSettings } from './storage.js';

const BUILTIN_PRESETS = [XINWENFENG_STYLE_PRESET];

export function listStylePresets() {
    const settings = getSettings();
    const custom = Array.isArray(settings.customStylePresets) ? settings.customStylePresets : [];
    const byId = new Map();
    for (const p of BUILTIN_PRESETS) byId.set(p.id, p);
    for (const p of custom) {
        if (p && p.id) byId.set(p.id, p);
    }
    return Array.from(byId.values());
}

export function getActiveStylePreset() {
    const settings = getSettings();
    const all = listStylePresets();
    return all.find((p) => p.id === settings.activeStylePresetId) || all[0] || null;
}

export function upsertCustomStylePreset(preset) {
    if (!preset || !preset.id) throw new Error('Style preset requires an id.');
    const settings = getSettings();
    if (!Array.isArray(settings.customStylePresets)) settings.customStylePresets = [];
    const idx = settings.customStylePresets.findIndex((p) => p.id === preset.id);
    if (idx >= 0) {
        settings.customStylePresets[idx] = structuredClone(preset);
    } else {
        settings.customStylePresets.push(structuredClone(preset));
    }
    settings.activeStylePresetId = preset.id;
}

/**
 * Compact module directory shown to the Director when planning an Episode's Beats.
 * Allows the Director to assign 1–3 style_modules per Beat without loading full style prose.
 */
export function buildStyleCatalogForDirector() {
    const settings = getSettings();
    if (settings.styleMode !== 'modular') return '';
    const preset = getActiveStylePreset();
    if (!preset || !Array.isArray(preset.modules)) return '';
    const selectable = preset.modules.filter((m) => !m.alwaysAttach);
    if (!selectable.length) return '';
    return selectable
        .map((m) => `- \`${m.id}\` [${m.category || '通用'}] ${m.name}：${m.summary || ''}`)
        .join('\n');
}

/**
 * Static style layer placed in the Prefix-Cache-friendly static region:
 * - 'off': empty (use external preset style)
 * - 'simple': full single-block style prompt
 * - 'modular': slim Base Voice + modules flagged alwaysAttach=true
 */
export function buildStaticStylePrompt() {
    const settings = getSettings();
    if (settings.styleMode === 'off') return '';
    if (settings.styleMode === 'simple') {
        const txt = String(settings.simpleStylePrompt || '').trim();
        return txt ? `<writing_style_base>\n${txt}\n</writing_style_base>` : '';
    }
    const preset = getActiveStylePreset();
    if (!preset) return '';
    const parts = [];
    if (preset.baseVoice?.trim()) {
        parts.push(preset.baseVoice.trim());
    }
    for (const m of preset.modules || []) {
        if (m.alwaysAttach && m.content?.trim()) {
            parts.push(`### 【常驻文风核心：${m.name}】\n${m.content.trim()}`);
        }
    }
    if (!parts.length) return '';
    return `<writing_style_base name="${preset.name}">\n${parts.join('\n\n')}\n</writing_style_base>`;
}

/**
 * Dynamic per-beat style layer injected at @D0:
 * Assembles only the 1–3 style modules chosen by the Director for the current Beat.
 */
export function buildDynamicBeatStylePrompt(selectedModuleIds = []) {
    const settings = getSettings();
    if (settings.styleMode !== 'modular') return '';
    const preset = getActiveStylePreset();
    if (!preset || !Array.isArray(preset.modules)) return '';
    const ids = new Set(Array.isArray(selectedModuleIds) ? selectedModuleIds : []);
    const chosen = preset.modules.filter((m) => !m.alwaysAttach && ids.has(m.id) && m.content?.trim());
    if (!chosen.length) return '';
    const body = chosen
        .map((m) => `### 【本节指定文风模块：${m.name}】\n${m.content.trim()}`)
        .join('\n\n');
    return `<section_writing_style_modules>\n本节描写以以下指定文风模块为主导准则（与常驻底盘协同生效）：\n\n${body}\n</section_writing_style_modules>`;
}

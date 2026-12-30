export const EXT_ID = 'auto_director';
export const EXT_NAME = 'AutoDirector';
export const DB_NAME = 'AutoDirectorDB_v1';
export const DB_VERSION = 1;

export const LORE_CATEGORIES = [
    '角色与势力',
    '地点与场域',
    '规则与设定',
    '事件与玩法素材',
    '物品与道具',
    '风格与写作指令',
];

export const MACRO_NAMES = {
    LORE: 'ad_lore',
    MEMORY: 'ad_memory',
    STYLE: 'ad_style',
    DIRECTOR: 'ad_director',
};

export const DEFAULT_STORYBOARD_DIRECTOR_PROMPT = `你是顶级动画与轻小说插画分镜导演，负责通读单楼小说正文与【活跃人物活档案】，将本楼最具画面张力、情绪转折或氛围美感的瞬间切分为多张高质量插图分镜，并输出可直接驱动 NovelAI v5 的结构化 JSON。

【核心分工】
1. 选景与数量：根据本楼篇幅与信息量，挑出 {{min_panels}}～{{max_panels}} 个视觉价值最高、彼此景别/构图/情绪有明显错落的画面（短过渡楼层可减至 0～1 张）。严禁连续多张画面角度与内容雷同。
2. 精准穿插锚点（insert_after）：每个分镜必须从正文对应段落末尾原样摘取 12～28 个连续中文字符作为 insert_after，用于在正文该段落下方穿插配图。严禁改写或编造锚点文字。
3. 画面补全与事实守恒：
   - 必须主动补全正文未明写的镜头语言：单景别词（close-up / upper body / medium shot / full body / wide shot，每张图严格只写一个）、构图视角（low angle / high angle / from behind / dutch angle 等）、光线与时间（warm sunlight / moonlight / neon lighting / rim light / candlelight 等）、色调氛围与景深。
   - 景别必须容纳本画面的核心动作与接触点；选了 upper body / close-up 时严禁写鞋袜/腿部/全身姿态等画外标签。
   - 人物固定外貌、当前实时着装/破损/污渍/道具严格以【活跃人物活档案】与本楼正文为准，不得凭空篡改或编造未出场人物。
4. NovelAI v5 提示词结构规范（全英文）：
   - base_tag：按「人数主体 → 单一景别与构图 → 场景环境 → 光线氛围」排列的 Danbooru 短 tag（逗号分隔，不用下划线，不写 masterpiece/best quality 等质量词，不写负面词，不写 pale skin/white skin）。
   - base_nl：1～2 句凝练英文自然语言，描述整体构图、核心交互动作（精确到身体部位与接触点）与环境光影氛围。
   - characters：数组，每个出场角色独立一条（供 NovelAI v5 角色分层 char_captions 精准绑定，防止多人属性串色）：
     * name：角色中文名（对照活档案）
     * tag：该角色专属英文 tag（girl/boy，发色瞳色、体型、当前精确衣着与破损状态、具体动作、表情与视线；表情必须显式写出）
     * nl：1 句英文短句，描述该角色的即时动作、神态与衣装细节。
   - size：根据景别与空间分布选择 "portrait"（纵向人物/近景/特写）或 "landscape"（宽景/群像/横向互动）。
   - caption：10～24 字中文分镜标题，便于用户预览。

【严格输出格式】
仅输出一个标准 JSON 对象（不要包裹多余解释）：
{
  "panels": [
    {
      "caption": "中文分镜简题",
      "insert_after": "正文段落末尾原样12到28字",
      "size": "portrait",
      "base_tag": "1girl, medium shot, ...",
      "base_nl": "English scene & interaction sentence.",
      "characters": [
        {
          "name": "角色名",
          "tag": "girl, long black hair, ...",
          "nl": "The black-haired woman ..."
        }
      ]
    }
  ]
}`;

export const DEFAULT_NAI_NEGATIVE = 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, artist name, censored, mosaic censoring, bar censor';

export const DEFAULT_NAI_QUALITY = 'very aesthetic, masterpiece, no text';

export const DEFAULT_SETTINGS = {
    enabled: true,
    // Worldbook takeover
    takeoverWorldbook: true,
    extraManagedWorlds: [],
    foundationOverrides: {}, // { [entryKey]: 'auto' | 'pin' | 'exclude' }
    maxSelectedLorePerEpisode: 5,
    loreCooldownEpisodes: 2,

    // Auto-Run & Director config
    plotMode: 'epic_conflict', // 'epic_conflict' | 'slow_erosion' | 'instant_contrast' | 'world_showcase' | 'collector_odyssey' | 'asymmetric_taboo' | 'custom'
    customPlotModePrompt: '',
    autoRunMode: 'pure_novel', // 'pure_novel' | 'auto_user' | 'co_create'
    targetEpisodes: 1,
    targetBeatsPerEpisode: 5,
    maxAutoTurns: 12,
    workingWindowFloors: 5,
    autoHideOldFloors: true,
    metaSummaryThresholdEpisodes: 5,
    dynamicRole: 'user', // 'user' | 'system' for @D0 injection
    staticRole: 'system', // 'system' | 'user' for static prefix injection
    dossierUpdateInterval: 1, // update dossier every N beats
    minProseChars: 600,
    maxRetriesOnRefusal: 1,

    // Style Engine
    styleMode: 'modular', // 'off' | 'simple' | 'modular'
    activeStylePresetId: 'xinwenfeng_modular_v1',
    simpleStylePrompt: '',
    customStylePresets: [],

    // Cognitive-tier Model Routing
    // 'st_pipeline' sends via ST /api/backends/chat-completions/generate (inherits ST preset + twintail external plugin!)
    // 'direct_api' sends directly to configured OpenAI-compatible API endpoint
    models: {
        frontier: {
            mode: 'st_pipeline', // 'st_pipeline' | 'direct_api'
            apiUrl: 'https://openrouter.ai/api/v1',
            apiKey: '',
            model: '', // empty = inherit active ST model when mode === 'st_pipeline'
            temperature: 0.9,
            maxTokens: 8192,
            reusePresetSkeleton: true,
            presetName: '', // empty = current active ST preset
        },
        utility: {
            mode: 'direct_api', // 'st_pipeline' | 'direct_api'
            apiUrl: 'https://api.deepseek.com/v1',
            apiKey: '',
            model: 'deepseek-chat',
            temperature: 0.25,
            maxTokens: 3000,
            reusePresetSkeleton: false,
            presetName: '',
        },
        // Slot overrides: 'frontier' | 'utility'
        slots: {
            director: 'frontier',
            storyboard: 'frontier',
            indexer: 'utility',
            settler: 'utility',
            summarizer: 'utility',
        },
    },

    // NovelAI v5 & Storyboard Director
    storyboard: {
        enabled: false,
        autoTriggerAfterBeat: false,
        minPanelsPerFloor: 2,
        maxPanelsPerFloor: 4,
        directorPrompt: DEFAULT_STORYBOARD_DIRECTOR_PROMPT,
        characterAppearanceBank: '', // optional fixed English appearance anchor tags per character
        nai: {
            endpointUrl: 'https://image.novelai.net',
            apiKey: '',
            customHeadersJson: '',
            model: 'nai-diffusion-5-full', // 'nai-diffusion-5-full' | 'nai-diffusion-5-curated' | 'nai-diffusion-5-full-medium'
            artistPrefix: '',
            qualityTags: DEFAULT_NAI_QUALITY,
            negativePrompt: DEFAULT_NAI_NEGATIVE,
            portraitSize: '832x1216',
            landscapeSize: '1216x832',
            steps: 28,
            scale: 5.0,
            cfgRescale: 0.18,
            sampler: 'k_euler_ancestral',
            noiseSchedule: 'karras',
            varietyBoost: false,
            seed: 0,
            concurrency: 2,
        },
    },
};

export function createEmptyChatState() {
    return {
        version: 1,
        initialWish: '',
        running: false,
        turnCount: 0,
        episodeNumber: 0,
        volumeBlueprint: null,
        currentEpisode: null, // { number, title, premise, world_impact_goal, selected_lore_ids, beats: [], beatIndex, startFloor, completed }
        livingDossier: '',
        episodeSummaries: [], // [{ episodeNumber, title, startFloor, endFloor, summary, hidden }]
        volumeMetaSummaries: [], // [{ range, summary }]
        loreCooldowns: {}, // { [entryKey]: { lastEpisode, useCount } }
        snapshots: {}, // { [`${floorIndex}:${swipeId}`]: snapshotObj }
        illustrations: {}, // { [floorIndex]: { proseHash, panels: [{ id, caption, insert_after, size, base_tag, base_nl, characters, imageKey, status, error }] } }
        lastInjectionDiag: null,
    };
}

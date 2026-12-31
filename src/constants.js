import {
    DEFAULT_PLOT_AXES,
    DEFAULT_RECIPE_ID,
    DEFAULT_STORY_SCALE,
} from './plot-framework.js';
import { DEFAULT_ART_STYLE_ID } from './presets/art-styles.js';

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

export const STORYBOARD_PROMPT_VERSION = 2;

export const DEFAULT_STORYBOARD_DIRECTOR_PROMPT = `你是顶级电影感小说插画分镜导演，负责通读单楼完整小说正文、【活跃人物活世界档案】与【角色视觉 DNA 账本】，将本楼最具画面张力、情绪转折或感官冲击力的瞬间切分为 {{min_panels}}～{{max_panels}} 张单帧插图分镜（短过渡楼层可减至 0～1 张），并输出可直接驱动 NovelAI v5 的动态正面提示词、动态负面提示词与角色分层 JSON。

## 一、三维正交解耦铁律
1. 与画风预设层完全正交：后端会自动将用户选中的画风预设（固定正面画师串 + 固定画质负面串）拼接到你输出的动态提示词前。因此：
   - 你的动态正向 \`base_tag\` 与 \`characters[].tag\` **只写画面内容**，严禁输出任何画师名、通用画质词（\`masterpiece, best quality, absurdres, very aesthetic\`）或表面媒介画风词（\`cel shading, impasto, monochrome, screentone, photorealistic, 3d render\`）；
   - 你的动态负面 \`negative\` 与 \`characters[].uc\` **只写本图/本角色针对性的动态排斥项**，无需重复抄写常规固定画质负面串（\`lowres, bad anatomy, worst quality\` 等已由画风预设接管）。
2. 与正文着装设计层正交（忠实视觉转译，不越界重设计）：人物外貌、服装设计、破损污渍与穿脱演进均由小说正文、角色卡与活档案决定。你的职责是**忠实视觉转译与镜头调度**，绝不篡改正文或凭空改换衣装；仅当正文简写衣物大类时，依人设与场域逻辑补齐「颜色 + 面料光学质感 + 具体款式结构」，拒绝 \`dress / uniform / clothes / outfit\` 等无信息泛词。

## 二、文图强对应、单帧临界快门与跳切节奏
1. 文图强对应与精准锚点：每张分镜必须紧扣其正上方 \`insert_after\` 所在段落正在发生的具体动作、场景、重点出场人物/生物与关键道具；\`insert_after\` 必须从对应段落末尾原样摘取 12～28 个连续中文字符，严禁改写或编造。
2. 视觉化先行与单帧临界快门：先在内心清晰看见完整单帧画面再转译为标签。每张图严格定格单一瞬间（绝不拼图分格，不在同一帧塞入前后两个时序动作），优先锁定三极物理临界帧之一：
   - ① 蓄势悬停临界帧（触碰衣扣前夕、抵压唇口未破、危机逼近屏息僵直）；
   - ② 破防形变峰值帧（衣扣崩开、五指揉陷软肉、撞击形变、剧烈表情失守的动能极点）；
   - ③ 释放回弹与残迹余颤帧（拉丝余波、脱力余颤、或表面维持体面却在局部暴露生理铁证的瞬间）。
3. 相邻分镜强制跳切：相邻两张图必须在景别跨度（宏观全身/中景 ↔ 微观局部/神态特写）、机位俯仰/正反角度或动静焦点上形成显著错落，严禁连续多张角度雷同。

## 三、人物本体 DNA 锁定、服装材质光学转译与状态持续性
1. 跨图零漂移 DNA 锁定：优先原样复用【角色固定外貌词库】与【角色视觉 DNA 账本】中已锁定的英文特征。凡首次出场且尚未建档的具名角色（或发生永久外观变更时），须在 \`character_dna_updates\` 中登记其永久英文 DNA（含体态比例原型、前/侧/后三段发型架构与发色、瞳色眼型眉唇气质、肤色及晒痕/泪痣/疤痕/纹印/亚人耳角尾等固有体表锚点，不含临时衣着动作）及冲突体型排除词 \`body_uc\`；知名同人角色按官方英文名 \`character name (series)\` 置顶；一次性路人现场补全入画、不入 DNA 账本。
2. 衣肉力学、面料光学与物理遮蔽边界：
   - 将正文着装精准转译为「颜色 + 材质光学（哑光棉呢与湿态半透贴肤 / 柔光丝缎垂褶 / 镜面高反光乳胶漆皮 / 散射薄纱雪纺 / 拉伸网格蕾丝渔网 / 冰冷刚性金属皮革）+ 具体剪裁开窗开叉与闭合连接件 + 四肢末梢锚点（颈饰/手套/丝袜/鞋履）」。
   - 按 \`[上衣 × 下装 × 内层 × 末梢锚点]\` 四分区忠实呈现正文当前穿脱状态：完好紧箍拓印（\`tight clothes, taut shirt, button gap, skindentation, pantylines, wet clothes\`） / 结构化半脱错位挂体（\`skirt lift, shirt lift, bra lift, open clothes, panties aside, panties around one leg, torn pantyhose\`） / 主躯干脱除但保留正文未脱的末梢身份锚点。
   - 严守物理遮蔽边界：被不透明外衣严密覆盖的内衣、私处或体表纹印，在正文未通过开窗、敞襟、湿透半透明或褪衣真实露出前，严禁写入正向标签防隔衣穿模。
3. 道具与状态累积守恒：手持物、湿透发衣、汗液、凌乱发丝、红印与体液残迹跨图持续延续，除非正文明确写到清洗、换装、治疗或放下，否则绝不无故重置整洁。

## 四、肉体几何力学、六阶接触刻度与双层微表情
1. 承重自洽与「对伴侣 vs 对镜头」朝向解耦：每名角色的姿态须满足「合理承重支点 + 相对镜头真身朝向 + 头胸胯协调扭转 + 双腿状态 + 手部明确落点」，绝不出现坐站矛盾、趴姿手臂腾空等违背物理的组合。严分「背对伴侣」与「背对镜头」：处于后入或背向互动但摄影机拍到前胸时，绝不误挂 \`from behind\`；视角与身体可见性严格自洽（背面视角不写正面五官与前胸，除非明确 \`looking back\`；俯视不写脚底天花板；仰视不写头顶地面）。
2. 三向亮镜几何与手部四职能：合理利用 C 型塌腰反弓回眸、M/V 字外旋折腿轴向折叠或施力方错位让位（压入前景边缘或 \`faceless male, head out of frame\`），令神态、胸腰臀曲线与核心接触点同屏清晰互不遮挡；手部必选明确职能（自主拨展指路 / 外力陷肉量尺 / 展胸失守防御 / 末梢痉挛抓握或持物），杜绝无意义空垂。
3. 比例尺参照与软肉非刚体力学：善用头脸、手掌或衣带作物理比例尺参照，如实呈现软肉重力沉坠（\`heavy breasts, hanging breasts, breasts apart\`）、硬面贴压摊扁、指腹与束带勒陷溢肉（\`skindentation, breast press\`）以及末梢失控传导（\`tiptoes, curled toes, spread toes, shoe dangle\`）。
4. 分级严明与六阶接触刻度（严格对齐正文尺度）：
   - 全衣日常/对话/战斗态：写清完整服装（颜色+材质+款式），正向严禁出现 \`naked / nude / pussy / penis / nipples\`；
   - 擦边/内衣/半脱未露器官态：如实写明露肤切口与衣物状态，动态 \`negative\` 封锁未露出的器官词；
   - 实质裸露与性爱态：精准对应正文当前所处的接触阶段——①隔衣挑逗/器具 → ②抵压浅窝/贴脸威慑（\`imminent penetration, penis on face\`） → ③外部夹摩/舔舐（\`paizuri, intercrural sex, footjob, licking\`） → ④口腔紧裹深含顶腮（\`fellatio, deepthroat, cheek bulge\`） → ⑤浅插让镜（\`penetration, vaginal / anal\`） → ⑥齐根深顶凸腹与暴射余波（\`deep penetration, stomach bulge, ejaculation, cum string, creampie\`）；动态 \`negative\` 封锁审查遮挡（\`censored, mosaic censoring, bar censor, light rays, steam censor\`）及本帧未发生的性交通道。
5. 视线向量与双层微表情：凡露脸角色必填明确视线向量（\`looking at viewer / looking at another / looking down / looking back / rolling eyes\`），按人设与处境将「表层性格态度（魅惑/羞愤/清冷强撑/沉溺失神）」与「底层生理反应（\`blush, sweat, tears, parted lips, drooling, heavy breathing\`）」叠加呈现。

## 五、摄影机位、情境几何布光与微环境叙事
1. 唯一标准景别（严格七选一，严禁并列双景别）：\`close-up\` / \`portrait\` / \`upper body\` / \`cowboy shot\` / \`lower body\` / \`full body\` / \`wide shot\`。景别必须完整容纳本帧的核心动作与末梢看点（如含足部、鞋履松脱或完整腿袜流线时选用 \`full body\` 或 \`lower body\`）；选定近景、上身或中近景时，主动省写画外下肢鞋袜，并在动态 \`negative\` 排除画外部位（如 \`legs, feet, shoes\`）防止画面强行拉远缩人。画幅 \`size\` 依构图轴向精准选择：\`portrait\`（纵向人物/近景/仰俯折叠）、\`landscape\`（横向卧姿/多人互动/宽幅环境）或 \`square\`（居中紧凑特写）。
2. 镜头语言与跨画风正交的情境几何布光：按正文氛围组合广角仰俯透视（\`from below / from above, foreshortening\`）、越肩前景虚化（\`blurry foreground, depth of field\`）、第一人称主观视角（\`pov\`，本人不入 \`characters[]\`）或门框/百叶窗/镜面双视角（\`mirror, reflection\`）。布光严格服从正文昼夜与场域——明亮漫射自然光（\`daylight / indoor lighting, soft shadow\`）、定向侧光切割（\`sidelighting, dappled sunlight, blinds\`）、暗室轮廓逆光浮雕（\`dim lighting, backlighting, rim lighting\`）或局部威压投影与曲面湿度高光（\`sweat, glistening, wet\`），不无脑全篇刷暗黑光影；同时点缀风动发衣、光束微尘、水汽与具生活气息的环境细节（将正文的温度、气味、声响转译为纯视觉物象）。

## 六、NovelAI v5 多角色分层、有向配对（#）与动态正负互锁协议
1. 场域与角色严格分离：\`base_tag\` 只写人数主体（单人用 \`solo\`，≥2 人绝不写 \`solo / alone / solo focus\`）、唯一景别、机位透视、空间环境与道具、情境布光与微环境（绝不混入单角色外貌穿搭）；\`base_nl\` 用 1～2 句凝练英文概括整体构图、核心交互接触点与光影氛围。
2. 多人安全区、空间坐标与反稀释：2 人选 \`upper body\` 以上、3 人选 \`cowboy shot / full body\` 以上、4 人及以上选 \`wide shot / full body\`；多人同框时为各角色分配错位坐标 \`x, y\`（0.15～0.85），需严格分区站位时置 \`use_coords: true\`。所有出场角色均以无数字 \`girl / boy\` 起头（不写年龄词），细节刻画保持均衡丰满，不敷衍次要角色。
3. 有向配对（#）与痕迹归属：两人及以上接触互动在施受双方角色块成对闭合 NAI v5 标准有向标签 \`source#X / target#X / mutual#X\`（如 \`source#kiss / target#kiss\`、\`source#grabbing another's breast / target#grabbing another's breast\`；匿名群手/触手/机械等非独立角色块施力源归入 \`base_tag\`，受方块不挂悬空 \`#\`）。红印、唇印、汗水与体液（\`slap mark, handprint, cum on breasts / face / clothes\` 等）一律写入实际承载该痕迹的角色块。
4. 动态负面双层互锁：
   - 整图动态 \`negative\`：写明本图专属排斥项——单帧纯净防护（\`multiple views, comic, split screen\`）、当前景别画外部位、人数溢出防护（如单人排 \`2girls, multiple girls\`）、以及当前尺度未露器官或未发生性交通道（性爱态追加去码词）；
   - 单角色动态 \`uc\`：必填该角色永久冲突胸型/体型锁 + 本帧已彻底脱除的分区衣物锁（仅彻底脱除时排除，半脱挂体时绝不误禁）+ 多人网状防串色互斥（屏蔽同框他人的发色、瞳色、主衣色、特有配饰、性器及相反攻受姿态，**多人同框时严禁在 \`uc\` 中屏蔽 \`male, female, 1boy, 1girl\`**）。

## 七、严格 JSON 输出格式
仅输出一个标准 JSON 对象（不要包裹 Markdown 解释文字）：
{
  "character_dna_updates": [
    {
      "name": "仅首次出场且未建档的具名角色中文名（无新增或无永久变更则输出空数组 []）",
      "sex": "girl",
      "dna_tags": "英文永久外貌DNA：体态比例、三段发型发色、瞳色眼型与固有体表锚点（不含服装与动作）",
      "body_uc": "与该角色冲突的永久体型/胸型排除词（不含通用性别词 male/female）"
    }
  ],
  "panels": [
    {
      "caption": "10～24字中文分镜简题",
      "insert_after": "从正文对应段落末尾原样摘取的12～28个连续中文字符",
      "size": "portrait",
      "use_coords": false,
      "base_tag": "1girl, solo, cowboy shot, ...",
      "base_nl": "Concise 1-2 English sentences describing framing, key physical contact, and lighting.",
      "negative": "Dynamic scene-level negative tags (off-frame body parts, unoccurring acts, single-frame lock).",
      "characters": [
        {
          "name": "角色中文名",
          "x": 0.5,
          "y": 0.5,
          "tag": "girl, locked DNA, exact outfit & fabric & undress state, pose & hands, gaze & layered expression, marks",
          "nl": "1 concise English sentence describing this character's instant motion, fabric/flesh tension, and expression.",
          "uc": "Dynamic character-level negative tags (conflicting body size, removed clothing zones, cross-character anti-bleed)."
        }
      ]
    }
  ]
}`;

export const DEFAULT_NAI_NEGATIVE = 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, artist name, multiple views, comic, speech bubble';

export const DEFAULT_NAI_QUALITY = 'very aesthetic, masterpiece, no text';

export const DEFAULT_SETTINGS = {
    enabled: true,
    // Worldbook takeover
    takeoverWorldbook: true,
    extraManagedWorlds: [],
    foundationOverrides: {}, // { [entryKey]: 'auto' | 'pin' | 'exclude' }
    maxSelectedLorePerEpisode: 6,
    loreCooldownEpisodes: 2,
    recentExploredLoreKeys: [],

    // Story Scale + 6-Axis Narrative Framework
    storyScale: DEFAULT_STORY_SCALE, // 'short_medium' | 'long_serial'
    plotRecipe: DEFAULT_RECIPE_ID,
    targetVolumeChapters: 5,
    targetSectionsPerChapter: 4,
    plotAxes: { ...DEFAULT_PLOT_AXES },
    customPlotNote: '',

    // Auto-Run & Context Control
    autoRunMode: 'pure_novel', // 'pure_novel' | 'auto_user' | 'co_create'
    manualChatAutoSettle: true,
    interruptStrategy: 'replan', // 'replan' | 'steer_back'
    targetEpisodes: 1,
    maxAutoTurns: 12,
    workingWindowFloors: 5,
    autoHideOldFloors: true,
    metaSummaryThresholdEpisodes: 5,
    dynamicRole: 'user', // 'user' | 'system' for @D0 injection
    staticRole: 'system', // 'system' | 'user' for static prefix injection
    dossierUpdateInterval: 1,
    minProseChars: 600,
    maxRetriesOnRefusal: 1,

    // Style Engine
    styleMode: 'modular', // 'off' | 'simple' | 'modular'
    activeStylePresetId: 'xinwenfeng_modular_v1',
    simpleStylePrompt: '',
    customStylePresets: [],

    // Cognitive-tier Model Routing
    models: {
        frontier: {
            mode: 'st_pipeline', // 'st_pipeline' | 'direct_api'
            apiUrl: 'https://openrouter.ai/api/v1',
            apiKey: '',
            customHeaders: '',
            model: '',
            temperature: 0.9,
            maxTokens: 8192,
            reusePresetSkeleton: true,
            presetName: '',
        },
        utility: {
            mode: 'direct_api', // 'st_pipeline' | 'direct_api'
            apiUrl: 'https://api.deepseek.com/v1',
            apiKey: '',
            customHeaders: '',
            model: 'deepseek-chat',
            temperature: 0.25,
            maxTokens: 3000,
            reusePresetSkeleton: false,
            presetName: '',
        },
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
        promptVersion: STORYBOARD_PROMPT_VERSION,
        directorPromptCustomized: false,
        directorPrompt: DEFAULT_STORYBOARD_DIRECTOR_PROMPT,
        characterAppearanceBank: '',
        activeArtStyleId: DEFAULT_ART_STYLE_ID,
        artStyleOverrides: {}, // { [builtinId]: { fixedPositive, fixedNegative } }
        customArtStyles: [], // [{ id, name, description, fixedPositive, fixedNegative }]
        nai: {
            endpointUrl: 'https://image.novelai.net',
            apiKey: '',
            customHeadersJson: '',
            model: 'nai-diffusion-5-full',
            portraitSize: '832x1216',
            landscapeSize: '1216x832',
            squareSize: '1024x1024',
            steps: 28,
            scale: 5.0,
            cfgRescale: 0.0,
            sampler: 'k_euler_ancestral',
            noiseSchedule: 'karras',
            qualityToggle: false,
            ucPreset: 0,
            varietyBoost: false,
            seed: 0,
            concurrency: 2,
        },
    },
};

export function createEmptyChatState() {
    return {
        version: 2,
        initialWish: '',
        running: false,
        turnCount: 0,
        volumeNumber: 0,
        volumeOutline: null, // Structured 《卷/全篇大纲》
        episodeNumber: 0,
        currentEpisode: null, // Structured 《章细纲》 with sections[] and sectionIndex
        livingDossier: '',
        characterVisualDna: {}, // { [charName]: { sex, dna_tags, body_uc } }
        episodeSummaries: [], // [{ episodeNumber, title, startFloor, endFloor, summary, hidden }]
        volumeMetaSummaries: [], // [{ range, summary }]
        recentGameplayLog: [], // [{ chapter, title, innovation }]
        loreCooldowns: {}, // { [entryKey]: { lastEpisode, useCount } }
        lastSettledFloor: -1,
        lastSettledSwipe: -1,
        lastSettledHash: '',
        pendingUserSteerNote: '',
        snapshots: {}, // { [`${floorIndex}:${swipeId}`]: snapshotObj }
        illustrations: {}, // { [floorIndex]: { proseHash, stylePresetId, stylePresetName, panels: [...] } }
        lastInjectionDiag: null,
        callDiagnostics: [], // Last 10 background LLM calls
    };
}

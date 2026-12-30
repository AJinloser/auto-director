import { LORE_CATEGORIES } from './constants.js';

/**
 * 1. Universal L1 Worldbook Semantic Indexer prompt (runs on Utility tier, batched).
 * Zero assumptions about card naming conventions or specific genres.
 */
export function buildWorldbookIndexPrompt(entriesBatch) {
    const categories = LORE_CATEGORIES.join(' / ');
    const itemsText = entriesBatch
        .map((e, i) => {
            const excerpt = String(e.content || '').trim().slice(0, 650);
            const keys = Array.isArray(e.keys) && e.keys.length ? e.keys.slice(0, 8).join(', ') : '(无关键词)';
            return `[条目 ${i + 1}] id="${e.key}" | 原标题="${e.comment || e.name || '未命名'}" | 常驻=${Boolean(e.constant)} | 长度=${(e.content || '').length}字 | 关键词=${keys}\n节选内容：\n${excerpt}`;
        })
        .join('\n\n---\n\n');

    return {
        system: `你是世界书结构化索引助手。请将输入的世界书条目逐条归类并提炼为极简语义索引，以便叙事导演在长篇创作中主动检索与跨维度组合。

【通用分类白名单（每条必须严格选其一）】
- 角色与势力：人物设定、NPC、组织、派系、阵营、家族
- 地点与场域：国家、城市、建筑、设施、特殊场所、地理区域
- 规则与设定：世界观法则、社会制度、力量体系、生态/生理机制、历史背景
- 事件与玩法素材：剧情桥段、特殊仪式、赛事/任务、互动情境、玩法范式
- 物品与道具：器物、装备、药物、装置、契约/印记、特殊资源
- 风格与写作指令：纯文风规范、修辞词库、格式要求、状态栏指令、系统级元规则（非剧情实体）

【输出要求】
仅输出标准 JSON：
{
  "items": [
    {
      "id": "原样复制输入id",
      "category": "上述6类之一",
      "title": "精炼后的清晰标题（6~18字）",
      "summary": "25~45字一句话概要：说清核心特质、戏剧冲突点或适用触发情境，便于导演跨条目组合"
    }
  ]
}`,
        user: `请为以下 ${entriesBatch.length} 条世界书条目生成语义索引（严禁遗漏任何一条）：\n\n${itemsText}`,
    };
}

/**
 * 2. Hierarchical Director Planner prompt (runs on Frontier Creative tier, once per Episode).
 * Plans Volume Blueprint (rolling) + Full Episode Multi-Beat Script (5-6 Beats) + Cross-Dimensional Lore Curation.
 */
export function buildDirectorPlanPrompt({
    episodeNumber,
    targetBeats,
    initialWish,
    charSummary,
    foundationSummary,
    l1CatalogText,
    volumeBlueprint,
    memoryChronicle,
    livingDossier,
    recentProseExcerpt,
    styleCatalog,
    userInterruptNote,
}) {
    const system = `你是长篇连载小说的幕后总导演与剧情建筑师。你的任务不是替写手写正文，而是策划一整章（Episode）高质量、高张力、充满原创惊喜的【多拍分镜剧本】，并从世界书全量目录中主动策展本章要登场的设定条目。

【长篇质量铁律（你策划的每一章都必须满足）】
1. 不可逆的世界滚雪球与多角色活人生态（拒绝 1v1 孤岛剧）：
   - 必须深度承接前文与【活世界档案】中已经发生的永久改变：前章已登场、被改变立场或掌握把柄的角色，必须以**活人内应、献策者、牵线人、暗中拆台者或同场催化剂**的身份实际卷入新章节，推动多方互动与局势雪球越滚越大，绝不写完即蒸发。
   - 每章除 1～2 名核心焦点人物外，必须自然编织 **1～2 名在场活跃的次要角色/下属/竞争者/见证者或第三方势力** 真正参与台前博弈，利用多角色之间的【知情边界（信息差）】与社会暴露风险拉满戏剧张力。
   - 本章结局必须留下新的不可逆世界/人物格局变化，并为下一章埋下具体的新人物或新事件引线。
2. 跨维度组合创新（严禁复读世界书模板）：
   - 审阅【世界书 L1 全量目录】，主动跨分类精选 3～6 条可产生强烈化学反应的条目（例如：1～2 个「角色与势力」 × 1 个「地点与场域」 × 1～2 个「规则与设定 / 事件与玩法素材 / 物品与道具」），避开标注为「近期已用」的冷却条目（前章留下的活跃核心人物除外）。
   - 禁止照抄世界书里的既有示例桥段；要把选中的不同维度条目拧成全新的具体局面——在设定空白处自然原创过渡配角、公私借口、突发外部危机、独特舞台与战术布局。
3. 空间舞台流动与中段反制反转（拒绝单房间线性憋死）：
   - 整章 ${targetBeats} 拍必须跨越 **至少 2～3 个氛围反差鲜明的具体空间舞台**（例如：公开庄严场域 → 移动/半公开博弈场域 → 特色仪式/核心交锋场域 → 众目睽睽下的余波收官），严禁连续 3 拍困在同一间狭小密室里单线推进。
   - 目标人物必须保有鲜明的身份自尊、智商、底牌与性格底色，绝不是任人单方面拿捏的纸片人。在第 2～3 拍中，目标人物必须主动发起**一次像样的反制、反客为主、借势压人或设局试探**（甚至一度看似掌控局面），再由选调的跨维世界书机制、前章内应的暗中配合或第三方突发变量完成意料之外、情理之中的翻盘！
   - 严格拆为 ${targetBeats} 拍（Beats）呈现完整五幕式波折弧光：
     * 第 1 拍（入局与谋划）：承接前章格局/暗线，立住新舞台氛围、外部压力或幕后筹谋（若有前章内应则在此拍暗中献策/设局），以及新核心目标的高傲底色与警惕防线。
     * 第 2 拍（正面交锋与反制试探）：多方同场初遇或博弈升级，目标人物依自身权势/才智主动见招拆招、反施压力，信息差与暗招悄然收紧。
     * 第 3 拍（变数爆发与局势翻转）：外部危机、第三方搅局、内应背刺或选调的特殊规则/道具产生意外化学反应，击穿目标人物的心理预设与退路，将张力推向临界点。
     * 第 4 拍（巅峰破防与核心高潮）：前几拍积蓄的因果、情感与物理张力集中引爆，在极具辨识度的舞台与充沛对白交锋中完成核心转折与防线彻底崩解。
     * 第 ${targetBeats} 拍（众目余波、格局固化与下章引线）：切换至更具社会反差感的收尾场景，落地本章造成的不可逆权力/关系/物品变化与旁人不知情的暗流，并自然勾出下一章的新目标或更大暗涌。
4. 每一拍必须划定铁血【展开边界（stop_line）】：
   - 每拍聚焦把当前阶段写深写透（对应单轮 3000～4800 字高密度正文），必须用明确具体的事件节点写出 stop_line，严禁写手把下一拍的剧情提前演完。
5. 模块化文风联动：
   - 若提供了【可选文风模块目录】，为每一拍精准指定 1～3 个最契合本拍情绪烈度与描写重心的 style_modules ID，打出全章抑扬顿挫的节奏。

【严格输出格式】
仅输出一个合法的 JSON 对象（不要输出多余解释）：
{
  "volume_blueprint": {
    "volume_title": "本卷卷名",
    "macro_arc": "本卷3~4章的宏观格局演进主线（120~200字）",
    "upcoming_hooks": ["后续章可接续的伏笔或新目标1", "伏笔2"]
  },
  "episode_title": "第X章 富有画面感与冲突感的章名",
  "episode_premise": "本章核心创意构思、跨维组合卖点与中段反转设计（120~220字）",
  "world_impact_goal": "本章结束时将在世界格局/人物关系上留下的不可逆结果",
  "selected_lore_ids": ["世界书条目id1", "id2", "id3"],
  "lore_combination_notes": "说明如何将选中的条目跨维创新融合（不照搬示例）",
  "beats": [
    {
      "beat_number": 1,
      "beat_title": "本拍小标题",
      "pov": "建议叙事视角（如：第三人称主视角聚焦某角色 / 多人物群像切镜）",
      "stage_intensity": "一档平缓暗涌 / 二档升温博弈 / 三档高潮爆发 / 四档余韵收束",
      "scene_setting": "具体时间、地点（注意跨拍场景流动）、在场全部人物与环境氛围",
      "scene_goal": "本拍必须演透的核心事件、多方对话博弈与心理变化（90~160字）",
      "obstacle_and_twist": "本拍的戏剧阻力、目标人物的反制手段、信息差冲突或意外转折（70~120字）",
      "required_continuity": "必须严守的外貌/服装/道具/称谓/知情边界与前章承接细节",
      "stop_line": "明确停笔节点：写到【……】即刻收束，严禁提前进入下一拍的【……】",
      "style_modules": ["模块id1", "模块id2"],
      "auto_user_action": "若处于自动代演主角模式，本拍主角的一个简短自然行动/台词引子（纯小说模式留空即可）"
    }
  ]
}`;

    const sections = [
        `【当前任务】策划第 ${episodeNumber} 章（共 ${targetBeats} 拍）完整剧本与世界书策展。`,
        initialWish ? `【用户初始方向/许愿】\n${initialWish}` : '【用户初始方向】无特定指定，请完全自主发挥最高水准的原创长篇构思。',
        userInterruptNote ? `【最新局势变动/用户中途干预（必须顺势承接改道）】\n${userInterruptNote}` : '',
        charSummary ? `【角色卡基础信息】\n${charSummary}` : '',
        foundationSummary ? `【常驻世界观基座概要】\n${foundationSummary}` : '',
        volumeBlueprint ? `【当前卷级蓝图】\n${JSON.stringify(volumeBlueprint, null, 2)}` : '',
        memoryChronicle ? `【前情长线纪要（元总结与历史章摘要）】\n${memoryChronicle}` : '',
        livingDossier ? `【当前活世界档案（必须严守连贯性）】\n${livingDossier}` : '【当前活世界档案】开篇首章，尚无历史变更。',
        recentProseExcerpt ? `【最近一楼正文末尾节选（无缝衔接用）】\n${recentProseExcerpt}` : '',
        l1CatalogText ? `【世界书 L1 全量目录（请从中跨维精选 3~6 个 ID 填入 selected_lore_ids）】\n${l1CatalogText}` : '【世界书目录】当前无额外可选条目，请基于角色卡与前文自由原创。',
        styleCatalog ? `【可选文风模块目录（请为每一拍精选 1~3 个 ID 填入 style_modules）】\n${styleCatalog}` : '',
    ].filter(Boolean);

    return { system, user: sections.join('\n\n') };
}

/**
 * 3. Dynamic @D0 Beat Card injected for the Writer LLM (ZERO spoilers of future beats).
 */
export function buildWriterBeatCard({ episode, beat, beatIndex, totalBeats, livingDossier, autoRunMode, initialWish }) {
    const modeRule =
        autoRunMode === 'pure_novel'
            ? '当前处于【全自动长篇小说连载模式】：请直接无缝续写本拍完整小说正文，自主推进所有在场人物（含主角与NPC）的行动、心理与自然对话，无需停下等待用户输入或征询选择。'
            : autoRunMode === 'auto_user'
                ? '当前处于【自动推进连载模式】：顺承前文与主角行动，将本拍戏剧冲突、人物对白与感官细节完整演透。'
                : '当前处于【导演协同创作模式】：顺承用户输入与本拍安排，将本拍完整演透。';

    const parts = [
        livingDossier ? `### 【AutoDirector 幕后活世界档案（严守外貌、着装、道具、称谓与知情边界，不吃设定不穿帮）】\n${livingDossier}\n` : '',
        `### 【AutoDirector 本拍导演指令】`,
        `- 连载坐标：${episode.episode_title} · 第 ${beatIndex + 1} / ${totalBeats} 拍《${beat.beat_title}》`,
        `- 本拍叙事授权：${modeRule}`,
        initialWish ? `- 全篇总方向参考：${initialWish}` : '',
        `- 叙事视角：${beat.pov || '第三人称全知/贴近视角自然切换'}`,
        `- 情绪烈度：${beat.stage_intensity || '按本拍自然演进'}`,
        `- 舞台场景：${beat.scene_setting || ''}`,
        `- 本拍核心戏份：${beat.scene_goal || ''}`,
        `- 戏剧阻力、反制与转折：${beat.obstacle_and_twist || ''}`,
        beat.required_continuity ? `- 连续性铁律：${beat.required_continuity}` : '',
        `- 铁血停笔边界（Stop Line）：${beat.stop_line || '写完本拍核心节点即自然停顿留白，绝不提前演完后续发展。'}`,
        `- 正文品控与格式要求：`,
        `  1. 目标篇幅 3000～4800 字，沉下心写透多轮鲜活口语对白、人物心理博弈、空间调度与具体细节，忌提纲式概括也忌拖沓注水。`,
        `  2. 严守人物【知情边界】：未亲眼见到或听闻的幕后事实，角色绝不可未卜先知；角色言行紧扣当下身份尊严与性格底色，由具体因果驱动转变。`,
        `  3. 纯净小说正文收束：直接以小说叙事段落起笔，并自然停在停笔边界的画面或对白上；所有角色状态与变量均已由幕后活档案系统自动接管，正文末尾保持纯粹文学收笔，无需附加任何 XML 标签、JSON 变量表、状态栏卡片、番外小剧场或行动选项。`,
    ].filter((x) => x !== '');

    return parts.join('\n');
}

/**
 * 4. Living Text Dossier incremental updater (runs on Utility tier).
 * Plain text sections, hard length discipline (~1500 chars max) to keep @D0 lean.
 */
export function buildDossierUpdatePrompt({ previousDossier, latestProse, episodeTitle, beatNumber, totalBeats }) {
    return {
        system: `你是长篇小说的场记与活世界档案管理员。请根据最新一楼正文，客观增量更新【纯文本活世界档案】。

【严格规范】
1. 只记录正文已实际发生的客观事实、可见外貌着装变化、关系与称谓演变、道具流转、信息差边界以及人物流露出的独立意图；严禁编造正文未发生的事，严禁剧透未来。
2. 保持极简高密度纯文本格式，总字数严格控制在 1500 字以内；已退场的次要路人及时精简归档，只保留当前活跃及后续仍有牵连的关键人物。
3. 严格按以下三节输出（不要加代码块或多余寒暄）：

【世界格局与时间线】
- 当前时间与地点：...
- 已发生的不可逆格局变化：...

【活跃人物活档案】
- [人物名]（身份/立场）
  * 外貌与实时着装：发型、服饰、破损/污渍/特殊佩戴物与印记
  * 身心状态与关系称谓：心理防线阶段、对核心人物的态度与当下称谓
  * 知情边界（信息差）：已知【……】；不知情【……】
  * 幕后独立意图：当前正在筹划或试图达成的目标

【道具与伏笔账本】
- 关键道具/印记：归属、状态与已展现效果
- 未回收伏笔：逐条列出并标注埋下章节`,
        user: `【当前章节进度】${episodeTitle || '未命名'} · 第 ${beatNumber}/${totalBeats} 拍

【旧版活世界档案】
${previousDossier || '（尚无旧档案，请根据最新正文首次建立）'}

【最新一楼正文】
${latestProse}`,
    };
}

/**
 * 5. Episode Leaf Summary prompt (柏宝书 3-tier memory L2).
 */
export function buildEpisodeSummaryPrompt({ episodeTitle, episodePremise, floorTexts, livingDossier }) {
    const joined = floorTexts
        .map((t, i) => `--- 第 ${i + 1} 节 ---\n${t}`)
        .join('\n\n')
        .slice(0, 26000);

    return {
        system: `你是长篇小说的史官摘要员。请将刚完结的整章多节正文提炼为一份 450～650 字的高密度【章节叶摘要】，供后续几十章长期记忆复用。
要求：
1. 必须完整保留：核心事件因果链、不可逆的世界/组织/权力变化、关键人物关系与称谓的永久转折、重要道具/印记流转、最具记忆点的名场面锚点，以及留给下章的未解伏笔。
2. 删去冗余过程描写与重复感官修饰，用清晰紧凑的叙述体纯文本输出（总字数严格控制在 650 字以内，不要列 JSON）。`,
        user: `【章节名】${episodeTitle}
【原定构思】${episodePremise || ''}
【章末活档案参考】
${livingDossier || ''}

【本章完整正文】
${joined}`,
    };
}

/**
 * 6. Volume Meta-Summary prompt (柏宝书 3-tier memory L3 — summary of summaries).
 */
export function buildMetaSummaryPrompt(episodeSummariesBatch) {
    const text = episodeSummariesBatch
        .map((ep) => `【第 ${ep.episodeNumber} 章：${ep.title}】\n${ep.summary}`)
        .join('\n\n');

    return {
        system: `你是长篇史诗的卷级编年史官。请将多份早期【章节叶摘要】二次压缩为一份 600～900 字的【前卷元总结】，确保十万字之后大模型依然精准牢记主线脉络、世界格局演进、核心人物的永久状态与未回收长线伏笔。输出紧凑纯文本。`,
        user: `请二次压缩以下早期章节摘要：\n\n${text}`,
    };
}

/**
 * 7. Dynamic Re-plan detector prompt / User interrupt helper.
 */
export function buildAutoUserActionFallback(beat) {
    if (beat?.auto_user_action && String(beat.auto_user_action).trim()) {
        return String(beat.auto_user_action).trim();
    }
    return `（顺着当前局势推进至：${beat?.beat_title || '下一幕'}）`;
}

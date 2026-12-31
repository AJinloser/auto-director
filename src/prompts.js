import { LORE_CATEGORIES } from './constants.js';
import { enforceSectionBudget } from './text-utils.js';

/**
 * 1. Universal L1 Worldbook Semantic Indexer prompt (Utility tier, batched).
 */
export function buildWorldbookIndexPrompt(entriesBatch) {
    const itemsText = entriesBatch
        .map((e, i) => {
            const excerpt = String(e.content || '').trim().slice(0, 650);
            const keys = Array.isArray(e.keys) && e.keys.length ? e.keys.slice(0, 8).join(', ') : '(无关键词)';
            return `[条目 ${i + 1}] id="${e.key}" | 原标题="${e.comment || e.name || '未命名'}" | 常驻=${Boolean(e.constant)} | 长度=${(e.content || '').length}字 | 关键词=${keys}\n节选内容：\n${excerpt}`;
        })
        .join('\n\n---\n\n');

    return {
        system: `你是世界书结构化索引助手。请将输入的世界书条目逐条归类并提炼为极简语义索引，以便叙事导演在创作中主动检索与跨维度组合。

【通用分类白名单（每条必须严格选其一）】
- ${LORE_CATEGORIES[0]}：人物设定、NPC、组织、派系、阵营、家族
- ${LORE_CATEGORIES[1]}：国家、城市、建筑、设施、特殊场所、地理区域
- ${LORE_CATEGORIES[2]}：世界观法则、社会制度、力量体系、生态/生理机制、历史背景
- ${LORE_CATEGORIES[3]}：剧情桥段、特殊仪式、赛事/任务、互动情境、玩法范式
- ${LORE_CATEGORIES[4]}：器物、装备、药物、装置、契约/印记、特殊资源
- ${LORE_CATEGORIES[5]}：纯文风规范、修辞词库、格式要求、状态栏指令、系统级元规则（非剧情实体）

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
 * 2. Level-1 Planner: 《卷 / 全篇大纲》 (Frontier Creative tier, once per Volume or Full Short-Medium Story).
 * Top-down structural planning: Macro architecture, Worldbook curation anchor, Cast arcs, Chapter roadmap with carryover leverage.
 */
export function buildVolumeOutlinePrompt({
    volumeNumber,
    startChapterNumber,
    framework,
    initialWish,
    charSummary,
    userPersonaSummary,
    foundationSummary,
    explorationSpotlightText,
    l1CatalogText,
    previousVolumeOutline,
    memoryChronicle,
    livingDossier,
    userInterruptNote,
}) {
    const scaleId = framework.scale.id;
    const totalChapters = framework.targetChapters;
    const isShort = scaleId === 'short_medium';
    const endChapterNumber = startChapterNumber + totalChapters - 1;

    const system = `你是叙事总导演与结构建筑师。你现在的职责是完成第一层级规划——撰写规整的【${isShort ? '全篇总大纲' : `第 ${volumeNumber} 卷大纲`}】（覆盖第 ${startChapterNumber}～${endChapterNumber} 章，共 ${totalChapters} 章），确立全篇/本卷的宏观骨架、世界书选材主轴、人物弧光、跨章防线纵深梯度与因果路线图。

【自顶向下的卷级规划原则】
1. 架构服从体量与六维坐标：严格依照下方给出的【篇幅体量】与【六维剧情规划坐标】构筑全篇骨架、对抗机制、节奏曲线、视角参照系、人物理智残留态与情绪基调。六个维度须严守各自边界并彼此咬合——选择强对抗或中对抗时，必须落脚于真实的智谋周旋、筹码博弈与非对称破局，不借万能体制开关跳过对抗；选择弱对抗时，须基于内在心理松动与双向共谋推进，不依赖外部强迫胁迫。
2. 广域探索原设并实现机制级玩法创新：通览【世界书 L1 全量目录】的全部地域、势力、身份原型、场域与机制条目，主动发掘与当前六维组合最富化学反应的舞台与人物群体。若下方提供了【本轮随机探索聚焦池】且用户未指定特定地区或角色，请优先从中选定本卷的主舞台、核心阵营或核心机制种子，再从全量目录中自由配齐与之逻辑呼应的配套人物、道具与规则，确保每次新开篇都探索截然不同的世界切片而非坍塌至惯性单一模板。在 world_extension_direction 中阐明如何将所选人物的能力体系/职业职能与场域/规则/道具深度化合，衍生出具备阶段流程、反馈条件或代价后果的原创互动机制，而非静态词条的简单拼贴。
3. 人物弧光与配角主体性：在 cast_arcs 中为全部核心角色与关键对照/接力角色建立清晰的起点、中段转折与终态轨迹。所有重要角色（含对照锚点与次要配角）均须具备独立意志、专业思维与主动行动线，以真实的判断、怀疑、反制或抉择实质性地搅动局势。
4. 防线纵深梯度与跨章因果杠杆：chapter_roadmap 中每一章都须标明 progression_tier（本章防线与烈度刻度定位），按所选节奏曲线统筹分配整卷的纵深梯度，确保阶梯递进或波浪拉锯类结构留足跨章递进余量而不提前透支终局烈度；同时通过 carryover_leverage 阐明本章产出的关系位移、权力筹码、信息差、内应渠道或生态锚点如何转化为下一章的推进支点。
5. 职责边界纯粹：本层级专注宏观剧情与结构编排，不在大纲中撰写具体文风修辞指导或琐碎逐段描写。

【当前体量与六维坐标】
${framework.volumeDirectiveBlock}

【世界书卷级选材提示】
${framework.loreHint}

【严格输出格式】
仅输出一个合法的 JSON 对象（不要输出多余解释）：
{
  "scale_mode": "${scaleId}",
  "volume_title": "富有叙事张力与本篇气质的${isShort ? '篇名' : '卷名'}",
  "core_premise": "核心故事主轴、主要戏剧张力源、玩法底盘与整体情绪定调（120~200字）",
  "lore_anchor_plan": {
    "focus_lore_ids": ["从L1目录中精准挑选的本卷核心条目ID（4~10条，跨分类覆盖舞台/人物/规则/机制）"],
    "world_extension_direction": "阐明所选人物能力体系、场域制度与规则道具如何机制级化合，延展出具备流程与代价反馈的原创玩法生态（100~180字）"
  },
  "cast_arcs": [
    {
      "name": "核心角色名（含拥有独立行动线的对照锚点或接力角色）",
      "role_in_arc": "在本卷承担的叙事职能",
      "start_to_end_arc": "开局姿态与筹码 → 中段核心转折与主动抉择 → 本卷终态落点（50~100字）"
    }
  ],
  "chapter_roadmap": [
    {
      "chapter_number": ${startChapterNumber},
      "stage": "本卷中的结构阶段定位",
      "progression_tier": "本章在全卷纵深梯度中的防线突破与互动烈度刻度（与所选节奏曲线严格对齐）",
      "mission": "本章核心事件、关键出场人物、核心玩法/博弈看点与格局变化（70~120字）",
      "carryover_leverage": "本章产出并传递给下一章的关键筹码、信息差、关系位移或生态锚点（终章则写收束落点）"
    }
  ],
  "ending_and_hooks": "${isShort ? '清晰写明全篇闭环结局、核心伏笔回收与终局余韵' : '清晰写明本卷大高潮落点、阶段性格局定型与留给下一卷的长线引线'}"
}`;

    const userPrompt = enforceSectionBudget([
        { priority: 0, text: `【当前任务】规划${isShort ? '完整中短篇总大纲' : `第 ${volumeNumber} 卷大纲`}（共 ${totalChapters} 章，章节号自第 ${startChapterNumber} 章至第 ${endChapterNumber} 章）。` },
        { priority: 0, text: initialWish ? `【用户初始方向 / 许愿】\n${initialWish}` : '【用户初始方向】无额外指定，请完全依托世界书底色与六维坐标自主发挥最高水准的原创架构。' },
        { priority: 0, text: userInterruptNote ? `【用户中途全局调整指令】\n${userInterruptNote}` : '' },
        { priority: 1, minChars: 400, text: userPersonaSummary ? `【主角设定（User Persona）】\n${userPersonaSummary}` : '' },
        { priority: 1, minChars: 600, text: charSummary ? `【角色卡基础设定】\n${charSummary}` : '' },
        { priority: 2, minChars: 800, text: foundationSummary ? `【常驻世界观基座】\n${foundationSummary}` : '' },
        { priority: 3, minChars: 600, text: previousVolumeOutline ? `【上一卷大纲参考（跨卷衔接）】\n${JSON.stringify(previousVolumeOutline, null, 2)}` : '' },
        { priority: 2, minChars: 600, keepTail: true, text: memoryChronicle ? `【前情长线纪要（元总结与历史章摘要）】\n${memoryChronicle}` : '' },
        { priority: 0, text: livingDossier ? `【当前活世界档案】\n${livingDossier}` : '【当前活世界档案】全新开篇，尚无历史记录。' },
        { priority: 1, minChars: 600, text: explorationSpotlightText ? `【本轮随机探索聚焦池（无指定方向时请优先从中选取核心主舞台/人物/机制种子，再从下方全量目录配齐关联条目）】\n${explorationSpotlightText}` : '' },
        { priority: 2, minChars: 1800, text: l1CatalogText ? `【世界书 L1 全量目录（完整条目库，供配套组合与精准检索）】\n${l1CatalogText}` : '【世界书目录】当前无额外可选条目，请基于角色卡与前文自由构建。' },
    ], 32000);

    return { system, user: userPrompt };
}

/**
 * 3. Level-2 Planner: 《章细纲》 (Frontier Creative tier, once per Chapter).
 * Curates 3~maxLore Worldbook entries, designs cross-dimensional fusion & original gameplay mechanics,
 * designs tension/information asymmetry, splits the chapter into clean narrative sections, and links Style Engine modules.
 */
export function buildChapterOutlinePrompt({
    chapterNumber,
    targetSections,
    maxSelectedLore,
    framework,
    volumeOutline,
    roadmapEntry,
    previousChapterHook,
    recentGameplayLog,
    initialWish,
    charSummary,
    userPersonaSummary,
    foundationSummary,
    l1CatalogText,
    memoryChronicle,
    livingDossier,
    recentProseExcerpt,
    styleCatalog,
    userInterruptNote,
}) {
    const hasModularStyle = Boolean(styleCatalog && styleCatalog.trim());

    const system = `你是叙事执行导演。你现在的职责是承接已定稿的【卷/全篇大纲】，完成第二层级规划——撰写第 ${chapterNumber} 章的规整【章细纲】（共切分为 ${targetSections} 节，每节对应一轮约 3000～4800 字的完整正文），并同步完成本章的世界书精准选调、玩法创意扩展与文风模块选配。

【自顶向下的章级规划原则】
1. 精准落地卷纲刻度并严守连续性：扎实完成本卷路线图赋予第 ${chapterNumber} 章的 mission、progression_tier（严格遵守本章在全卷纵深中的防线推进刻度，不越阶透支后续章节的爆发余量）与前章杠杆承接；所有人物的外貌着装、称谓关系、道具归属、心防状态与知情边界严格与【活世界档案】及前情记忆咬合。
2. 主动策展世界书并实现机制级玩法创新：从【世界书 L1 全量目录】中跨分类精准选调 3～${maxSelectedLore} 条最契合本章的条目 ID（既承接卷级核心主线条目，也主动从全量目录引入新鲜场域、规则、道具或配角；避开无剧情延续必要的冷却条目）。在 lore_fusion_and_innovation 中将所选角色的固有能力体系、职业职责与场域/规则条目深度化合，原创推演出具有明确运作步骤、条件反馈或代价后果的专属玩法机制，超越对静态词条的简单复读与套壳。
3. 先立戏剧引擎与实时信息矩阵，再切分章节段落：在 tension_and_contrast_design 中明确本章真正的戏剧张力来源——包括严格遵循所选对抗机制的双向筹码与动态反制、各方人物的实时知情矩阵（谁知情、谁伪装、谁在追查或误判），以及表层正经事务与暗面机制并行时的同步错位，赋予对照人物和次要角色真实的行动力与群像存在感。
4. 规整分节、节奏起伏与跨场换装：将全章切分为 ${targetSections} 个结构清晰、空间舞台与气压张力有致的叙事节（在各节间自然拉开蓄压铺垫、博弈拉锯、峰值引爆与余波对照的起伏，避免节节同频拉满或滞留单一封闭空间）。每节在 plot_content 中写透承上启下的具体事件、核心互动与玩法展开、心理或局势转折及本节自然收尾画面；若跨日或切换重大场域（如从夜宴转入次日公干/居家/外勤），在 continuity_notes 中明确角色是否换装及对应着装定位，并顺势照应活档案中临近到期的态势时钟或退居幕后人物的返场/远端渗入。
5. 职责纯粹与文风引擎联动：导演专注剧情架构、人物调度、情绪基调与信息差设计，不在细纲中下达文体修辞教条。${hasModularStyle ? '请查阅【可选文风模块目录】，按每一节的戏剧氛围为其精准点选 1～3 个 style_modules ID，由文风引擎负责具体描写技法。' : '当前未启用模块化文风，每节的 style_modules 保持空数组 [] 即可。'}

【当前体量与六维执行坐标】
${framework.chapterDirectiveBlock}

【世界书章级选材提示】
${framework.loreHint}

【严格输出格式】
仅输出一个合法的 JSON 对象（不要输出多余解释）：
{
  "chapter_title": "第${chapterNumber}章 富有画面感与本章气质的章名",
  "chapter_summary": "本章完整剧情脉络、节奏起伏与核心高光（100~180字）",
  "selected_lore_ids": ["从L1目录精准挑选的3~${maxSelectedLore}条世界书条目ID"],
  "lore_fusion_and_innovation": "阐明所选世界书条目如何跨维拧入本章剧情，以及基于原设底层逻辑原创延展出的具体玩法机制、互动流程或生态场景（120~200字）",
  "tension_and_contrast_design": "阐明本章的核心戏剧张力来源：攻守筹码与动态阻力、关键信息差与对照组落差，或表里同步拉扯的具体构思（100~180字）",
  "dossier_impact_goal": "本章结束时将在活世界档案中固化的不可逆变化（关系与称谓、身心状态与印记、道具与情报归属、局势格局）",
  "next_chapter_hook": "章末自然抛出的下一章信息接力线索或悬念（中短篇终章则写全篇收束余韵）",
  "sections": [
    {
      "section_number": 1,
      "section_title": "本节小标题",
      "pov": "本节主视角与关键知情边界",
      "location_and_cast": "具体时间、空间舞台与在场全部人物",
      "plot_content": "本节完整细纲：承接前文发生什么事件、核心对话/博弈/玩法或心理互动、关键转折与本节自然收尾的画面（150~260字）",
      "continuity_notes": "必须严守的活档案与信息差细节（外貌着装、道具状态、称谓、谁已知与谁不知情）",
      "style_modules": ${hasModularStyle ? '["模块id1", "模块id2"]' : '[]'},
      "auto_user_action": "仅在自动代演主角模式下提供的一句简短行动引子（纯小说模式留空字符串）"
    }
  ]
}`;

    const recentGameplayText = Array.isArray(recentGameplayLog) && recentGameplayLog.length > 0
        ? recentGameplayLog
            .map((g) => `- 第 ${g.chapter} 章《${g.title}》：${g.innovation}`)
            .join('\n')
        : '';

    const userPrompt = enforceSectionBudget([
        { priority: 0, text: `【当前任务】撰写第 ${chapterNumber} 章的完整《章细纲》（共 ${targetSections} 节，精选 3～${maxSelectedLore} 条世界书条目）。` },
        { priority: 1, minChars: 1200, text: volumeOutline ? `【当前卷 / 全篇大纲】\n${JSON.stringify(volumeOutline, null, 2)}` : '' },
        { priority: 0, text: roadmapEntry ? `【本卷路线图对第 ${chapterNumber} 章的定位与任务】\n${JSON.stringify(roadmapEntry, null, 2)}` : '' },
        { priority: 0, text: previousChapterHook ? `【上一章章末遗留引线】\n${previousChapterHook}` : '' },
        { priority: 1, minChars: 300, text: recentGameplayText ? `【近期已用玩法与舞台备忘（请在本章主动错开核心机制、空间动线与破局套路）】\n${recentGameplayText}` : '' },
        { priority: 0, text: initialWish ? `【用户初始方向 / 许愿】\n${initialWish}` : '' },
        { priority: 0, text: userInterruptNote ? `【用户中途局势干预（必须顺势承接改道）】\n${userInterruptNote}` : '' },
        { priority: 1, minChars: 350, text: userPersonaSummary ? `【主角设定（User Persona）】\n${userPersonaSummary}` : '' },
        { priority: 1, minChars: 500, text: charSummary ? `【角色卡基础设定】\n${charSummary}` : '' },
        { priority: 2, minChars: 800, text: foundationSummary ? `【常驻世界观基座】\n${foundationSummary}` : '' },
        { priority: 2, minChars: 600, keepTail: true, text: memoryChronicle ? `【前情长线纪要（元总结与历史章摘要）】\n${memoryChronicle}` : '' },
        { priority: 0, text: livingDossier ? `【当前活世界档案（必须严守外貌着装、身心与表里面具、认知边界与态势时钟）】\n${livingDossier}` : '【当前活世界档案】开篇首章，尚无历史记录。' },
        { priority: 1, minChars: 500, keepTail: true, text: recentProseExcerpt ? `【最近一楼正文末尾节选（无缝衔接用）】\n${recentProseExcerpt}` : '' },
        { priority: 2, minChars: 1800, text: l1CatalogText ? `【世界书 L1 全量目录（已去偏洗牌并标注冷却，请精准选调 ID 填入 selected_lore_ids）】\n${l1CatalogText}` : '【世界书目录】当前无额外可选条目。' },
        { priority: 1, minChars: 600, text: hasModularStyle ? `【可选文风模块目录（请为每一节按戏剧氛围精选 1~3 个 ID 填入 style_modules）】\n${styleCatalog}` : '' },
    ], 34000);

    return { system, user: userPrompt };
}

/**
 * 4. Lean @D0 Section Execution Card for the Writer LLM.
 * Zero overlap with Style Engine rhetoric and zero spoiler of upcoming sections.
 */
export function buildWriterSectionCard({
    volumeTitle,
    chapter,
    section,
    sectionIndex,
    totalSections,
    livingDossier,
    autoRunMode,
    initialWish,
    writerToneAndSanityBlock,
    steerBackNote,
}) {
    const modeRule =
        autoRunMode === 'pure_novel'
            ? '当前处于全自动长篇小说连载模式：直接无缝续写本节完整小说正文，自主推进所有在场人物的行动、心理与对话，无需停下征询用户输入。'
            : autoRunMode === 'auto_user'
                ? '当前处于自动推进连载模式：顺承前文与主角行动，将本节细纲完整展开为小说正文。'
                : '当前处于协同创作模式：顺承用户输入与本节细纲，将本节完整展开为小说正文。';

    const parts = [
        livingDossier ? `### 【AutoDirector 实时活世界档案（严守外貌、着装、道具、称谓与知情边界）】\n${livingDossier}\n` : '',
        `### 【AutoDirector 本节正文任务卡】`,
        `- 章节坐标：${volumeTitle ? `《${volumeTitle}》 · ` : ''}${chapter.chapter_title} · 第 ${sectionIndex + 1} / ${totalSections} 节《${section.section_title}》`,
        `- 连载授权：${modeRule}`,
        initialWish ? `- 全篇总方向：${initialWish}` : '',
        writerToneAndSanityBlock ? `- 情绪基调与人物理智状态：\n${writerToneAndSanityBlock}` : '',
        `- 叙事视角与知情边界：${section.pov || '依剧情需要自然贴近核心人物'}`,
        `- 时间舞台与在场人物：${section.location_and_cast || ''}`,
        `- 本节细纲：\n${section.plot_content || ''}`,
        section.continuity_notes ? `- 必须严守的连续性细节：${section.continuity_notes}` : '',
        steerBackNote ? `- 承接用户插话并自然归轨：用户刚刚介入了「${steerBackNote}」。请以用户言行为真实因果起点自然承接，再借在场人物的主动行动或局势演化顺势引回本节戏剧轨道，不生硬忽略也不彻底抛弃原戏。` : '',
        `- 执笔边界：承接前文将本节细纲饱满写实为完整小说正文（目标 3000～4800 字），角色言行紧扣自身性格底色、表里面具（公开体面 vs 盲区/独处暗面，回到公开场合自然复位）与知情边界，完整写完本节内容即自然收笔，保持纯粹小说文学文本结尾（不附带任何标签、状态栏或选项列表）。`,
    ].filter((x) => x !== '');

    return parts.join('\n');
}

/**
 * 5. Living Text Dossier incremental updater (Utility tier).
 */
export function buildDossierUpdatePrompt({ previousDossier, latestProse, chapterTitle, sectionNumber, totalSections }) {
    return {
        system: `你是长篇小说的场记与活世界档案管理员。请根据最新一楼正文，客观增量更新【纯文本活世界档案】。

【严格规范】
1. 只记录正文已实际发生的客观事实、可见外貌与着装变化、身心状态与心理防线、表里面具与关系称谓演变、道具流转、信息差边界以及人物流露出的独立意图；不编造正文未发生的事，不剧透未来。
2. 着装与状态证据门禁：仅当正文明确发生换装、脱卸、破损或沾染时才改动着装；一旦正文写到换装、沐浴或清洗，必须彻底清除旧衣物及已洗去的污渍/凌乱残迹（只保留未消退的体表印记或永久特征），严禁把旧衣服以括号残留在档案中。
3. 保持清晰高密度纯文本格式，总字数控制在 2000 字以内；一次性路人及时清理，已暂离场但后续仍有牵连的重要角色转入【退居幕后人物简档】各留 1 行。
4. 严格按以下四节输出（不要加代码块或多余寒暄）：

【世界格局、时间线与态势】
- 当前时间与地点：...
- 已发生的不可逆格局变化：...
- 推进中的倒计时与暗流：（最多 2~3 条，注明客观期限或事件压力及当前进度；无则写无）

【活跃人物活档案】
- [人物名]（身份/立场）
  * 外貌与实时着装：发型与外貌变化、上装 / 下装 / 内层 / 末梢（鞋袜与特殊佩戴物）、当前破损污渍与体表印记
  * 身心状态与心理防线：身体实时状态、当前心理防线阶段、隐秘暗面与心底旧印/养成习惯
  * 关系与表里面具：台前体面姿态（公开 vs 盲区/独处反差）、对核心人物及各在场对象的差异化态度与当下称谓
  * 知情边界（信息差）：已知【……】；主观误判【……】；不知情【……】
  * 幕后独立意图：当前正在筹划或试图达成的目标

【退居幕后人物简档】
- [人物名]：离场后状态、与主线关联的筹码/杠杆及独立幕后动向（每人 1 行；无则写无）

【道具与伏笔账本】
- 关键道具/印记：归属、状态与已展现效果
- 未回收伏笔：逐条列出并标注埋下章节与预期回响方向`,
        user: `【当前章节进度】${chapterTitle || '未命名'} · 第 ${sectionNumber}/${totalSections} 节

【旧版活世界档案】
${previousDossier || '（尚无旧档案，请根据最新正文首次建立）'}

【最新一楼正文】
${latestProse}`,
    };
}

/**
 * 6. Episode Leaf Summary prompt (L2 Memory).
 */
export function buildEpisodeSummaryPrompt({ chapterTitle, chapterSummary, floorTexts, livingDossier }) {
    const joined = floorTexts
        .map((t, i) => `--- 第 ${i + 1} 节 ---\n${t}`)
        .join('\n\n')
        .slice(0, 26000);

    return {
        system: `你是长篇小说的史官摘要员。请将刚完结的整章多节正文提炼为一份 450～650 字的高密度【章节叶摘要】，供后续长期记忆复用。
要求：
1. 完整保留：核心事件因果链、不可逆的格局变化、关键人物关系与称谓的永久转折、重要道具/印记流转、最具记忆点的名场面锚点，以及留给下章的未解伏笔。
2. 删去冗余过程修饰，用清晰紧凑的叙述体纯文本输出（总字数控制在 650 字以内，不输出 JSON）。`,
        user: `【章节名】${chapterTitle}
【原定章概要】${chapterSummary || ''}
【章末活档案参考】
${livingDossier || ''}

【本章完整正文】
${joined}`,
    };
}

/**
 * 7. Volume Meta-Summary prompt (L3 Memory).
 */
export function buildMetaSummaryPrompt(episodeSummariesBatch) {
    const text = episodeSummariesBatch
        .map((ep) => `【第 ${ep.episodeNumber} 章：${ep.title}】\n${ep.summary}`)
        .join('\n\n');

    return {
        system: `你是长篇连载的卷级编年史官。请将多份早期【章节叶摘要】二次压缩为一份 600～900 字的【前卷元总结】，确保长篇连载后半段依然精准牢记主线脉络、世界格局演进、核心人物的永久状态与未回收长线伏笔。输出紧凑纯文本。`,
        user: `请二次压缩以下早期章节摘要：\n\n${text}`,
    };
}

export function buildAutoUserActionFallback(section) {
    if (section?.auto_user_action && String(section.auto_user_action).trim()) {
        return String(section.auto_user_action).trim();
    }
    return `（顺着当前局势推进至：${section?.section_title || '下一节'}）`;
}

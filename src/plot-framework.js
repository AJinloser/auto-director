/**
 * AutoDirector Top-Down 6-Axis NSFW Narrative Framework & Story Scale System.
 *
 * Design principles:
 * - Top-down structural definitions (essence -> tension dynamics -> volume/chapter orchestration).
 * - Strict orthogonality between axes (especially conflict mechanics & escalation gradients).
 * - Zero enumeration-as-definition lists and zero rigid beat micro-constraints.
 * - Strict separation of concerns: prose rhetoric belongs solely to the Style Engine;
 *   world rules belong to the Worldbook.
 */

export const AUTO_OPTION_ID = 'auto';

export const STORY_SCALES = [
    {
        id: 'short_medium',
        name: '中短篇 · 单篇闭环',
        defaultChapters: 3,
        minChapters: 1,
        maxChapters: 5,
        summary: '单篇结构紧凑闭环，聚焦单一主轴与精干核心人物群，在 1～3 章内完成起势、升级汇流与完整结局。',
        volumeGuidance: `篇幅体量确立为【中短篇 · 单篇闭环】：
- 本次规划即为全篇总大纲，总章数严格控制在目标章数内，以单篇完整闭环为终极收束标准。
- 聚焦一条最具表现力的核心叙事主轴与精干人物群，直接切入高张力局势或既成冲突节点，不铺设收束不及的远期支线。
- 各章承担清晰的结构职能，终章完整回收本篇核心悬念、信息差与人物弧光，形成余韵饱满的独立结局。`,
        chapterGuidance: `本章隶属【中短篇 · 单篇闭环】全篇结构：保持高信息密度与清晰推进，确保本章任务直接服务于全篇核心弧光；若为终章，须完整收束主线因果与人物落点。`,
    },
    {
        id: 'long_serial',
        name: '长篇连载 · 分卷递进',
        defaultChapters: 5,
        minChapters: 3,
        maxChapters: 8,
        summary: '分卷递进式长篇架构，每卷拥有独立的阶段性大高潮，同时维护跨卷延伸的梯次人物网与长线格局演进。',
        volumeGuidance: `篇幅体量确立为【长篇连载 · 分卷递进】：
- 本次规划为当前卷的阶段性总纲（而非全书大结局），需在本卷末构建具有分量的大高潮与阶段性格局定型，同时为下一卷保留更高层级的舞台、未登场的梯次人物或未解的长线暗涌。
- 统筹分配整卷多章的防线纵深与人物梯次，使早期章节产出的局势突破、信息差或筹码持续转化为中后期的关键杠杆，推动世界生态随章节真实生长。`,
        chapterGuidance: `本章隶属【长篇连载 · 分卷递进】卷级序列：在单章内提供完整起伏的同时，严守卷级路线图赋予本章的防线推进刻度，并将本章产出的关系位移、情报或筹码精准交接给后续章节。`,
    },
];

export const PLOT_AXES = [
    {
        key: 'architecture',
        label: '1. 全篇核心驱动骨架',
        shortLabel: '核心骨架',
        options: [
            {
                id: AUTO_OPTION_ID,
                name: '自动匹配（由导演统筹）',
                brief: '依据角色卡体量、世界书生态与其余已选维度自主确立全篇骨架。',
            },
            {
                id: 'penetration_snowball',
                name: '势力渗透 · 滚雪球征服',
                brief: '依托阵营内部的依赖链路逐级渗透，将每次局势突破的战果转化为撬动更高层级的杠杆。',
                volumeRule: '以目标阵营或关系网络的层级壁垒与内部依存链路作为宏观拓扑，遵循由外围切入节点向核心枢纽传导的演进逻辑。前序阶段所获取的关系位、权限、秘密情报或已动摇/倒戈人物，必须实质性地充当后续攻克更高层级目标的跳板与筹码，使整卷呈现严密咬合的链式坍塌而非彼此孤立的单元事件。',
                chapterRule: '将前章留下的局势成果或已松动人物转化为本章切实可用的切入渠道、掩护身份或破局支点；本章完结时产出能撬动下一更高阶目标的新杠杆。',
                loreHint: '优先在世界书中构建“阵营层级与关联人物链”，搭配可放大连锁反应的组织权限、信物或规则机制条目。',
            },
            {
                id: 'tug_of_war_fall',
                name: '拉锯攻防 · 波浪坠落',
                brief: '以双方智谋博弈与往复反扑为骨架，借由守方的合情反制触发更深层的反噬与防线交接。',
                volumeRule: '以攻守双方的持续博弈、情报较量与防线拉锯作为全卷主轴。高防线角色保有独立意志、真实战力与智谋，危机压迫会激发其合乎立场的补救、设局或反击，而反制行动本身又因信息盲区、既有暗桩或代价反噬引爆更严峻的失衡；当首位核心守卫者的防线濒临崩解时，抗压重心与秩序视角可顺势交接至同阵营仍存信念的次级人物。',
                chapterRule: '本章须构筑有分量的双向交锋与真实反制，让守方的策略选择切实改变局势走向，再通过合乎因果的隐藏变量、暗桩或反噬完成格局逆转。',
                loreHint: '优先选调具备鲜明阵营立场、硬核实力或守护职责的角色，以及能够支撑博弈筹码、情报伪装或代价反噬的制度与器物设定。',
            },
            {
                id: 'established_order_tour',
                name: '既成生态 · 秩序巡礼',
                brief: '直接切入已自洽运转的隐秘秩序或特种生态，通过多点切片展演、信息接力与物理汇流呈现全貌。',
                volumeRule: '以业已成型并稳定运转的暗面制度、特殊社会生态或既定格局为叙事母体，省略从零颠覆的前置阶段，直接呈现该生态的日常运转与内在逻辑。全篇按空间动线或职能层次依次铺展不同位面的人物处境与众生相，借由跨线索的信息接力串联全局，并于中后段促成多方人物在同一物理场域汇流对照，完成生态全貌的立体收束。',
                chapterRule: '围绕既成生态的核心场域、特化规则与群像切片展开深描，通过空间流转、多方人物侧面互证与信息流接力，把制度运转细节、从业者生态与核心人物处境融为一体。',
                loreHint: '以世界书中的独特场域、社会规则、运作机制与特色生态为叙事核心，再匹配身处该生态不同位置的多方人物群穿针引线。',
            },
            {
                id: 'relational_erosion',
                name: '关系侵蚀 · 心理蜕变',
                brief: '以紧密人际信任网与日常伦理秩序为战场，借细微越界、理性自洽与日常位移悄然改写关系天平。',
                volumeRule: '以紧密的人际纽带与日常亲密秩序为核心场域（无需上升为宏观国家制度）。故事依托可信的日常惯性运转，推进动力源于微小边界的试探性松动、角色为维持体面所作的理性自我辩护，以及事后反刍中悄然滋长的心理偏移；使情感重心与权力位阶在持续的日常摩擦中无声翻转，并视篇幅自然波及关联亲友。',
                chapterRule: '深耕日常秩序与私域互动的细微裂隙，让角色每一次立场让步都具备合乎自身性格与现实处境的内在心理动机，并沉淀为难以撤回的新日常惯例。',
                loreHint: '聚焦核心人物及其最亲近的关联角色，选调贴近其日常生活动线、私密空间或人情关系的设定条目。',
            },
            {
                id: 'trial_contest_arc',
                name: '规则赛制 · 试炼演武',
                brief: '以具备明确裁定标准、阶段进阶与奖惩约束的赛事或试炼作为全篇容器，借规则博弈驱动角色主动加码。',
                volumeRule: '以完整闭合的竞赛、考核、闯关或对赌赛制作为全篇总容器，依序推进立规定调、多轮机制迥异的特色环节、规则升级与终局排名结算。利用胜负荣誉感、晋级压力、公开评判与条文约束迫使参与者主动投入博弈并承担不断加码的代价。',
                chapterRule: '聚焦当前赛程阶段的核心项目与裁定规则，充分展示参赛者围绕规则边界展开的策略较量、意外变量与胜负奖惩兑现，并牵引出下一轮更高烈度的赛制。',
                loreHint: '优先选调可衍生出考核规则、竞技场域、评判机制或惩罚条件的设定，并匹配风格迥异的多方参赛者与主持/裁判角色。',
            },
            {
                id: 'odyssey_collection',
                name: '跨界漫游 · 图鉴收集',
                brief: '以跨区域游历为主轴，逐章切换新舞台与差异化新角色，同时让已收编同伴持续留场联动。',
                volumeRule: '以持续向未知疆域延伸的旅途或跨阵营探索为主轴，每章开启风貌迥异的新舞台并聚焦高度差异化的新目标。核心看点在于紧扣每位新角色独有的身份禀赋与文化生态量身定制专属互动脉络，同时让先前已确立羁绊的同伴持续参与同行、引荐、示范或关系对照，形成不断成长壮大的群像生态。',
                chapterRule: '立足全新区域与新核心角色建立鲜明差异化体验，避免与前章角色或玩法同质化；若已有既定同伴，须赋予其有机的在场互动职能，并由本章结缘引出下一站坐标。',
                loreHint: '每章优先启用尚未登场的全新地域、阵营及特质鲜明的新角色条目，并搭配契合其职业或体质特征的专属道具与玩法设定。',
            },
        ],
    },
    {
        key: 'conflict',
        label: '2. 权力对抗与突破机制',
        shortLabel: '对抗机制',
        options: [
            {
                id: AUTO_OPTION_ID,
                name: '自动匹配（由导演统筹）',
                brief: '根据角色位格与世界书机制自主选择最自然的阻力形态与破局路径。',
            },
            {
                id: 'hard_contest',
                name: '强对抗 · 硬核压制与非对称破局',
                brief: '目标保有完整智谋、战力与傲骨并主动反制，靠实打实的战术拆解、情报战与非对称克制破局。',
                volumeRule: '阻力源于目标自身强大的实力、清晰的判断力与坚定意志。防线突破必须依靠实打实的战术博弈、情报信息战、弱点拆解、阵营裂隙或针对性的非对称克制；即便世界观中存在体制或生理弱点，也仅作为需要经过精密布局、诱敌深入与实质消耗后方能撬动的战局条件，绝不以“触之即溃的万能机制开关”跳过真实对抗。',
                chapterRule: '保障对抗双方的真实智商与博弈分量：明确呈现目标基于自身能力与资源的有效反制，再以逻辑严密的战术变数、内应配合或非对称筹码击穿其退路。',
            },
            {
                id: 'dilemma_bargain',
                name: '中对抗 · 现实筹码与合情交易',
                brief: '目标受限于守护责任、利益大局或现实困局，在利弊权衡中主动做出有条件妥协，继而被筹码步步加码。',
                volumeRule: '对抗形态表现为现实利益与责任义务构成的两难抉择。目标保有行动自主权与拒绝能力，但其守护对象、阵营存亡、体面名誉或现实诉求构成更高代价，促使其在反复权衡后主动签下看似可控的第一道让步协议，随后在筹码锁定与履约连锁中不断丧失议价权。',
                chapterRule: '清晰构造让目标权衡利弊后不得不接受的现实困局与交换条件，写透谈判博弈、底线讨价还价与妥协之后的筹码加码。',
            },
            {
                id: 'voluntary_complicity',
                name: '弱对抗 · 自主滑落与双向共谋',
                brief: '阻力来自内在的矜持、猎奇心理、高位轻敌或心照不宣的隐秘共谋，而非外部强迫或行政胁迫。',
                volumeRule: '摒弃外部武力压迫与硬性行政胁迫，将核心动力建立在人物内在的微妙心理动机之上——源于高位者的轻敌猎奇与倦怠纵容、彼此试探中的隐秘共谋，或情感与本能吸引下的主动靠近。双方均保有体面退出的自由，正因“本可拒绝却步步纵容”的自我选择而产生独特张力。',
                chapterRule: '以细腻的日常试探、情绪推拉、心照不宣的默许与角色主动迈出的越界一步驱动进展，不依赖强硬威逼或强制卡点。',
            },
            {
                id: 'mechanism_override',
                name: '规则降维 · 体制合规与认知机制',
                brief: '以世界书固有的特殊法则、制度条文、生理或认知机制直接重构博弈底盘，按清晰规则边界推动合规服从或钻空子博弈。',
                volumeRule: '博弈底盘直接由世界观内的刚性规则、体制律法或超凡机制所改写。叙事严谨遵守该机制的触发前提、生效边界与反制盲区，让人物在遵循规则合规运转与利用规则漏洞周旋之间展开充满设定趣味的高维互动。',
                chapterRule: '清晰锚定所选世界书机制的运作法则与触发条件，将角色的行为选择与身心变化严丝合缝地嵌入规则逻辑之中，并推演原设逻辑衍生出的高阶机制变体。',
            },
        ],
    },
    {
        key: 'escalation',
        label: '3. 情色升级与全篇节奏曲线',
        shortLabel: '节奏曲线',
        options: [
            {
                id: AUTO_OPTION_ID,
                name: '自动匹配（由导演统筹）',
                brief: '由导演根据篇幅体量与核心骨架动态匹配最佳节奏波形。',
            },
            {
                id: 'stepwise_escalation',
                name: '阶梯纵深 · 逐层递进曲线',
                brief: '跨章按清晰的防线梯度有序爬坡，每章撬动特定刻度并保留后续纵深，避免首章透支终局烈度。',
                volumeRule: '全篇张力严格遵循阶梯式防线纵深梯度：在多章结构中统筹分配每一章的心理防线突破深度、互动尺度、空间公开度与关系牵连广度。每一章只负责将核心人物的防线向下推进一个清晰可信的阶段刻度，为后续章节保留实质性的心理挣扎空间与尚未击穿的深层底线，将彻底溃堤与最高阶玩法留待中后程引爆，避免前期一次性透支全篇烈度。',
                chapterRule: '严格对齐本卷路线图赋予本章的防线刻度与烈度定位，把当前阶段的心理拉锯与互动深度写透写足，既交付令人满足的阶段突破，又为后续章节的更高台阶留出纵深余量。',
            },
            {
                id: 'sine_wave_rebound',
                name: '波浪回弹 · 反扑与再陷曲线',
                brief: '在整体下沉趋势中构筑真实可信的反扑窗口与阶段性胜果，再以因果反噬拉入更深低谷。',
                volumeRule: '全篇节奏呈现剧烈的波浪起伏：在持续下沉的总趋势中，刻意经营具备真实战略重量与持续空间的反扑窗口、脱困谋划、温情喘息或阶段性伪胜利，令读者与角色共同燃起翻盘希望，再凭借前文埋设的生理惯性、隐藏暗桩或信息差反噬将其拖入更深低谷，避免一路顺风平推。',
                chapterRule: '在单章内同样经营压迫、有效反击或喘息、再度失衡的波形节奏，使每次坠落都因为前一刻真实可信的希望而具备更强冲击力。',
            },
            {
                id: 'steep_inversion',
                name: '巅峰骤落 · 高开直冲与连锁引爆',
                brief: '起手迅速将高位威仪或绝对优势拉满，随即干脆利落地一击破格引爆极致落差，并向周边迅速蔓延。',
                volumeRule: '节奏高度凝聚且垂直落差极致：开局先以高浓度笔墨确立目标的至高威严、清冷姿态或绝对优势，随即借关键机制或致命破绽干脆利落地击穿其傲慢防线，在短周期内引爆前后姿态的剧烈反转，并顺势向同阵营关联人物连锁蔓延。',
                chapterRule: '快速完成高势能立威与关键破格转折，不拖泥带水，将核心笔力集中于防线骤然垮塌前后的剧烈反差与连锁波及。',
            },
            {
                id: 'horizontal_exhibition',
                name: '既成展陈 · 横向扩图与汇流收束',
                brief: '直入高密度既成生态切片，通过多空间流转与群像横截面铺展世界丰度，中后段促成物理汇流对比。',
                volumeRule: '节奏重心不在于从零破冰，而在于横向拓展世界生态的丰度与切面密度：各章依次呈现不同人物、空间场域与规则变体的高浓度横截面，使多条线索通过信息接力彼此呼应，并于中后段交汇于同一高光场域形成群像对比与饱满闭环。',
                chapterRule: '开篇即直入高密度生态切片，各节通过空间流转、多方人物侧面映照与信息接力横向铺展丰富细节，避免全章滞留单一封闭空间，于章末完成线索收拢。',
            },
        ],
    },
    {
        key: 'pov',
        label: '4. 主视角与对照参照系',
        shortLabel: '视角参照',
        options: [
            {
                id: AUTO_OPTION_ID,
                name: '自动匹配（由导演统筹）',
                brief: '由导演依据核心骨架与人物关系灵活配置叙事视角与对照锚点。',
            },
            {
                id: 'omniscient_web',
                name: '全知多线 · 群像交织网',
                brief: '在多方阵营与核心人物间灵活切换视角，借助信息差与线索接力编织立体群像。',
                volumeRule: '采用全知多线交织视角，在操盘方、多位目标及关联派系间有机穿梭，令不同视角掌握的局部信息彼此拼图、互相预告，构筑宏观命运感与多线汇流张力。',
                chapterRule: '按各节戏剧重心合理切换主视角，并明确每一节中不同在场人物的知情边界，善用跨节信息接力推动剧情咬合。',
            },
            {
                id: 'target_psyche_pov',
                name: '目标内视 · 心理撕裂主视角',
                brief: '深度贴近核心目标的主观意识流，聚焦理性辩护、认知失调、感官冲击与观念重塑的完整历程。',
                volumeRule: '叙事镜头紧锁核心目标的主观体验，将全部外部事件转化为其内心世界的震荡——完整追踪其自持、辩护、动摇、失控乃至认知重构的深层心理弧光。',
                chapterRule: '以核心目标的内在感知与心理博弈为各节主轴，精准刻画其面对外部局势或内在冲动时的判断偏差与心防位移。',
            },
            {
                id: 'anchor_cuckold_pov',
                name: '对照锚点 · 盲区/苦主/守序者视角',
                brief: '锚定持有旧秩序常识的亲近者、守护者或旁观者，赋予其独立行动线与认知盲区，成倍放大戏剧反差。',
                volumeRule: '设立 1～2 名坚守旧秩序常识的对照锚点人物，赋予其独立的行动目标、观察判断或追查线索（而非只会站桩盲信的背景板）。将其合乎常理的认知推理与暗面已然翻转的现实形成高能对照，并在关键节点通过细微破绽的碰撞持续放大背德感与宿命张力。',
                chapterRule: '为对照锚点人物安排具有主体性的在场互动、错位对话、线索追查或擦肩交锋，严守其知情边界与信息推理逻辑。',
            },
            {
                id: 'mastermind_pov',
                name: '掌控布局 · 操盘手/收集者视角',
                brief: '立足布局者、主导方或探索者视角，突出拆解弱点、设计局势、操控节奏与逐个收编的掌控爽感。',
                volumeRule: '以主导方或探索收集者的战略视野统领全篇，清晰展现其观察目标破绽、调动世界观规则与既有资源、层层落子并收割局势成果的掌控脉络。',
                chapterRule: '围绕主导方的局势推演、临场应变与资源调度展开各节，突出手段的巧妙设计与成果落袋的节奏爽感。',
            },
            {
                id: 'public_spectacle_pov',
                name: '公众舆论 · 围观与介质棱镜',
                brief: '引入群体围观者、体制旁观席、舆论传播或记录介质作为棱镜，将私密越界折射为宏大的社会奇观。',
                volumeRule: '借助公众视线、群体舆论、公开仪式席或传播记录介质作为叙事棱镜，让私域中的身份颠覆与越界行为在社会凝视与集体评议中产生剧烈的身份反差与仪式震撼。',
                chapterRule: '为关键场景配置具象的围观生态、礼仪见证或舆论反馈层，通过旁观群体的认知反应反衬当事人的处境变化。',
            },
        ],
    },
    {
        key: 'sanity',
        label: '5. 角色理智与尊严残留态',
        shortLabel: '理智残留',
        options: [
            {
                id: AUTO_OPTION_ID,
                name: '自动匹配（由导演统筹）',
                brief: '依角色性格底色与剧情阶段自然决定其理智保留与精神蜕变形态。',
            },
            {
                id: 'persona_retained',
                name: '原味锚定 · 体面外壳与扭曲自洽',
                brief: '保留角色原有智商、尊贵口吻、职业思维与性格底色，用原设逻辑自洽地解释越界并将专业能力嫁接进新玩法。',
                volumeRule: '全篇严守角色人格底色的高度保真：无论处境如何翻转，核心角色始终保有原有的思维惯性、谈吐格调与专业能力，并通过原本的世界观逻辑为当下的越界处境建立扭曲却严密的自洽解释，避免沦为千人一面的空壳。',
                chapterRule: '在细纲中保留角色的标志性职业思维、身份自称与处事逻辑，将原设技能或体面职责有机嫁接到暗面互动之中。',
                writerCue: '角色始终维持原有智商、身份格调与专业思维底色，以自身世界观逻辑为越界处境作扭曲自洽的诠释，拒绝千人一面的无脑化。',
            },
            {
                id: 'mind_body_split',
                name: '表里撕裂 · 清醒抗拒与生理背叛',
                brief: '理性意识保持清醒甚至正经履职，身体却因机制、条件反射或隐秘束缚先于意志失守，产生强烈的同步错位。',
                volumeRule: '核心心理张力来自理性意志与生理本能的剧烈异步：角色的头脑保持清晰判断与尊严抗拒，仍试图维持正经仪态或履行职责，身体却受限于机制、惯性或隐蔽干预而率先背叛，在表里同步错位中反复受挫。',
                chapterRule: '精心编排角色表面端肃履职或冷言抗拒与暗面生理失控或受制于隐秘机制在同一时间线上并行拉扯的戏剧局面。',
                writerCue: '突出理性意志的清醒抗拒与身体本能先于意志背叛之间的剧烈异步错位，放大表层体面履职与暗面失控同步发生的紧张感。',
            },
            {
                id: 'commonsense_altered',
                name: '常识改写 · 荒诞理所当然',
                brief: '底层认知框架被悄然重写，角色保有日常记忆与得体礼貌，却将极其荒诞的新身份或制度视为天经地义。',
                volumeRule: '以认知基准线的偏移为核心反差源：角色完整保留往日记忆、礼仪教养与日常逻辑，唯独对新确立的荒诞规则或越界职能形成理所当然的常识认同，以一本正经、恪尽职守的态度对待极端反常的处境。',
                chapterRule: '聚焦被改写后的认知逻辑如何在正常社交、日常事务与旁人视角下自然运转，借一本正经的荒诞感制造强烈冲击。',
                writerCue: '角色保有正常记忆与得体教养，却以完全理所当然、恪尽职守的自然心态执行荒诞的新规则与新身份，靠认知错位产生反差。',
            },
            {
                id: 'total_surrender',
                name: '卸负沉沦 · 溃堤释放与直球迎合',
                brief: '高防线被彻底击穿后卸下常年端着的面具，体验畸形的释放感并转为热烈直球、主动索求或拉同伴共沉沦。',
                volumeRule: '呈现防御外壳彻底瓦解后的情绪溃堤与释放弧光：角色在跨越临界点后彻底放下常年背负的完美人设与矜持重担，转而拥抱肆意直球的欲望表达，甚至主动迎合、开发新玩法或将旧日同伴拉入同一阵营。',
                chapterRule: '刻画防线崩解后的心态彻底松绑，赋予角色主动推进互动、坦率展露欲望或反向影响他人的高能动性。',
                writerCue: '防线击穿后彻底卸下矜持重负，呈现出溃堤般的释放感与直球热烈的主动迎合，情感宣泄饱满痛快。',
            },
        ],
    },
    {
        key: 'tone',
        label: '6. 情绪基调',
        shortLabel: '情绪基调',
        options: [
            {
                id: AUTO_OPTION_ID,
                name: '自动匹配（由导演统筹）',
                brief: '由导演依据题材底色与前五维组合自然确立情绪氛围。',
            },
            {
                id: 'tragic_fate',
                name: '沉郁宿命 · 悲剧崩坏压迫',
                brief: '庄重高压、秩序倾覆与圣洁蒙尘的悲剧宿命美感。',
                volumeRule: '全篇笼罩于庄重高压的宿命氛围之中，强调旧秩序无可挽回的倾覆感与高贵存在步步蒙尘的悲剧重量，不流于轻浮打闹。',
                chapterRule: '保持沉郁凝重的情感张力，让每一次失守与妥协都承载真实的命运代价与秩序崩塌感。',
                writerCue: '整体情绪基调偏沉郁宿命，着力呈现庄重秩序倾覆与高贵蒙尘的压迫感与悲剧美感。',
            },
            {
                id: 'taboo_tension',
                name: '暗流背德 · 羞耻窒息与禁忌感',
                brief: '聚焦伦理穿刺、咫尺危机与体面裂缝中的屏息背德感。',
                volumeRule: '以隐秘禁忌与羞耻张力为核心情绪底色，着力经营表层礼法体面与暗面越界之间一触即发的脆弱平衡，令读者持续处于屏息紧绷的背德氛围中。',
                chapterRule: '放大体面人设下的隐秘愧疚、暴露边缘的屏息紧张以及越过禁忌边界时的窒息背德感。',
                writerCue: '整体情绪基调偏暗流背德，突出伦理穿刺、暴露危机与体面裂缝下的羞耻窒息感。',
            },
            {
                id: 'absurd_irony',
                name: '荒诞戏谑 · 黑色幽默与讽刺感',
                brief: '肃穆大义或庸常烟火与荒唐现实剧烈碰撞，充满辛辣讽刺与黑色幽默。',
                volumeRule: '以辛辣的黑色幽默与结构性讽刺为情绪主调，刻意将庄严崇高的口号、刻板体面的日常程序与荒唐不堪的暗面现实并置碰撞，在荒诞反差中制造尖锐的戏剧趣味。',
                chapterRule: '经营严肃形式与荒诞实质之间的强烈反讽对照，让局势发展与人物自洽逻辑透出机锋与黑色幽默。',
                writerCue: '整体情绪基调偏荒诞戏谑，突出庄严表象与荒唐实质并置碰撞所产生的讽刺感与黑色幽默。',
            },
            {
                id: 'hedonistic_thrill',
                name: '畅快享乐 · 征服爽感与轻快猎奇',
                brief: '节奏明快鲜活，重在探索新奇玩法、花式掌控感与鲜活愉悦的角色化学反应。',
                volumeRule: '保持明快高扬、鲜活享乐的情绪基调，摒弃沉重苦大仇深的压抑泥潭，将叙事快感聚焦于新奇设定的猎奇探索、游刃有余的掌控爽感与角色间充满活力的化学反应。',
                chapterRule: '营造轻快饱满的推进氛围，充分释放探索新场景、解锁新奇玩法与收割关系进展的愉悦爽感。',
                writerCue: '整体情绪基调偏畅快享乐，节奏明快鲜活，突出掌控爽感、猎奇探索欲与鲜活互动氛围。',
            },
        ],
    },
];

export const CUSTOM_RECIPE_ID = 'custom';

export const PLOT_RECIPES = [
    {
        id: 'luofu_snowball',
        name: '罗浮式 · 势力渗透雪球',
        description: '长篇势力链式渗透，战果滚雪球传导，保留角色原味逻辑并配以旧秩序对照锚点。',
        scale: 'long_serial',
        axes: {
            architecture: 'penetration_snowball',
            conflict: 'hard_contest',
            escalation: 'stepwise_escalation',
            pov: 'anchor_cuckold_pov',
            sanity: 'persona_retained',
            tone: 'taboo_tension',
        },
    },
    {
        id: 'fengdi_tugofwar',
        name: '凤帝/猎奴式 · 波浪攻防坠落',
        description: '长篇高烈度智谋拉锯，含真实反扑与反噬波浪、防线接力及清醒与生理撕裂的沉郁宿命感。',
        scale: 'long_serial',
        axes: {
            architecture: 'tug_of_war_fall',
            conflict: 'hard_contest',
            escalation: 'sine_wave_rebound',
            pov: 'anchor_cuckold_pov',
            sanity: 'mind_body_split',
            tone: 'tragic_fate',
        },
    },
    {
        id: 'luanshishu_tour',
        name: '乱世书式 · 既成生态巡礼',
        description: '中短篇直接切入已成型暗面生态，依原设规则自洽运转，多线信息接力并横向汇流收束。',
        scale: 'short_medium',
        axes: {
            architecture: 'established_order_tour',
            conflict: 'mechanism_override',
            escalation: 'horizontal_exhibition',
            pov: 'omniscient_web',
            sanity: 'persona_retained',
            tone: 'taboo_tension',
        },
    },
    {
        id: 'shanshanyue_erosion',
        name: '山山月式 · 慢火心理侵蚀',
        description: '中短篇深耕紧密人际网，借合情现实筹码与理性自洽辩护逐阶改写亲密关系天平。',
        scale: 'short_medium',
        axes: {
            architecture: 'relational_erosion',
            conflict: 'dilemma_bargain',
            escalation: 'stepwise_escalation',
            pov: 'target_psyche_pov',
            sanity: 'persona_retained',
            tone: 'taboo_tension',
        },
    },
    {
        id: 'honglian_inversion',
        name: '红莲式 · 巅峰骤落反转',
        description: '中短篇高开直冲，极速将高位威仪拉满再一击破格，防线溃堤后转为直球释放与连锁波及。',
        scale: 'short_medium',
        axes: {
            architecture: 'penetration_snowball',
            conflict: 'hard_contest',
            escalation: 'steep_inversion',
            pov: 'target_psyche_pov',
            sanity: 'total_surrender',
            tone: 'hedonistic_thrill',
        },
    },
    {
        id: 'contest_arena',
        name: '赛制演武 · 公开规则闯关',
        description: '中短篇以特色赛制考核为总容器，依托规则机制与公众舆论棱镜驱动参与者主动加码。',
        scale: 'short_medium',
        axes: {
            architecture: 'trial_contest_arc',
            conflict: 'mechanism_override',
            escalation: 'stepwise_escalation',
            pov: 'public_spectacle_pov',
            sanity: 'persona_retained',
            tone: 'hedonistic_thrill',
        },
    },
    {
        id: 'odyssey_gallery',
        name: '漫游图鉴 · 群芳探索收集',
        description: '长篇跨地域探索与差异化角色收集，弱对抗暧昧推拉与掌控爽感并重，同伴持续联动。',
        scale: 'long_serial',
        axes: {
            architecture: 'odyssey_collection',
            conflict: 'voluntary_complicity',
            escalation: 'steep_inversion',
            pov: 'mastermind_pov',
            sanity: 'total_surrender',
            tone: 'hedonistic_thrill',
        },
    },
    {
        id: 'absurd_commonsense',
        name: '荒诞黑喜 · 局部/常识生态',
        description: '中短篇聚焦认知基准偏移或局部日常荒诞，借旧常识参照系与黑色幽默放大认知错位。',
        scale: 'short_medium',
        axes: {
            architecture: 'established_order_tour',
            conflict: 'mechanism_override',
            escalation: 'horizontal_exhibition',
            pov: 'anchor_cuckold_pov',
            sanity: 'commonsense_altered',
            tone: 'absurd_irony',
        },
    },
];

export const DEFAULT_RECIPE_ID = 'luofu_snowball';
export const DEFAULT_STORY_SCALE = 'long_serial';
export const DEFAULT_PLOT_AXES = { ...PLOT_RECIPES[0].axes };

const LEGACY_MODE_TO_RECIPE = {
    epic_conflict: 'luofu_snowball',
    slow_erosion: 'shanshanyue_erosion',
    instant_contrast: 'honglian_inversion',
    world_showcase: 'luanshishu_tour',
    collector_odyssey: 'odyssey_gallery',
    asymmetric_taboo: 'shanshanyue_erosion',
};

export function getStoryScale(scaleId) {
    return STORY_SCALES.find((s) => s.id === scaleId) || STORY_SCALES[0];
}

export function getPlotRecipe(recipeId) {
    return PLOT_RECIPES.find((r) => r.id === recipeId) || null;
}

export function getAxisOption(axisKey, optionId) {
    const axis = PLOT_AXES.find((a) => a.key === axisKey);
    if (!axis) return null;
    return axis.options.find((o) => o.id === optionId) || axis.options[0];
}

export function detectMatchingRecipe(scale, axes) {
    for (const r of PLOT_RECIPES) {
        if (r.scale !== scale) continue;
        const allMatch = PLOT_AXES.every((a) => (axes?.[a.key] || AUTO_OPTION_ID) === r.axes[a.key]);
        if (allMatch) return r.id;
    }
    return CUSTOM_RECIPE_ID;
}

export function migrateLegacyPlotSettings(settings) {
    if (!settings || typeof settings !== 'object') return;
    if (settings.plotAxes && typeof settings.plotAxes === 'object' && settings.storyScale) {
        return;
    }
    const legacyMode = settings.plotMode;
    const mappedRecipeId = LEGACY_MODE_TO_RECIPE[legacyMode];
    const recipe = mappedRecipeId ? getPlotRecipe(mappedRecipeId) : PLOT_RECIPES[0];
    settings.storyScale = settings.storyScale || recipe.scale;
    settings.plotRecipe = settings.plotRecipe || (legacyMode === 'custom' ? CUSTOM_RECIPE_ID : recipe.id);
    settings.plotAxes = settings.plotAxes || { ...recipe.axes };
    if (legacyMode === 'custom' && settings.customPlotModePrompt && !settings.customPlotNote) {
        settings.customPlotNote = String(settings.customPlotModePrompt);
    }
}

export function composePlotFramework(settings, overrides = {}) {
    const scaleId = overrides.storyScale || settings?.storyScale || DEFAULT_STORY_SCALE;
    const scale = getStoryScale(scaleId);
    const rawAxes = { ...DEFAULT_PLOT_AXES, ...(settings?.plotAxes || {}), ...(overrides.plotAxes || {}) };
    const customNote = String(overrides.customPlotNote ?? settings?.customPlotNote ?? '').trim();
    const targetChapters = Math.max(
        scale.minChapters,
        Math.min(scale.maxChapters, Number(overrides.targetVolumeChapters || settings?.targetVolumeChapters || scale.defaultChapters)),
    );

    const resolvedAxes = {};
    const summaryTags = [];
    const volumeDirectives = [];
    const chapterDirectives = [];
    const writerCues = [];
    let loreHint = '';

    for (const axis of PLOT_AXES) {
        const opt = getAxisOption(axis.key, rawAxes[axis.key] || AUTO_OPTION_ID);
        resolvedAxes[axis.key] = opt;
        if (opt.id !== AUTO_OPTION_ID) {
            summaryTags.push(`${axis.shortLabel}:${opt.name.split(' · ')[0]}`);
            if (opt.volumeRule) volumeDirectives.push(`- **${axis.label}【${opt.name}】**：${opt.volumeRule}`);
            if (opt.chapterRule) chapterDirectives.push(`- **${axis.label}【${opt.name}】**：${opt.chapterRule}`);
            if (opt.writerCue) writerCues.push(`- ${axis.shortLabel}【${opt.name}】：${opt.writerCue}`);
            if (opt.loreHint) loreHint = opt.loreHint;
        } else {
            volumeDirectives.push(`- **${axis.label}【自动匹配】**：由导演结合角色卡特质、世界书生态与其余已选维度自主确立最协调的方案。`);
        }
    }

    const recipeId = detectMatchingRecipe(scale.id, rawAxes);
    const recipe = getPlotRecipe(recipeId);
    const displayLabel = recipe
        ? `${scale.name.split(' · ')[0]} · ${recipe.name}`
        : `${scale.name.split(' · ')[0]} · 自由组合（${summaryTags.slice(0, 3).join(' / ') || '全自动'}）`;

    if (customNote) {
        volumeDirectives.push(`- **用户补充创作意图**：${customNote}`);
        chapterDirectives.push(`- **用户补充创作意图**：${customNote}`);
    }

    return {
        scale,
        targetChapters,
        recipeId,
        recipeName: recipe?.name || '自由组合',
        displayLabel,
        axes: rawAxes,
        resolvedAxes,
        customNote,
        loreHint: loreHint || '结合本卷核心骨架与世界书全量目录，跨分类选取能够形成强烈戏剧化学反应的条目组合。',
        volumeDirectiveBlock: `${scale.volumeGuidance}\n\n【六维剧情规划坐标】\n${volumeDirectives.join('\n')}`,
        chapterDirectiveBlock: `${scale.chapterGuidance}\n\n【六维剧情执行坐标】\n${chapterDirectives.join('\n')}`,
        writerToneAndSanityBlock: writerCues.join('\n'),
    };
}

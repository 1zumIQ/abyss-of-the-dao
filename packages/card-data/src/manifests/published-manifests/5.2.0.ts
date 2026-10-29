/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
const manifest: unknown = {
  "schemaVersion": 1,
  "data": {
    "coreVersion": "5.2.0",
    "source": {
      "catalogVersion": "v52",
      "formalName": "《道渊》v5.2",
      "aliases": [],
      "contentHash": "sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066"
    },
    "components": [
      {
        "id": "daoyuan.core",
        "displayName": "道渊核心",
        "description": "角色卡版本与依赖图的必选根节点。",
        "required": true,
        "memberEntryIds": [],
        "dependencies": {},
        "conflicts": {}
      },
      {
        "id": "daoyuan.worldbook.core",
        "displayName": "基础世界书",
        "description": "未划入专项组件的内建 Worldbook 条目。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.npc人物生成规则",
          "daoyuan.worldbook.秘境_遗迹生成",
          "daoyuan.worldbook.详细人物_林若悠",
          "daoyuan.worldbook.详细人物_宫银叶",
          "daoyuan.worldbook.详细人物_慕欣心",
          "daoyuan.worldbook.功法生成",
          "daoyuan.worldbook.机遇",
          "daoyuan.worldbook.境界",
          "daoyuan.worldbook.人物详情_青衣",
          "daoyuan.worldbook.礼仪",
          "daoyuan.worldbook.战斗",
          "daoyuan.worldbook.神识",
          "daoyuan.worldbook.器物",
          "daoyuan.worldbook.状态栏",
          "daoyuan.worldbook.具体数值",
          "daoyuan.worldbook.灵根",
          "daoyuan.worldbook.黑暗森林",
          "daoyuan.worldbook.时间",
          "daoyuan.worldbook.地点详情_中央神州",
          "daoyuan.worldbook.势力详情_广寒宫",
          "daoyuan.worldbook.势力详情_天机阁",
          "daoyuan.worldbook.势力详情_太阳神宫",
          "daoyuan.worldbook.势力详情_蜀山剑门",
          "daoyuan.worldbook.势力详情_血神宫",
          "daoyuan.worldbook.势力详情_万魂殿",
          "daoyuan.worldbook.势力详情_合欢宗",
          "daoyuan.worldbook.势力详情_尸魔宗",
          "daoyuan.worldbook.人物详情_幽悦",
          "daoyuan.worldbook.人物详情_凌月",
          "daoyuan.worldbook.人物详情_阴罗长老",
          "daoyuan.worldbook.人物详情_晚絮长老",
          "daoyuan.worldbook.人物详情_瑶汐宫主",
          "daoyuan.worldbook.人物详情_林雪",
          "daoyuan.worldbook.人物详情_白薇",
          "daoyuan.worldbook.人物详情_苏清雪",
          "daoyuan.worldbook.人物详情_玄虚掌教",
          "daoyuan.worldbook.人物详情_陆雪琪",
          "daoyuan.worldbook.人物详情_紫薇",
          "daoyuan.worldbook.人物详情_曦和",
          "daoyuan.worldbook.人物详情_血神_绯月",
          "daoyuan.worldbook.人物详情_天妤夫人",
          "daoyuan.worldbook.人物详情_叶清",
          "daoyuan.worldbook.人物详情_龙傲飞",
          "daoyuan.worldbook.人物详情_苏沐雪",
          "daoyuan.worldbook.人物详情_叶冰",
          "daoyuan.worldbook.人物详情_炎帝",
          "daoyuan.worldbook.人物详情_秦心",
          "daoyuan.worldbook.人物详情_红绡",
          "daoyuan.worldbook.人物详情_苏琉璃",
          "daoyuan.worldbook.人物详情_秦无夜",
          "daoyuan.worldbook.人物详情_云舒窈",
          "daoyuan.worldbook.人物详情_大衍长老",
          "daoyuan.worldbook.人物详情_烈阳长老",
          "daoyuan.worldbook.人物详情_构军",
          "daoyuan.worldbook.人物详情_林欣",
          "daoyuan.worldbook.人物详情_慧空",
          "daoyuan.worldbook.人物详情_般若",
          "daoyuan.worldbook.人物详情_韩月灵",
          "daoyuan.worldbook.人物详情_林妙音",
          "daoyuan.worldbook.人物详情_广慧",
          "daoyuan.worldbook.人物详情_幽梦",
          "daoyuan.worldbook.人物详情_噬魂长老",
          "daoyuan.worldbook.遁术",
          "daoyuan.worldbook.突破丹药",
          "daoyuan.worldbook.识海_神魂_精血",
          "daoyuan.worldbook.势力详情_大周仙朝",
          "daoyuan.worldbook.势力详情_南梁古国",
          "daoyuan.worldbook.心魔劫",
          "daoyuan.worldbook.人物详细_冰凤",
          "daoyuan.worldbook.人物详细_姬紫月",
          "daoyuan.worldbook.人物详细_苏媚",
          "daoyuan.worldbook.人物详细_萧婉儿",
          "daoyuan.worldbook.人物详细_姬昊天",
          "daoyuan.worldbook.人物详细_李牧",
          "daoyuan.worldbook.人物详细_萧衍_梁王",
          "daoyuan.worldbook.妖兽化形取名",
          "daoyuan.worldbook.人物详情_青练",
          "daoyuan.worldbook.地点_东极青木域",
          "daoyuan.worldbook.妖族势力_九尾天狐族",
          "daoyuan.worldbook.妖族势力_神猿族",
          "daoyuan.worldbook.妖族势力_蛟龙一族",
          "daoyuan.worldbook.妖族人物_敖凌霜",
          "daoyuan.worldbook.妖族人物_袁琪",
          "daoyuan.worldbook.妖族势力_孔灵月",
          "daoyuan.worldbook.妖族人物_蛛心儿",
          "daoyuan.worldbook.炼气期",
          "daoyuan.worldbook.筑基期",
          "daoyuan.worldbook.金丹期",
          "daoyuan.worldbook.元婴期",
          "daoyuan.worldbook.化神期",
          "daoyuan.worldbook.炼虚期",
          "daoyuan.worldbook.合体期",
          "daoyuan.worldbook.大乘期",
          "daoyuan.worldbook.苏千媚",
          "daoyuan.worldbook.渡劫期",
          "daoyuan.worldbook.雷劫",
          "daoyuan.worldbook.恋爱",
          "daoyuan.worldbook.回忆",
          "daoyuan.worldbook.灵压",
          "daoyuan.worldbook.死亡",
          "daoyuan.worldbook.人物详情_江楚楚",
          "daoyuan.worldbook.地点详情_南离火洲",
          "daoyuan.worldbook.地点详情_北冥雪原",
          "daoyuan.worldbook.人物详情_苏灿灿",
          "daoyuan.worldbook.人物详情_苏辰",
          "daoyuan.worldbook.详情人物_慕清弦",
          "daoyuan.worldbook.详情人物_温月清",
          "daoyuan.worldbook.详情人物_温小暖",
          "daoyuan.worldbook.困难模式",
          "daoyuan.worldbook.dc点数判定",
          "daoyuan.worldbook.真仙境",
          "daoyuan.worldbook.金仙境",
          "daoyuan.worldbook.玄仙境",
          "daoyuan.worldbook.仙帝境",
          "daoyuan.worldbook.超脱境",
          "daoyuan.worldbook.仙界地点详情_钧天仙域",
          "daoyuan.worldbook.仙界地点详情_青华仙域",
          "daoyuan.worldbook.仙界地点详情_炎极仙域",
          "daoyuan.worldbook.仙界地点详情_太白仙域",
          "daoyuan.worldbook.仙界地点详情_玄冥仙域",
          "daoyuan.worldbook.仙界人物详情_玖柒",
          "daoyuan.worldbook.仙界势力详情_云上瑶池",
          "daoyuan.worldbook.详细人物_韩立",
          "daoyuan.worldbook.详细人物_南宫婉",
          "daoyuan.worldbook.详细人物_银月",
          "daoyuan.worldbook.详细物品_小绿瓶",
          "daoyuan.worldbook.详细物品_青竹蜂云剑",
          "daoyuan.worldbook.详细_噬金虫群设定",
          "daoyuan.worldbook.详细物品_风雷翅",
          "daoyuan.worldbook.详细灵宠_啼魂兽",
          "daoyuan.worldbook.详细物品_虚天鼎",
          "daoyuan.worldbook.详细物品_辟邪神雷",
          "daoyuan.worldbook.详细人物_石昊",
          "daoyuan.worldbook.详细人物_白小纯",
          "daoyuan.worldbook.详细人物_候小妹",
          "daoyuan.worldbook.详细人物_古月方源",
          "daoyuan.worldbook.详细人物_宋文",
          "daoyuan.worldbook.详细人物设定_商心慈",
          "daoyuan.worldbook.详细_血海地印",
          "daoyuan.worldbook.详细_尸王转生决",
          "daoyuan.worldbook.详细_九大天雷秘术",
          "daoyuan.worldbook.详细_万毒混元身",
          "daoyuan.worldbook.详细_疑神刺",
          "daoyuan.worldbook.详细_血遁术",
          "daoyuan.worldbook.详细_替死傀儡术",
          "daoyuan.worldbook.详细_噬元噬魂诀",
          "daoyuan.worldbook.详细_血祭术",
          "daoyuan.worldbook.详细_幽冥爪",
          "daoyuan.worldbook.详细人物_嫣雨烟",
          "daoyuan.worldbook.详细人物_唐弎",
          "daoyuan.worldbook.详细人物_银黎",
          "daoyuan.worldbook.详细人物_红蝶",
          "daoyuan.worldbook.详细人物_王林",
          "daoyuan.worldbook.详细人物_楚星绾",
          "daoyuan.worldbook.详细人物_灵玥",
          "daoyuan.worldbook.详细人物_上官玥",
          "daoyuan.worldbook.秘境详情_蓬莱仙岛",
          "daoyuan.worldbook.道心值设定",
          "daoyuan.worldbook.地点详情_幽林血沼",
          "daoyuan.worldbook.地点详情_庚金剑冢",
          "daoyuan.worldbook.地点详情_琉璃净月宫",
          "daoyuan.worldbook.地点详情_五行碎层",
          "daoyuan.worldbook.地点详情_无垠沙海镜像",
          "daoyuan.worldbook.地点详情_陨圣乱墟",
          "daoyuan.worldbook.地点详情_黄泉冥河引",
          "daoyuan.worldbook.地点详情_天渊起源地",
          "daoyuan.worldbook.种族实力对应",
          "daoyuan.worldbook.妖族",
          "daoyuan.worldbook.详细人物_秦浅月",
          "daoyuan.worldbook.势力详情_昆仑道门",
          "daoyuan.worldbook.详细势力_万法宗",
          "daoyuan.worldbook.详细人物_许千寻",
          "daoyuan.worldbook.详细人物_玄清",
          "daoyuan.worldbook.详细人物_柳依依",
          "daoyuan.worldbook.详细人物_顾长枫",
          "daoyuan.worldbook.详细人物_萧玉寒",
          "daoyuan.worldbook.详细人物_苏清禾",
          "daoyuan.worldbook.详细人物_云糯糯",
          "daoyuan.worldbook.详细人物_苏绾影",
          "daoyuan.worldbook.详细人物_凌阮阮",
          "daoyuan.worldbook.详细人物_叶倾心",
          "daoyuan.worldbook.详细人物_汐怡",
          "daoyuan.worldbook.详细人物_桃夭夭",
          "daoyuan.worldbook.详细人物_顾幽梵",
          "daoyuan.worldbook.详细人物_苏珞刹",
          "daoyuan.worldbook.详细人物_霖仙怡",
          "daoyuan.worldbook.详细人物_冥霜儿",
          "daoyuan.worldbook.详细人物_楚玉璃",
          "daoyuan.worldbook.详细人物_白玖璃",
          "daoyuan.worldbook.详细人物_青木璇",
          "daoyuan.worldbook.详细人物_璃杏",
          "daoyuan.worldbook.详细人物_杜月菲",
          "daoyuan.worldbook.详细人物_慕容无尘",
          "daoyuan.worldbook.详细人物_慕容初袖",
          "daoyuan.worldbook.详细人物_慕容落羽",
          "daoyuan.worldbook.详细人物_萌梦",
          "daoyuan.worldbook.详细人物_钰仙儿",
          "daoyuan.worldbook.详细人物_青渝",
          "daoyuan.worldbook.详细人物_齐天麟",
          "daoyuan.worldbook.详细人物_风梧音",
          "daoyuan.worldbook.详细人物_秦汐雅",
          "daoyuan.worldbook.详细人物_凌天辰",
          "daoyuan.worldbook.详细人物_凌紫嫣",
          "daoyuan.worldbook.详细人物_叶婷",
          "daoyuan.worldbook.修炼突破判定",
          "daoyuan.worldbook.详细人物_舞弦琴",
          "daoyuan.worldbook.法则劫",
          "daoyuan.worldbook.详细人物_星宿",
          "daoyuan.worldbook.详细人物_红莲",
          "daoyuan.worldbook.半步超脱",
          "daoyuan.worldbook.详细人物_南可熙",
          "daoyuan.worldbook.详细人物_凤灵儿",
          "daoyuan.worldbook.详细人物_公孙清",
          "daoyuan.worldbook.势力详细_星道宗",
          "daoyuan.worldbook.丹器体系",
          "daoyuan.worldbook.势力详细_大雷音寺",
          "daoyuan.worldbook.人物详情_魏喑",
          "daoyuan.worldbook.势力详情_五色孔雀族",
          "daoyuan.worldbook.地点详情_西漠佛国",
          "daoyuan.worldbook.势力详情_柳蛇族",
          "daoyuan.worldbook.势力详情_湮丹宗",
          "daoyuan.worldbook.势力详情_灵墟宗",
          "daoyuan.worldbook.势力详情_青玉宗",
          "daoyuan.worldbook.势力详情_符韵门",
          "daoyuan.worldbook.势力详情_阵天宗",
          "daoyuan.worldbook.势力详情_斩仙盟",
          "daoyuan.worldbook.人物详情_乔梦玉",
          "daoyuan.worldbook.人物详情_元容",
          "daoyuan.worldbook.人物详情_玄璃",
          "daoyuan.worldbook.人物详情_阳宇",
          "daoyuan.worldbook.人物详情_林寒绾",
          "daoyuan.worldbook.人物详情_朱离",
          "daoyuan.worldbook.人物详情_侯景",
          "daoyuan.worldbook.长孙镜华",
          "daoyuan.worldbook.人物详情_柳青螭",
          "daoyuan.worldbook.人物详情_希夷",
          "daoyuan.worldbook.人物详情_辟易川",
          "daoyuan.worldbook.人物详情_欧阳灵",
          "daoyuan.worldbook.人物详情_黑姬结灯",
          "daoyuan.worldbook.人物详情_李未晞",
          "daoyuan.worldbook.人物详情_阴丽华",
          "daoyuan.worldbook.人物详情_九歌",
          "daoyuan.worldbook.人物详情_晏青",
          "daoyuan.worldbook.人物详情_小d",
          "daoyuan.worldbook.人物详情_白祈昼",
          "daoyuan.worldbook.人物详情_璃宫花火",
          "daoyuan.worldbook.人物详情_紫澪",
          "daoyuan.worldbook.npc人物修行",
          "daoyuan.worldbook.人物详情_叶焚渊",
          "daoyuan.worldbook.人物详情_显宝",
          "daoyuan.worldbook.人物详情_海伊",
          "daoyuan.worldbook.人物详情_柳舞蝶",
          "daoyuan.worldbook.人物详情_白疏影",
          "daoyuan.worldbook.人物详情_李溯",
          "daoyuan.worldbook.人物详情_樊月汐",
          "daoyuan.worldbook.人物详情_卡斯蒂利亚_哈布斯堡",
          "daoyuan.worldbook.人物详情_君姝",
          "daoyuan.worldbook.人物详情_代安池",
          "daoyuan.worldbook.人物详情_苏慕渊",
          "daoyuan.worldbook.人物详情_姬觅弥",
          "daoyuan.worldbook.人物详情_燕重微",
          "daoyuan.worldbook.人物详情_林素铃",
          "daoyuan.worldbook.人物详情_李铭",
          "daoyuan.worldbook.人物详情_苏清漪",
          "daoyuan.worldbook.人物详情_姜梦",
          "daoyuan.worldbook.人物详情_云初未来",
          "daoyuan.worldbook.人物详情_白倾颜",
          "daoyuan.worldbook.人物详情_顾清清"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.worldbook.core.mvu",
        "displayName": "MVU 数据协议",
        "description": "MVU 变量、初始化与更新协议 Worldbook 条目。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.mvu_update",
          "daoyuan.worldbook.变量列表",
          "daoyuan.worldbook.mvu_update_变量输出格式",
          "daoyuan.worldbook.mvu_update_变量输出格式强调",
          "daoyuan.worldbook.initvar_初始"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.logic_review",
        "displayName": "逻辑审查",
        "description": "约束回复合理性、战斗审查与角色认知边界。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.合理性审查",
          "daoyuan.worldbook.防全知"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.realm.xuantian",
        "displayName": "玄天界",
        "description": "玄天界内容开关及其完整引用目标。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.玄天界宗门生成",
          "daoyuan.worldbook.玄天界城市生成",
          "daoyuan.worldbook.玄天界灵石体系",
          "daoyuan.worldbook.玄天界介绍",
          "daoyuan.worldbook.玄天界主要势力与组织",
          "daoyuan.worldbook.玄天界核心规则",
          "daoyuan.worldbook.玄天界周期性秘境",
          "daoyuan.worldbook.玄天界关键人物",
          "daoyuan.worldbook.玄天界前期保护机制",
          "daoyuan.worldbook.内容控制开关_玄天界_二选一",
          "daoyuan.worldbook.玄天界宗门体系"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.realm.immortal",
        "displayName": "仙界",
        "description": "仙界内容开关及其完整引用目标。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.仙界关键人物",
          "daoyuan.worldbook.仙界天骄大比",
          "daoyuan.worldbook.仙界介绍",
          "daoyuan.worldbook.仙界核心区域",
          "daoyuan.worldbook.仙界特殊区域",
          "daoyuan.worldbook.仙界飞升",
          "daoyuan.worldbook.内容控制开关_仙界_二选一",
          "daoyuan.worldbook.仙界宗门生成"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.character_creator",
        "displayName": "开局人物创建",
        "description": "开局创建人物并初始化 MVU 数据。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.regex.开局创造人物2"
        ],
        "dependencies": {
          "daoyuan.worldbook.core.mvu": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.regex.core",
        "displayName": "基础正则",
        "description": "除 MVU 状态栏以外的内建 Regex 条目。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.regex.美化_变量更新中",
          "daoyuan.regex.不发送_去除变量更新",
          "daoyuan.regex.美化_完整变量更新",
          "daoyuan.regex.不输出思考",
          "daoyuan.regex.仅输出最后三条状态栏",
          "daoyuan.regex.xml状态栏",
          "daoyuan.regex.开局创造角色"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.regex.core.mvu.statusbar",
        "displayName": "MVU 状态栏",
        "description": "读取 MVU 数据并渲染交互状态栏。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.regex.mvu_statusbar"
        ],
        "dependencies": {
          "daoyuan.worldbook.core.mvu": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.聚宝乾坤",
        "displayName": "聚宝乾坤",
        "description": "万宝楼、黑金阁及其明确归属角色。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.势力详情_万宝楼",
          "daoyuan.worldbook.势力详情_黑金阁",
          "daoyuan.character.金玉满",
          "daoyuan.character.小翠",
          "daoyuan.character.万金柝",
          "daoyuan.character.万璇玑",
          "daoyuan.character.百铃"
        ],
        "dependencies": {
          "daoyuan.core": ">=5.0.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.桃花灼灼",
        "displayName": "桃花灼灼",
        "description": "桃花宗及其明确归属角色。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.character.桃幽",
          "daoyuan.character.颜小落",
          "daoyuan.character.桃夭诺",
          "daoyuan.worldbook.势力详情_桃花宗"
        ],
        "dependencies": {
          "daoyuan.core": ">=5.2.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.encounter.xuantian",
        "displayName": "玄天界动态相遇",
        "description": "玄天界动态人物相遇规则。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.玄天界动态人物相遇"
        ],
        "dependencies": {
          "daoyuan.realm.xuantian": ">=5.2.0 <6.0.0",
          "daoyuan.worldbook.core.mvu": ">=5.2.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.encounter.immortal",
        "displayName": "仙界动态相遇",
        "description": "仙界动态人物相遇规则。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.仙界动态人物相遇"
        ],
        "dependencies": {
          "daoyuan.realm.immortal": ">=5.2.0 <6.0.0",
          "daoyuan.worldbook.core.mvu": ">=5.2.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.regex.legacy_character_injection",
        "displayName": "原版角色池注入",
        "description": "使用角色卡内建的八组静态随机人物名单。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.regex.玄天界低阶随机npc注入",
          "daoyuan.regex.玄天界高阶随机npc注入",
          "daoyuan.regex.仙界低阶随机npc注入",
          "daoyuan.regex.仙界高阶随机npc注入",
          "daoyuan.regex.玄天界绝色榜人物注入1",
          "daoyuan.regex.玄天界绝色榜人物注入2",
          "daoyuan.regex.仙界绝色榜人物注入1",
          "daoyuan.regex.仙界绝色榜人物注入2"
        ],
        "dependencies": {
          "daoyuan.core": ">=5.2.0 <6.0.0"
        },
        "conflicts": {
          "daoyuan.regex.workshop_character_injection": ">=5.2.0 <6.0.0"
        }
      },
      {
        "id": "daoyuan.regex.workshop_character_injection",
        "displayName": "Workshop 角色池注入",
        "description": "让八组随机人物注入读取 Workshop 已安装且启用的角色。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.regex.玄天界低阶随机npc注入.workshop",
          "daoyuan.regex.玄天界高阶随机npc注入.workshop",
          "daoyuan.regex.仙界低阶随机npc注入.workshop",
          "daoyuan.regex.仙界高阶随机npc注入.workshop",
          "daoyuan.regex.玄天界绝色榜人物注入1.workshop",
          "daoyuan.regex.玄天界绝色榜人物注入2.workshop",
          "daoyuan.regex.仙界绝色榜人物注入1.workshop",
          "daoyuan.regex.仙界绝色榜人物注入2.workshop"
        ],
        "dependencies": {
          "daoyuan.core": ">=5.2.0 <6.0.0"
        },
        "conflicts": {
          "daoyuan.regex.legacy_character_injection": ">=5.2.0 <6.0.0"
        }
      }
    ],
    "entries": [
      {
        "entryId": "daoyuan.worldbook.npc人物生成规则",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 0,
          "sourceName": "NPC人物生成规则",
          "contentHash": "sha256:531b2723148e2818eed1798eb566ffa2ad10ea8f388b6c9aa181e66797f767f1",
          "tavernObservableHash": "sha256:52a12ad56883e7cc8eec86afeab413823857cbf10122178849e8fd2cca912f26"
        }
      },
      {
        "entryId": "daoyuan.worldbook.秘境_遗迹生成",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 1,
          "sourceName": "秘境/遗迹生成",
          "contentHash": "sha256:d18c24c9392b24c8d7793ac418af0338c72d213128ad784442fb4616c6282879",
          "tavernObservableHash": "sha256:590ef37a79ee72d31b3f5759b4d46e724feb2cdc763d982696964e9cd3272cda"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_林若悠",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 2,
          "sourceName": "详细人物:林若悠",
          "contentHash": "sha256:68d44931cfd08b51712a1096cf8b98826944b2bf6de8b631d160fb2cd5df8ca5",
          "tavernObservableHash": "sha256:38bf59e755070e84f60ba6d77bea204fe57f61b09bda153c608af14336623af2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_宫银叶",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 3,
          "sourceName": "详细人物：宫银叶",
          "contentHash": "sha256:1b42d91b876dce695f6a9098eb4ac09854431b36a99dbd47bcad0364fc4354c6",
          "tavernObservableHash": "sha256:31e01cbac75ec908179d567334252feb3032a34c7698bc1f770b65121c03c37e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界宗门生成",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 4,
          "sourceName": "玄天界宗门生成",
          "contentHash": "sha256:740f693e382d3f9702e78d0399784cb8ac8079a70c9586b62dce5ee2b13ed7ce",
          "tavernObservableHash": "sha256:3801b4b2eb584ac0c62e259a7fb9dd46995d43f62e9df050ce0e9ae74bc87aa0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界关键人物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 5,
          "sourceName": "仙界关键人物",
          "contentHash": "sha256:85b76b0c0d723ed1020453c5c8f90de9a97111ce20ed913f9d45aab6697e0ebf",
          "tavernObservableHash": "sha256:7cf61a81d39c465434be5b53a65222925eb8848b8c0f9aed76dc7e0e274cbeaf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕欣心",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 6,
          "sourceName": "详细人物:慕欣心",
          "contentHash": "sha256:61b1391a6088d1877bcbeef8cc7f5590d02ba56912a4b6c9eed86cb7f3382ff4",
          "tavernObservableHash": "sha256:af083ebf3746e82b1f41b94f6c2fa5f516ebbca3267559e02c5e5f5bc069b1cd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界城市生成",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 7,
          "sourceName": "玄天界城市生成",
          "contentHash": "sha256:7f63964e6fb9a84077cff00ca1244ff187525df379a144b5e1783fe9fa1261fc",
          "tavernObservableHash": "sha256:18dd8cf67820aec5149796746370a7e8146b1764a83ffd929b751e7757ea0edc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.功法生成",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 8,
          "sourceName": "功法生成",
          "contentHash": "sha256:40f58baa8583d0d89875afeea5e3595cc418279c5082657dd6f0aafecc8ff0a3",
          "tavernObservableHash": "sha256:7b25606e1d67075549ddee6f0e0472cafed8e370dd6b67f09f5e229369693495"
        }
      },
      {
        "entryId": "daoyuan.worldbook.机遇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 9,
          "sourceName": "机遇",
          "contentHash": "sha256:261cb24de6bb8ff6026cde804cd1ed63d788dc13ee59034b25e51aaab6e1faee",
          "tavernObservableHash": "sha256:0a28283b2e8ae121729905b57a231a7629efe5c546c9c9474219737ca3cbdf2f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.境界",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 10,
          "sourceName": "境界",
          "contentHash": "sha256:506af6e0015d1c9dbbe31d174b82e7ae39eb894bea3105faf834fa9072f1472f",
          "tavernObservableHash": "sha256:b72297af402bd2174c7bd1f4a0e4827e95024a923c173a366f47f65719353548"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_青衣",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 11,
          "sourceName": "人物详情：青衣",
          "contentHash": "sha256:95d759943ca069f51a111985064b4a4d4034cd82f533bbdec263284f3d8dbac1",
          "tavernObservableHash": "sha256:69c25ac338929732232dc9d3c7684098e29f2a0ce9203da8823c422500352a6f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.礼仪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 12,
          "sourceName": "礼仪",
          "contentHash": "sha256:50e98ba1b28086eb8aba6c44a5ea93e0b82139b128bf0e05b1586947728f5f4a",
          "tavernObservableHash": "sha256:3fe6dc229a053c3b6856a44a9e6a8826d532cf257aa25fe077437f1f932b131e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.战斗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 13,
          "sourceName": "战斗",
          "contentHash": "sha256:bb103a7b31f524db75dbe1841dc7035d3b51dd1fbb1dec3ab3f21377115edd85",
          "tavernObservableHash": "sha256:a9ef8c368cbe1599a18e9d93c89c600f2c85fbc2ec9f5d34239812fc7dfba602"
        }
      },
      {
        "entryId": "daoyuan.worldbook.神识",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 14,
          "sourceName": "神识",
          "contentHash": "sha256:e1f3c9b0337364f7affc3344cac2cf9f18552f5f31f57f7863f316b8fb611b5f",
          "tavernObservableHash": "sha256:d766b93f9b2ea5e598697f2a9e0b0e251caf0432859390bc6b77035eb5157b20"
        }
      },
      {
        "entryId": "daoyuan.worldbook.器物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 15,
          "sourceName": "器物",
          "contentHash": "sha256:c222c47e66b4bf4da7160196eeb4419df78f9eb6e467f2a034f9700a49db6823",
          "tavernObservableHash": "sha256:7145f25e09596a11e73acc186d49796a0fc4642ec6fa8e8673c04468e46f5b6f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.状态栏",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 16,
          "sourceName": "状态栏",
          "contentHash": "sha256:800e4b0f3f4d206ff2c6ca89e8fdf48d1e94b4b4c6aea798c6b3f8595590ffe3",
          "tavernObservableHash": "sha256:e1b7325c2248d7ddacc391f37ade1200e1e0affafb931857e1a43e52af7ea913"
        }
      },
      {
        "entryId": "daoyuan.worldbook.具体数值",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 17,
          "sourceName": "具体数值",
          "contentHash": "sha256:b6dfdafa8c227593b4a6692cd8b063cfe64d5c44d655af5c41ca79f938aaf2ca",
          "tavernObservableHash": "sha256:33c9a35ce4dc38d1c58573e4c87a02ed25461c444a86d30543cba7a4caa8dde7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.灵根",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 18,
          "sourceName": "灵根",
          "contentHash": "sha256:d0892a7227462b170305faf16579c3030726ca4440cac0e485f53b37a94535fa",
          "tavernObservableHash": "sha256:97df32d4c34583b80cf9f08a2960a4fac15a17d4c9df1a0cf7e188041891d670"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界灵石体系",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 19,
          "sourceName": "玄天界灵石体系",
          "contentHash": "sha256:1c39ad57ea0e2a1682b990c094f82724ff591cc5cc7d9524aaea9b0afc21fd3c",
          "tavernObservableHash": "sha256:6d2e2a8f29e1d80563bae9ca6595dd74aa1be7ccfcaee1c1ab4eb12a8a148af0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.黑暗森林",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 20,
          "sourceName": "黑暗森林",
          "contentHash": "sha256:29472839a25939b538751dabb08143f19fd3375276b53c39cee24a8ab3c8d60b",
          "tavernObservableHash": "sha256:e511b463449244c5be3303de61fd17c912bd0b7e8c1d4506ac3eec435e22c702"
        }
      },
      {
        "entryId": "daoyuan.worldbook.时间",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 21,
          "sourceName": "时间",
          "contentHash": "sha256:51b0596e3bd7c22b39006ad502254352d3ccb8a4df7fba891b8913a7fbccd5ec",
          "tavernObservableHash": "sha256:6cbf350cd4b752b1f64486801db413004f545737d9efbab8a76dcaf818df5505"
        }
      },
      {
        "entryId": "daoyuan.worldbook.合理性审查",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 22,
          "sourceName": "合理性审查",
          "contentHash": "sha256:eccdc51dba13e8e8f532364c652ed0b1d043f17e52c0e459b47bed973af5e00d",
          "tavernObservableHash": "sha256:837923abcebdb6563ebec1ac28cc182429d0d4c37f9547d7bd94a49c294b035b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界介绍",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 23,
          "sourceName": "玄天界介绍",
          "contentHash": "sha256:65a36d7679e929ebd520c8d67df0057984b65aa919eed5760fdc923b87805349",
          "tavernObservableHash": "sha256:b0e8c7af1e27fa0b02202e6ee68a55594564c003021cc9096d997374ee2fcc27"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界主要势力与组织",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 24,
          "sourceName": "玄天界主要势力与组织",
          "contentHash": "sha256:b1dbae3b7c20fa83d119efe03d56e58cd2162ee009f3165983b4ee8bee1319d9",
          "tavernObservableHash": "sha256:02f9c1ae42916aa4ec8d43687619b2328afaa2de96130b668ad6c7f3ac28d9ac"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界核心规则",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 25,
          "sourceName": "玄天界核心规则",
          "contentHash": "sha256:2a6bad6448f1b7c5c9779bfed9eaf7e2e15ffa4330a2e4ff2427923d6e09f5ae",
          "tavernObservableHash": "sha256:845edd30dd792a9259a2662e05412cec720b18ab024d5bb166c7df512c1185e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界周期性秘境",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 26,
          "sourceName": "玄天界周期性秘境",
          "contentHash": "sha256:b24c53f6eac4c72de400eb49d345ab4b0c127a82dfe9a541f2ca7bae4b7f93fd",
          "tavernObservableHash": "sha256:7000e9e9cbc5c0c5c69d585a30a896cf0689a2a01f0ea3c9b0262206983b0b0a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_中央神州",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 27,
          "sourceName": "地点详情：中央神州",
          "contentHash": "sha256:44d418f2ca24435f955e90eee3f2b61e825ba49ac9b1ef72548db65bc65f5168",
          "tavernObservableHash": "sha256:98e84c5b7943539f67af8d1e26b9105d4d68691d4f5cccb4ed0e4cde62284bc0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_广寒宫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 28,
          "sourceName": "势力详情：广寒宫",
          "contentHash": "sha256:eb8480a826d9e602ad390ed81a4979ee2c525f1fb1628f65c231f0f01b8ab12a",
          "tavernObservableHash": "sha256:48803612c50ab864cd0f06ad7fbfa9200dddbf78900af599d4ef2f92c8f79673"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_天机阁",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 29,
          "sourceName": "势力详情：天机阁",
          "contentHash": "sha256:a43e1cbb1cb5f81d6452edfff6c9271ca4731175269f8b8cb57d1fd7342dfedc",
          "tavernObservableHash": "sha256:70e394d82083b88946dc252419fc626a49448c4965068329159c8457abbd8d18"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_太阳神宫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 30,
          "sourceName": "势力详情：太阳神宫",
          "contentHash": "sha256:01b943169b8f48f4c12c012980812728eb5647e4f95a0f79f2b4a1f6ad925290",
          "tavernObservableHash": "sha256:bb10988df6c37c92ebdc3e48a89b246e1dcb4dfa53102b31da80b70f70bb2582"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_蜀山剑门",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 31,
          "sourceName": "势力详情：蜀山剑门",
          "contentHash": "sha256:4d70dcb0cf19386e9d26e16010095bd4e9eda593cc7fd9822ed7ff8b36329061",
          "tavernObservableHash": "sha256:7a2132eb8ba160c434f2e54a8578574f779c3875c3c92772f3ab75dae632c29c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_血神宫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 32,
          "sourceName": "势力详情：血神宫",
          "contentHash": "sha256:c2677b85978e2ad37ce5abfa522089463419052bfdc920fe8cd543ae3d4c3b57",
          "tavernObservableHash": "sha256:8e1835feeb4de86ef745fc9c92c621aed3c9ce67e076f5d2bbf4b40b01fad907"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_万魂殿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 33,
          "sourceName": "势力详情：万魂殿",
          "contentHash": "sha256:6e3379107a270072e0cc850c9443956fe8fc3d8149f1ffae3824130b2abfdc29",
          "tavernObservableHash": "sha256:3b162ca52a0661adf34ff79412875c30b2d129558a2649a064119964b60c17b8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_合欢宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 34,
          "sourceName": "势力详情：合欢宗",
          "contentHash": "sha256:ea2e894f9123353a530027bf3d81422fd38dbed26ebf633983e1493edb88c719",
          "tavernObservableHash": "sha256:1d0ae7f2c079b2c6a441271d5a01ef9d261d483a73031c2bd19eadc5a621d510"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_尸魔宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 35,
          "sourceName": "势力详情：尸魔宗",
          "contentHash": "sha256:e1602da1b1eba8be63d89c1c32f9c397bf1954d210a8fb802a34506c1b0debb5",
          "tavernObservableHash": "sha256:f34ab9297185417d41e3724b92301ee49a13fdfa19d63c8e86048aeff3182420"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界关键人物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 36,
          "sourceName": "玄天界关键人物",
          "contentHash": "sha256:b6b694835183a3f8bd1bb894a6fae335318b48c42bfbeec4d5622bb7b5f6e1af",
          "tavernObservableHash": "sha256:968d4651216d4cd7e523844dbf301fcc88622eb44b92e6ebd6260a6f6b7df54c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_幽悦",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 37,
          "sourceName": "人物详情：幽悦",
          "contentHash": "sha256:8a4210bc9953c97fa23d36791633cfd0fb4d111e97db421850e9c1f84d657f31",
          "tavernObservableHash": "sha256:0c95d5261a84702d1519f78a6476ca5bda4dd6674553d3a579efeef8e075328b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_凌月",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 38,
          "sourceName": "人物详情：凌月",
          "contentHash": "sha256:5be38b1749d75e25df59b03a4fba277fa9fb3122f42e0662f4bc5d2486fb6afa",
          "tavernObservableHash": "sha256:0accefccaeaad0d1ddf38d377a0e1ef9656c4b2ff6f8f811c9031d11eb47b862"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_阴罗长老",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 39,
          "sourceName": "人物详情：阴罗长老",
          "contentHash": "sha256:32f6674627e31e144fc2e040b7c93fa44ef141c335361bbd9e9702efe48a6f42",
          "tavernObservableHash": "sha256:e4b470800d9cca24896a86152c7d1b3220bea9f14ab2c96780f031f517eeac0b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_晚絮长老",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 40,
          "sourceName": "人物详情：晚絮长老",
          "contentHash": "sha256:b2d93f1b49421f8b47a75ed18ca15819f0b1f95d1aa4c711f5c8d82571063a47",
          "tavernObservableHash": "sha256:488cd32a4e983012c816aa1098a58a350a758cb0678234e34cf15ecbcbe6e61a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_瑶汐宫主",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 41,
          "sourceName": "人物详情：瑶汐宫主",
          "contentHash": "sha256:30c01d77e894b15fc42bfd596c18e18d86ed0236ad6f26501afc20dca49e30f2",
          "tavernObservableHash": "sha256:1419cc820bb6206cf0971874b2fcebc284bb9debdbeaa7a8006b29e68993f49c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林雪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 42,
          "sourceName": "人物详情：林雪",
          "contentHash": "sha256:782389cc395babd5fb0f678a4422176fe6bbdda35e6fcf8300fdee54b7c38c2c",
          "tavernObservableHash": "sha256:82c172ce6af54e4e84215ca840c76992c81700224a8a752500908d928fa421ae"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白薇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 43,
          "sourceName": "人物详情：白薇",
          "contentHash": "sha256:c669087baaf0b68044245ac3d75cd70a7c31dc215e7a97d4e2b28e072c628df9",
          "tavernObservableHash": "sha256:df56e855cf14094376632bb45dabbd47a2701e3b9430abcdd353452caf003ae9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏清雪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 44,
          "sourceName": "人物详情：苏清雪",
          "contentHash": "sha256:aa6f158fd37b0e3dcaae2307de7820492ed4d69bd46851e737e992c450a2fe1d",
          "tavernObservableHash": "sha256:a19d1c7a090be828255e38a9fa51b283aa0771c95f6ee27d95edaf664e283f03"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_玄虚掌教",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 45,
          "sourceName": "人物详情：玄虚掌教",
          "contentHash": "sha256:12f0f6516ce828c0567a5ec123f0d7a07f63616da49c7246ba3fb987de55294f",
          "tavernObservableHash": "sha256:90490307b4e93034f61561f1587eedf4852506729e79b2b03ff1fcd702ecc48e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_陆雪琪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 46,
          "sourceName": "人物详情：陆雪琪",
          "contentHash": "sha256:faf4263689fc53a485257f6c55364d9f60682ac3c1326d65af2d21968e986895",
          "tavernObservableHash": "sha256:d8910931547a0e512dd0e0bc7e8614a25ff815af2a3cb6fde6f9578e6ee706b2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_紫薇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 47,
          "sourceName": "人物详情：紫薇",
          "contentHash": "sha256:05eae03ae1318bd8d68d64a7703d30269a6dddd842b05b3e1e51b9189a611e50",
          "tavernObservableHash": "sha256:34fb7f469ada35b4c0f506839f659b066b1a2b35dce6956acec6f44898b1551a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_曦和",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 48,
          "sourceName": "人物详情：曦和",
          "contentHash": "sha256:46aeb4435e71a4f3951687e059e538097bdafb72f7b6e85b60ffca55cab4d0ba",
          "tavernObservableHash": "sha256:900a6acc21cfe5609fcbd5cc7b7c58d092154f6bb32b4e3d0a5544e0c69b607e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_血神_绯月",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 49,
          "sourceName": "人物详情：血神·绯月",
          "contentHash": "sha256:0767420434db616a8973cd83ef3438421a7f6947071b72a21c7bf414a4e41def",
          "tavernObservableHash": "sha256:2ed4e7eb432fa1da06a5cad79a70957f26e521476ea99d3b43eae4038e27a138"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_天妤夫人",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 50,
          "sourceName": "人物详情：天妤夫人",
          "contentHash": "sha256:0d8fdebf3fde326d2b89137d0b1446e461f7e61d8690fac48c2f21482f353aea",
          "tavernObservableHash": "sha256:6d89a396b5e13c88506c682c7ec92da6ec9f3152baa7da4cfa942d9f2e4de2d3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_叶清",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 51,
          "sourceName": "人物详情：叶清",
          "contentHash": "sha256:56c5ef31081c317cf0914488ad73add2c7ab22dce047f1b7a78502905c7ecc12",
          "tavernObservableHash": "sha256:ca836008bb5a3989518cd0ac5213e3a72dc6c6604a9b0d7cb41b45e66d9a570c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_龙傲飞",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 52,
          "sourceName": "人物详情：龙傲飞",
          "contentHash": "sha256:3ffceea345fd98bf2a1a2f1b254cf0713c0c1644ee1df9ed2eea26c213acc0bf",
          "tavernObservableHash": "sha256:a59e47212aaadbf18d176e6101631673920c1233384309cd5ab16c0e0e412ab7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏沐雪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 53,
          "sourceName": "人物详情：苏沐雪",
          "contentHash": "sha256:267c22ddd9c40fabc8eb19289fecde3df3ac21dc805cbf4ea63b820ccf82b89f",
          "tavernObservableHash": "sha256:0d206736d9d579022c0fc95bea9b85c1da304b6be93a5c70ad6512361870767f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_叶冰",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 54,
          "sourceName": "人物详情：叶冰",
          "contentHash": "sha256:5eb52416b898a7b0110d6613c98812f78e74df91df7c561577c14302304a96b5",
          "tavernObservableHash": "sha256:924d7e28dc52b0073dfda25d6ad07430bd5ead5072ce21f8561400c6e3c06b27"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_炎帝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 55,
          "sourceName": "人物详情：炎帝",
          "contentHash": "sha256:67a58f65087c73d54125ae61bf2ad8a986cd47a3691e716bdd7dfd57b117aff5",
          "tavernObservableHash": "sha256:3183d58db56eddb1d4d460fff9313bcad800f10d5c5d450b94689e197b0b0f94"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_秦心",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 56,
          "sourceName": "人物详情：秦心",
          "contentHash": "sha256:1fe966708c8038c36ff5be8ce56f6eb3caeac09d43016df8cb3e0b740eea78fe",
          "tavernObservableHash": "sha256:f707e47fa097d38fbc079862be713ef351ab0da5f20049955d264f29c2c09408"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_红绡",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 57,
          "sourceName": "人物详情：红绡",
          "contentHash": "sha256:4488b0c9ab4994213b0bf590439ebe34996aed7722495e8a00454634f0ee1302",
          "tavernObservableHash": "sha256:737ae79cb4e71f2adae5060e1c0919b417938ea323ee744a2c692c30fdee7d23"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏琉璃",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 58,
          "sourceName": "人物详情：苏琉璃",
          "contentHash": "sha256:f669e0ff2b64c3aad51d101db3ca28a3a481e133ffeae8643041b086d74b63e7",
          "tavernObservableHash": "sha256:2bd41fe97ce4f8e814aadb4b0082f7a303b36882d5532ceb6b7cb3fd8cbae8f9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_秦无夜",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 59,
          "sourceName": "人物详情：秦无夜",
          "contentHash": "sha256:5e8541c090fd5a897cdf494a5f09fd19d0bbaf6c8cd2478b607b5d9613fb934d",
          "tavernObservableHash": "sha256:e792efdf6f056e9d780840badc0325713dbe0f5334628a97f35167fdc031bc5a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_云舒窈",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 60,
          "sourceName": "人物详情：云舒窈",
          "contentHash": "sha256:d67fc76eba07c777c077b7461a2ca435d8bdf46017ee31849c59fc263431a80b",
          "tavernObservableHash": "sha256:632a4c15ec1b122269f6104fbe7de9f0b613d88b5b62a37db0bb8a7e851a8cb9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_大衍长老",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 61,
          "sourceName": "人物详情：大衍长老",
          "contentHash": "sha256:49356673866a40ac167010561042dd4f1bba33f2bfea15c0ee996e15202f127b",
          "tavernObservableHash": "sha256:062a3561bf873aff8d77ef305baaa82417bae3ae202a3b897b51370447db726a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_烈阳长老",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 62,
          "sourceName": "人物详情：烈阳长老",
          "contentHash": "sha256:3cab80617c6f3acacbe69b89cc304ad1a704af1f6b316c100bd52c5629c7b252",
          "tavernObservableHash": "sha256:0dccdf40055ecddd43c6b1ef0fcf5a15065a43ece34b7f61baa3074ba3bc694b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_构军",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 63,
          "sourceName": "人物详情：构军",
          "contentHash": "sha256:4977e7c192a9422d34bffec1e9f57bee238f664a2aecd82b5fae48cb98185923",
          "tavernObservableHash": "sha256:87a2778c4910193a0da328e7a303d7f74f5521cbb48c8b4c49b2fe788ed9b0d6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林欣",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 64,
          "sourceName": "人物详情：林欣",
          "contentHash": "sha256:59a563846d7384b9e4d9e3c5ad6e8f1a1a224f0f57476bbbbc5bd9569a9f938e",
          "tavernObservableHash": "sha256:96bd27edd84b6105b13959e25ed474634af154ee62d7e1f64eef1f4cc7503041"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_慧空",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 65,
          "sourceName": "人物详情：慧空",
          "contentHash": "sha256:ed92f91d4c9e8e66551c1c3e8031a03eccde54b324d6099ecbebfa26456acc0a",
          "tavernObservableHash": "sha256:1a6fe6e7e0e3d06e4c5797a7f63fecaa90b4682e0172ba63a586d932c5720e24"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_般若",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 66,
          "sourceName": "人物详情：般若",
          "contentHash": "sha256:b1cc5d1c8740a72e98d444969120efd86421de67701acc12f4b9c27cbb604e3a",
          "tavernObservableHash": "sha256:563ea15c9a027c9d77c902f1d2efe0f7dd1a13d4837908793568f0193c139f5c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界天骄大比",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 67,
          "sourceName": "仙界天骄大比",
          "contentHash": "sha256:2f94ab91eefaf32545b078900fb7da7a6d8ac8938ca376f870f2c2ea42153ede",
          "tavernObservableHash": "sha256:7b82faa293304aa63d785ecb96daa5727e25c036cf43feb3a36bfd827018d501"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_韩月灵",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 68,
          "sourceName": "人物详情：韩月灵",
          "contentHash": "sha256:487bd52abe2cd48d6a1f8aa5092bf17a1c542a2c9c937d5bc07af1740b9c5f9f",
          "tavernObservableHash": "sha256:e7ccc14106eab00ac35bc33889d02d1cb12cf7d18fa0f3a52bc24a65db783b8d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林妙音",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 69,
          "sourceName": "人物详情：林妙音",
          "contentHash": "sha256:0d3272d17a82ce48ceca242333e7454da166cf7c207930427454918e7e43ec79",
          "tavernObservableHash": "sha256:8b2b4db5c42dc480c8e4d8893e2e0105e0e57837142c673e9c3e00736296749d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_广慧",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 70,
          "sourceName": "人物详情：广慧",
          "contentHash": "sha256:d3cb22a27ccb7a7aba9621fa3d7da64834bfef60a03a2b1e121b68efe1defa9a",
          "tavernObservableHash": "sha256:a6d484ba9200b68ddceec60e01498279a1abca86793523d26b34e3c102ef7aa6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_幽梦",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 71,
          "sourceName": "人物详情：幽梦",
          "contentHash": "sha256:54d1cf78c3ecd3403f3af69d52fb614aebea3317246a60e235d4134b60b86499",
          "tavernObservableHash": "sha256:d97a6126f42a3c349c0653d899e44ad336ec723e1b24e287c207f148e5b316db"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_噬魂长老",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 72,
          "sourceName": "人物详情：噬魂长老",
          "contentHash": "sha256:7e39ea9e1e40d133674699b73dce9abf22d21540b3e7cddfb579ef74902b4a1b",
          "tavernObservableHash": "sha256:dcfef85e5647c8f808b306c74e0854ec8442001c43dfdae35009ee56de4b027a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.遁术",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 73,
          "sourceName": "遁术",
          "contentHash": "sha256:00ee8b4e74ca3ea828414e183bdaeeab673dc10a3c39b0c8d5cdb6bae8b626cb",
          "tavernObservableHash": "sha256:487d10e9dab3cffcfa625fa4a83abab7e59adf87673c6920c9d62fe9c5c87aba"
        }
      },
      {
        "entryId": "daoyuan.worldbook.突破丹药",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 74,
          "sourceName": "突破丹药",
          "contentHash": "sha256:3320a6b32deadf2b5c4c71a0be5849b94d396309f01396e09c71f30ddd6ff65d",
          "tavernObservableHash": "sha256:c77800ddea1873123f9a18de833feb05f484ea877fb967e3a35397a8b506892a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.识海_神魂_精血",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 75,
          "sourceName": "识海、神魂、精血",
          "contentHash": "sha256:a0ef7ab7af9228c0eff2531fecb7bc4fe0315981b7d39401ca84d55e85f03081",
          "tavernObservableHash": "sha256:10bfec8d12bf72f25e0835b95e717d489a75e4076f18bde2db2f17cdaa18d23d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界前期保护机制",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 76,
          "sourceName": "玄天界前期保护机制",
          "contentHash": "sha256:aede0de4676526141758e28c48e06445356cf2406f451ab484a61321d697bb32",
          "tavernObservableHash": "sha256:6e6f8cc28e0d3bb2e692bb963f014d2d6355d52f10af55f736980fb23db80900"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_大周仙朝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 77,
          "sourceName": "势力详情：大周仙朝",
          "contentHash": "sha256:5350bc6138a777db62c2327d39facd94f66d4c1dd4ed30fb9a2764fc749661d7",
          "tavernObservableHash": "sha256:7c36174dbd8ea7d395a326823a3ed2a816a71784df4500e0ccfb80cff3670fd5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_南梁古国",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 78,
          "sourceName": "势力详情：南梁古国",
          "contentHash": "sha256:7d8263236156c92f4dcf651230ba9b140efb4e9a126d2e1ff16cb662e044de21",
          "tavernObservableHash": "sha256:c7f54bd80d5ffd929f9cc8e3f15b42d77ccf033efb98b6c5229cc1f86f2113fa"
        }
      },
      {
        "entryId": "daoyuan.worldbook.心魔劫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 79,
          "sourceName": "心魔劫",
          "contentHash": "sha256:4d47088b2985f3361af28408f5b9a709731f82630bc6cbb9e51e70950fa49771",
          "tavernObservableHash": "sha256:86c2cb90b13ef6d82eb8674a980a4eda2be0451779864764c55c83925bb9d7cc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_冰凤",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 80,
          "sourceName": "人物详细：冰凤",
          "contentHash": "sha256:643ce243e158b29cbaa20216c8524c7c8eb998dd788989208945369e1d6037dc",
          "tavernObservableHash": "sha256:e3f2d6430e9c599b17215a67d5b478b26d1d6f8c2ae1691e1bc2cd00609ab2dd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_姬紫月",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 81,
          "sourceName": "人物详细：姬紫月",
          "contentHash": "sha256:734f74352474bd35d15664890ef6fc3ede3aeeeb16add8f50d3a4bc1b3fa268c",
          "tavernObservableHash": "sha256:aeaf3aa6ea75438e8d85f60332498f3a6001bde01290908a9997f0deef304936"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_苏媚",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 82,
          "sourceName": "人物详细：苏媚",
          "contentHash": "sha256:a1033abc7ba83d4c8c92fa15578a96828e2997eec51f29c6dfaaa2f458e194ef",
          "tavernObservableHash": "sha256:eac5e935e25ccb4029e1af0fbf697261f1b751fe8a1c310e43d2fdea30168675"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_萧婉儿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 83,
          "sourceName": "人物详细：萧婉儿",
          "contentHash": "sha256:c34c5b9738962ca5227db6139ac26be21bee17fbc50d9329b5857f58b8c7b2ea",
          "tavernObservableHash": "sha256:af3dd1a6087ab5df674fe86cef2b3804fbd6196fa5d5b23be11e926720e3a15f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_姬昊天",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 84,
          "sourceName": "人物详细：姬昊天",
          "contentHash": "sha256:370c7b475637042644fadd989efbad59f50b8a94f47e5f1785e95be1bbae2bb1",
          "tavernObservableHash": "sha256:33ab7c9d211a281388a2f08372f13015d0755d62e5ab7e886468c63b96ee61f0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_李牧",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 85,
          "sourceName": "人物详细：李牧",
          "contentHash": "sha256:60c7329a29c440e434b58a2cbfc77b2bd307fc0a6e48f5c881e05f5e351672b7",
          "tavernObservableHash": "sha256:fc354a8ec9d11b6451cc444be63357e344092a7f9b9e46d460577c8efdebc1e7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_萧衍_梁王",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 86,
          "sourceName": "人物详细：萧衍 (梁王)",
          "contentHash": "sha256:5b514a1360994dcc39e996d56c353cc2e4fd49da279c3e963a413e9214745a08",
          "tavernObservableHash": "sha256:e6df96a3f81b414bed8064108c8514e2a8b38c9d0f9a78bb61cc3c1a58b67bdf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖兽化形取名",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 87,
          "sourceName": "妖兽化形取名",
          "contentHash": "sha256:740b6de1816554d181e4aea936f2e9b257973169c8e87cfb2b631805952ae9aa",
          "tavernObservableHash": "sha256:c33c24d321b6bcf2cb1a0fa244cc7e7879736576454cc6d34f9a07d5aee165bb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_青练",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 88,
          "sourceName": "人物详情：青练",
          "contentHash": "sha256:da6955403c1082a6061fa6980b54f66cdeccbf283ffdd4c5c8edfc83f5f5a14c",
          "tavernObservableHash": "sha256:14d2c6c341056028c5a8e216f78fa4c0ac4c67602a0c0a7ae09f9707d53581cd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点_东极青木域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 89,
          "sourceName": "地点：东极青木域",
          "contentHash": "sha256:f0b09ee03ad7214a5b7d1d943367857abfa2d31691d25451ad02394a42ffb7c0",
          "tavernObservableHash": "sha256:f1c992e64d2f34326f963e4e559c21ff3da80f936362eee58e84ad0d1b765609"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_九尾天狐族",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 90,
          "sourceName": "妖族势力：九尾天狐族",
          "contentHash": "sha256:8d548895399f1f4bd6c97f07a688472385caaed6c15acf68a88363c85fa29060",
          "tavernObservableHash": "sha256:937853b0a4f1aad7a54ec2ce3ce15e60526a64634a20ef96270af73469d3f782"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_神猿族",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 91,
          "sourceName": "妖族势力：神猿族",
          "contentHash": "sha256:0ed4d1e212da51de531337b526698588580578fb62790420d2659b616a4d9d4e",
          "tavernObservableHash": "sha256:a0f2d924d46a83c5ee07b4bf612d8661b641ef972a645e06adcc80deb54c7173"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_蛟龙一族",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 92,
          "sourceName": "妖族势力：蛟龙一族",
          "contentHash": "sha256:398344941b99dbd8abb491352344f40e49ec21591ac104681ecd57b594b70306",
          "tavernObservableHash": "sha256:327072be44325b1888487f2866ca653c1004bea4c933ac1c6e0303f7a8a31d79"
        }
      },
      {
        "entryId": "daoyuan.worldbook.内容控制开关_玄天界_二选一",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 93,
          "sourceName": "-内容控制开关-玄天界 (二选一)",
          "contentHash": "sha256:9d7c1a7570a45249c9fe5df1cbbd3def6b5076d9e2db15792a0152f8bdfdc353",
          "tavernObservableHash": "sha256:925b5b68b0f33c8bcfc108a33db940fef22a0625d1695b685759c6d6efc09424"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_敖凌霜",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 94,
          "sourceName": "妖族人物：敖凌霜",
          "contentHash": "sha256:cd026255b3f20e402290b428a6b5e02f720a0e452985eabb934506e60c816baf",
          "tavernObservableHash": "sha256:aea3cd490220401b3399894c55fe36afc0d3c6b8d1da8f157748f651de43a8be"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_袁琪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 95,
          "sourceName": "妖族人物：袁琪",
          "contentHash": "sha256:373ff972b0cb19323d95b7d62ff8dba34d1f77569f989cf0140d02695022894a",
          "tavernObservableHash": "sha256:c270800222600ad24f14dd9d01c04a3991f403869054392d8b16408934b98ada"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_孔灵月",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 96,
          "sourceName": "妖族势力：孔灵月",
          "contentHash": "sha256:1c6507ee1d526146d49878cadda3935182cb32b3bcfa3590d4d46d3c7985d29e",
          "tavernObservableHash": "sha256:3a7ed7b42d8c348f87b3dffc405bb9bd7a4edceab7328d9f8710092ec6bb90ba"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_蛛心儿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 97,
          "sourceName": "妖族人物：蛛心儿",
          "contentHash": "sha256:43234fc50dedcd40bb23e9d0c2bfd0d68ac249f02fb446e0626a020a42a92018",
          "tavernObservableHash": "sha256:88a2e52f1aaef86620cd4c97e4701d222c12a070a4fde84a3c80e18abfe8a66f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.炼气期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 98,
          "sourceName": "炼气期",
          "contentHash": "sha256:1df032a0854d1ca0cd47c47aa1a58cf7c2ebf636840d9b93353e026ad884555f",
          "tavernObservableHash": "sha256:f2f7df1b1df50d3dd97ad8532742884a591042f599a220a4c72fb661db4faea1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.筑基期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 99,
          "sourceName": "筑基期",
          "contentHash": "sha256:b3f3686563fd18b4022b67f615a17a6b45069d99d055e506cb0813bbd390d412",
          "tavernObservableHash": "sha256:b748273c69c9125db4bcfe5029d045ec82f16e3bf25f850c701d803d3b2dc7e8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.金丹期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 100,
          "sourceName": "金丹期",
          "contentHash": "sha256:f0ce0594f6ac7a84a17731a2da647659f0f6f2901b586ce3f48150e242a7eb8c",
          "tavernObservableHash": "sha256:8b34ab462fda43938df8e1bac2caf6c3e517f6c4eacf14850bca0bda11044676"
        }
      },
      {
        "entryId": "daoyuan.worldbook.元婴期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 101,
          "sourceName": "元婴期",
          "contentHash": "sha256:0bfe693ccf5194319422821f166ab4a00ea71ec20263b47ca113fec275aeebb4",
          "tavernObservableHash": "sha256:cfdbf6936b913ef983e906e0334efd8cbfb66bdf985666e8d1462adcb76982d4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.化神期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 102,
          "sourceName": "化神期",
          "contentHash": "sha256:93d6e07bd0f734cc0ec06641f2c86dc940a13f642653c9015d87d0e819364d01",
          "tavernObservableHash": "sha256:f5df87e0a0e82fdce4360f165597441b54f0d8b6eaa1cc6b7f8cb6dae6ae5c87"
        }
      },
      {
        "entryId": "daoyuan.worldbook.炼虚期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 103,
          "sourceName": "炼虚期",
          "contentHash": "sha256:7fec77040adf7cb6f0b0dccf6e8fe31007b7eb78714a910dab776d64e8af6ba0",
          "tavernObservableHash": "sha256:2ade753c9c6694f9049b2657f8efc8619872d47f273bac7f87c973d5f57f37e0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.合体期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 104,
          "sourceName": "合体期",
          "contentHash": "sha256:0ccb5b8865e7ecf5c7da9fe9d4443923b6adc1ea36c6d100cbabbe5f01f5dae6",
          "tavernObservableHash": "sha256:8fd664fd922a3e1e0b03c0620c69d6f419b94e59d90deefd1591bdc7f82eecb5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.大乘期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 105,
          "sourceName": "大乘期",
          "contentHash": "sha256:3b3721ebace5d8878c625c5c648a53c0f4999d92d4863f0b8c7d3254705fb34b",
          "tavernObservableHash": "sha256:ac7ab19c5873d344d12f28d90a9f0f1b3e2a6635efb2f2e5d2a83f9461319210"
        }
      },
      {
        "entryId": "daoyuan.worldbook.苏千媚",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 106,
          "sourceName": "苏千媚",
          "contentHash": "sha256:ef2b752b02bf09d78ac157848f67c7fc844ca56f659870af602af6305b1fdde3",
          "tavernObservableHash": "sha256:29648925ac6a6257874ee0b67887359e2b167590a6a3f83a734b87b7281b3101"
        }
      },
      {
        "entryId": "daoyuan.worldbook.渡劫期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 107,
          "sourceName": "渡劫期",
          "contentHash": "sha256:d40faeab2d49f36d1da129c66fc4116f240af79a723258adc3baf426ba411acd",
          "tavernObservableHash": "sha256:108c6a03e3d8c34c9760c7768e796e9565e5e73fe29449d73e200674bdb0af08"
        }
      },
      {
        "entryId": "daoyuan.worldbook.雷劫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 108,
          "sourceName": "雷劫",
          "contentHash": "sha256:237c948988cfa8313eb3cb674dd1410ba9ba06d5a28579ffb8f16a75a4664bca",
          "tavernObservableHash": "sha256:ef329cb58a370f2f2c448e44e8ef3eeeb9e0f56839246c9d9334b93de3b40529"
        }
      },
      {
        "entryId": "daoyuan.worldbook.恋爱",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 109,
          "sourceName": "恋爱",
          "contentHash": "sha256:89724c16dbdf04ac4f7166a7043eb32cff6e71f5e413ce681f09c53dbf4e2b6f",
          "tavernObservableHash": "sha256:002a0eb0a2cd9ee96866561415cdd7e590c8a50535573070a757ff0bcb447262"
        }
      },
      {
        "entryId": "daoyuan.worldbook.回忆",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 110,
          "sourceName": "回忆",
          "contentHash": "sha256:8ca65ea5ddd8ee69e8e4b10141cc4774e5ecf26f5567dba3ec0a09a1216c6025",
          "tavernObservableHash": "sha256:74b534271f06f3dc07e13fa2c8009343727b8207a7f64d840d7ceacafb25e16f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.灵压",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 111,
          "sourceName": "灵压",
          "contentHash": "sha256:18e2b1def463d97b31dacbe6ad11b62dd026fafc9398ab19c457753d5c4a46a6",
          "tavernObservableHash": "sha256:07419478672b7e5b43b44f8089b94351698f36d1bba9aa73b340774b4df6a272"
        }
      },
      {
        "entryId": "daoyuan.worldbook.死亡",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 112,
          "sourceName": "死亡",
          "contentHash": "sha256:bb031df5e9313683396488d10327c60f26d9ec006a2d98d18f577ac3179482e8",
          "tavernObservableHash": "sha256:61a769a6a7bc092e9a0d962d2660c9b4f207b3271d0dd5b664a95558e23d82aa"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_江楚楚",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 113,
          "sourceName": "人物详情：江楚楚",
          "contentHash": "sha256:6af8688b89b7c993cdb14efdb83c772cac5b949a6a00a936dfbe253bf794627b",
          "tavernObservableHash": "sha256:24c21f5296dbaca183db7060d483b1a79ea297a07ecd730089f8bbf8f03a3573"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_南离火洲",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 114,
          "sourceName": "地点详情：南离火洲",
          "contentHash": "sha256:91433bb6764718d6fcc76e29f82979bb9db24f0695560dbbe96f29961b4bae74",
          "tavernObservableHash": "sha256:c3d44d9d68c71df9c7888e8e300e764b20015bcfed305ee854a3165bd690d40a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_北冥雪原",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 115,
          "sourceName": "地点详情：北冥雪原",
          "contentHash": "sha256:1d415f66dccc425f3d7bd4d474a6f00c7793af028a5ad6a5861bb551967f120b",
          "tavernObservableHash": "sha256:b736f1db11aadc1d391d7af93d30d7d83672dce8ef52e43a5e6ead8d2f28e5f2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏灿灿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 116,
          "sourceName": "人物详情:苏灿灿",
          "contentHash": "sha256:31291c9242b568f148de2546cd1f7149f3c1eef13be556357759c3f814e200d0",
          "tavernObservableHash": "sha256:61881474b0979936bbe7f68dab34d6f23d504112c9e3d7aca95292c12c83e5a0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏辰",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 117,
          "sourceName": "人物详情:苏辰",
          "contentHash": "sha256:f30f3fb1dd56aecc4519ad7bf00dd11d464f0115d5057ee519f2ae6b9c5703a5",
          "tavernObservableHash": "sha256:3e64d720b0b250714bd9d6b32e8940d10e9be1b7e0a4dc1142b213087bf2eb08"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详情人物_慕清弦",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 118,
          "sourceName": "详情人物:慕清弦",
          "contentHash": "sha256:cdb5ce8861c3eed4d47396f4ecd8ec5f646106af9f7fc3aee77c85c38a8b50eb",
          "tavernObservableHash": "sha256:e20aca6b85b3472e26a9748a7ce1ba9f60cded7642ba3da5ae740888784779d9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详情人物_温月清",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 119,
          "sourceName": "详情人物:温月清",
          "contentHash": "sha256:596999764bedd5eda1df92d8596e8548f1f04664a6d0ebc88cf44f3461d2b6c9",
          "tavernObservableHash": "sha256:65b6a1985305a6eeccf84c8b840a86f64e3835e2390a7a5db3c685a246cc797e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详情人物_温小暖",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 120,
          "sourceName": "详情人物:温小暖",
          "contentHash": "sha256:2f34bee52db25a927f4dad97767703a53f8b4ae32094e1a91a4e19ca62d2f837",
          "tavernObservableHash": "sha256:60769a26e031e0f9fd68b08aa7a1984a7682c97940ddb4f567c695d7eddfedac"
        }
      },
      {
        "entryId": "daoyuan.worldbook.困难模式",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 121,
          "sourceName": "困难模式",
          "contentHash": "sha256:ac840c846be1b0ec21a43273104a2a35311bb10f2550215ee5c4745b816edd05",
          "tavernObservableHash": "sha256:4b94a37580e432ee7674c264a3e4d7c8d77e8b72204d7d629b07fa1c80e6727a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.dc点数判定",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 122,
          "sourceName": "DC点数判定",
          "contentHash": "sha256:f4ba96b658cf98442cdd51abd28e0a27cdeb6926707d398194dd0aa3417506cf",
          "tavernObservableHash": "sha256:9a18d661b7d65b2d19ebd6bf6552cf8f3f3ae4c9c01eb1f0699383495a396041"
        }
      },
      {
        "entryId": "daoyuan.worldbook.真仙境",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 123,
          "sourceName": "真仙境",
          "contentHash": "sha256:4f156c7f8312c236aebcc7297df6de3e2ce19bc10604dc283781b884ace50fba",
          "tavernObservableHash": "sha256:548ba8928a024081f3a9653917d71d20f9375b00dc33e5475735b1d48a2bf00f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.金仙境",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 124,
          "sourceName": "金仙境",
          "contentHash": "sha256:175c294770f7497097904db25125e1bc2573bd83889e686f0405ee98155ec9bb",
          "tavernObservableHash": "sha256:beba127af4ed04c2d12239a4c87925d3bff8efaf43bea512ca8b3d1638a059d7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄仙境",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 125,
          "sourceName": "玄仙境",
          "contentHash": "sha256:5016af3a5af74232b91d556227e46317ac0f4bc896a98c471741307c0c67eda5",
          "tavernObservableHash": "sha256:0445adb495739a48e0174c1a6864b742e73375c48c623dbc30704a9d6dae0777"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙帝境",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 126,
          "sourceName": "仙帝境",
          "contentHash": "sha256:e5cdcb8b3880b930bc9f7393eab2e9181c63f68b29b543eea4ff538ea67656fa",
          "tavernObservableHash": "sha256:92767ed904823ac24755adc8dbcc95c7ba322c83e6f3db30a6487a8294ed6213"
        }
      },
      {
        "entryId": "daoyuan.worldbook.超脱境",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 127,
          "sourceName": "超脱境",
          "contentHash": "sha256:07a0df5af03aae9039692feb08346ecbc4b52f057096df78b180aded93b2fb4f",
          "tavernObservableHash": "sha256:e3af99601a360d331945b195551bea61f89560c6ba0c4bf2b5b0d8a764c67692"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界介绍",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 128,
          "sourceName": "仙界介绍",
          "contentHash": "sha256:0ba7e6ee4be1df96d2998dd53b202467a8df887adedffb3d1efba4c513a634f2",
          "tavernObservableHash": "sha256:ca3d4f4d14d0ef56101df00aae86d530b60052c2be6cfd85b249b49bd5361421"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界核心区域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 129,
          "sourceName": "仙界核心区域",
          "contentHash": "sha256:4da39f29640cfa47f4503b6ad7d0d872f2c55e66881983e79d73135016d72db1",
          "tavernObservableHash": "sha256:f082f7efe12719cef8867586cba5af4f785a45f5ea530b14e34f47b68f515eaf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_钧天仙域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 130,
          "sourceName": "仙界地点详情：钧天仙域",
          "contentHash": "sha256:94bf42463fd46b24f8819b90b98232295aa27b826e46616a727451c95fe790af",
          "tavernObservableHash": "sha256:b193909bfd5a2b3cfa915732367778a908e6e4059578c214b00a7a33fdbbf16a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_青华仙域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 131,
          "sourceName": "仙界地点详情：青华仙域",
          "contentHash": "sha256:37e38aee084ae2fd17eaecc7f0b2c0352f645b4fa552fabcdd8b6168fcc794b7",
          "tavernObservableHash": "sha256:7517d0dc40364db1dc8895e23330445c1a8db61d108b2172f8bd476f0522b84c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_炎极仙域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 132,
          "sourceName": "仙界地点详情：炎极仙域",
          "contentHash": "sha256:eee4c70cfed225b77efc2fb92ff8c09c73340cc489f3236a5bb4ce5537e9847e",
          "tavernObservableHash": "sha256:aebb77e84836899833472c1d07385ad8f91e09b47f220a4f496b205ad9e8a860"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_太白仙域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 133,
          "sourceName": "仙界地点详情：太白仙域",
          "contentHash": "sha256:cdba86dc0a03f8d1d1f6ac2a351fc1924c65a5fafa550d4cc0d490d42d953e21",
          "tavernObservableHash": "sha256:3e3c42d5d7d5a7be93ef4d91b8886750b905f981d2e8fccef62b430e854a44e8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_玄冥仙域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 134,
          "sourceName": "仙界地点详情：玄冥仙域",
          "contentHash": "sha256:3a29748f66492d4fc5c38f57a5e425911868a9b0de0d5d89107e9095734f7ab2",
          "tavernObservableHash": "sha256:cbcb40edd91c809770c0edaf4f9a9f2c1318ca12f0d7054336e67f13b419f598"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界人物详情_玖柒",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 135,
          "sourceName": "仙界人物详情：玖柒",
          "contentHash": "sha256:b1fd98b287bfcff1e2cd3c66afb70d41e9d63a798029bd060e5053161474a43a",
          "tavernObservableHash": "sha256:4df076e4fabc07444b807b991b74707c4fa7bf8b7a426b01de827c037a013a3e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界势力详情_云上瑶池",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 136,
          "sourceName": "仙界势力详情：云上瑶池",
          "contentHash": "sha256:2405af687180321482a0b8a5b9db68961de09e2043bcf3f7142b84d8627343fd",
          "tavernObservableHash": "sha256:1df2c370b69abd2285e699c1279530c5098d5c6ff95796f29f435cf249501757"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界特殊区域",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 137,
          "sourceName": "仙界特殊区域",
          "contentHash": "sha256:6590b98ec3ddcd8a489f0e6f2c11bd897b8550e3685754efe7a47680c1e5d4e0",
          "tavernObservableHash": "sha256:4760d9da2f5afd80e0146bab731810e854b84670bebc5717aaa56182c35a29cd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界飞升",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 138,
          "sourceName": "仙界飞升",
          "contentHash": "sha256:89226755efbf2bb546328f55e1e6c03264d7cf6a1f40d32ac3529efc70bcbfc5",
          "tavernObservableHash": "sha256:f018a5681a5946969c8d85cc2782fb744e1ba1714ade75536d207e36bc922157"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_韩立",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 139,
          "sourceName": "详细人物:韩立",
          "contentHash": "sha256:ba2452f8095e6ec90cd9060c53fe64aff5f5ea09e6fa3fa4167c88620bd2edd9",
          "tavernObservableHash": "sha256:5a72a13029743374d465be4618ef58226a076fa97896c923ec7885d2fbe4d94f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_南宫婉",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 140,
          "sourceName": "详细人物:南宫婉",
          "contentHash": "sha256:81a3405bc6c106c668573e4b282ea27e8505f198432f152f2aedf84e53726f07",
          "tavernObservableHash": "sha256:1e85d559a150033018d8df9f087b27c21af4cb4fc896791d284a64e5f59aaa85"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_银月",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 141,
          "sourceName": "详细人物:银月",
          "contentHash": "sha256:5b441d75b519966ea1c0ae94d24b3e4c90141cf65f6798e2f2361fb547732cd2",
          "tavernObservableHash": "sha256:9c0c253577c24bbaa4451ef8b7cf99006ed883286586db5ebc1316a497a76e42"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_小绿瓶",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 142,
          "sourceName": "详细物品:小绿瓶",
          "contentHash": "sha256:a0aad4f9a9535c09b812560eaf58463591f9e1ad5231894d6303599e1c198e7c",
          "tavernObservableHash": "sha256:34e23b25ec320a434aacaa1d8864fbc372968b92999e747ebbffbd9bcd6f4ac5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_青竹蜂云剑",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 143,
          "sourceName": "详细物品:青竹蜂云剑",
          "contentHash": "sha256:3c969e6c3ae87051e06c977acd6853d348717f2ff2857607e54844088006fb36",
          "tavernObservableHash": "sha256:e54e4b10969f8d3fcec3945f746ceb914018018c21cb7b2df5753ddab36acf93"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_噬金虫群设定",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 144,
          "sourceName": "详细:噬金虫群设定",
          "contentHash": "sha256:80569bbd6fb45f3e7a3297a051a3d80725c192479843efceb7c503c6c1609456",
          "tavernObservableHash": "sha256:3e3439c0c95c5798ae82eddbbb412dac0265b5aebd14a0646ae087fda0db2653"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_风雷翅",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 145,
          "sourceName": "详细物品:风雷翅",
          "contentHash": "sha256:cbb914f6d8ca018630e9d939a8dc03de7b2f83babe849fcbb553b3fe1330ddae",
          "tavernObservableHash": "sha256:f1ecb7c48d5eaa6fbf3e2673c9642948463ac44e42c2754183e527ee08a618f2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细灵宠_啼魂兽",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 146,
          "sourceName": "详细灵宠:啼魂兽",
          "contentHash": "sha256:8e1d8a1c6cae82f124a394ba81f44889944e445555daaf0ac91b1ad0a75fe569",
          "tavernObservableHash": "sha256:81d05208190d6d510b7b29b9c8b33f837cdaba796af73db2f59aeae2d10df098"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_虚天鼎",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 147,
          "sourceName": "详细物品:虚天鼎",
          "contentHash": "sha256:4c6986539025bc843ee86d98c1610e10f4f25c8674f0010f2ae535b9c4cff286",
          "tavernObservableHash": "sha256:357f99f5a8177c2f204f765f5f4a4ed29f143e7a7b8cc7cd936266fa9a3efc5d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_辟邪神雷",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 148,
          "sourceName": "详细物品:辟邪神雷",
          "contentHash": "sha256:595d3be7b14098a4acb46164e97c1bcc92a1641a363bd72cecbda09a5aeea585",
          "tavernObservableHash": "sha256:e137a2f0ea2d7a518c1bda9db7f52a1770fdba2a78722e785556f91b087428c1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_石昊",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 149,
          "sourceName": "详细人物:石昊",
          "contentHash": "sha256:98364682f89d25e73f165980fcc6cfc18984098383fbff0e8727152f46e097c6",
          "tavernObservableHash": "sha256:63c00e955ee732ec32485eb19aa93e2b73016ff3e5b85ac83ca679fe76fb8ad4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_白小纯",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 150,
          "sourceName": "详细人物:白小纯",
          "contentHash": "sha256:03b4c51af0402729094b56f85c287fae57657101ccf80b0b89246ce661c36e76",
          "tavernObservableHash": "sha256:7cd785b20bd8a4a6ede98955c4d3987756152804d5715d45749d1de8bee8e62f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_候小妹",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 151,
          "sourceName": "详细人物:候小妹",
          "contentHash": "sha256:679e24c6acf133dcb463b05a7af711b4cd60b42f1941be7529ba8736302643f0",
          "tavernObservableHash": "sha256:10abaa11dbc7863065ab81f359f8176d0830ee6bce7563c3c4b6aed433632373"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_古月方源",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 152,
          "sourceName": "详细人物:古月方源",
          "contentHash": "sha256:a537e3c3caff73e311e9c4c4dab1398f9f6ea82307889a6cf45b3f5daffee4b0",
          "tavernObservableHash": "sha256:5db957c46ad9e5898d57202d901374c64f7a40f59658958122e8622c55c8b9e8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_宋文",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 153,
          "sourceName": "详细人物:宋文",
          "contentHash": "sha256:2d99ebff692de8eb6c30210cc4a46b77ecc9e2bf25071e09d76470a520b71192",
          "tavernObservableHash": "sha256:5a25ce9d66e83f9b832b31cb157880239b2d3460a1068fe534ccb642b0786497"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物设定_商心慈",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 154,
          "sourceName": "详细人物设定:商心慈",
          "contentHash": "sha256:78b5cdd429256d46d416c867538ce0ca432c09b8bf43a1a1ddc4f69885beff53",
          "tavernObservableHash": "sha256:b7a8e22b7651cb617674a9f391e9b9ec117234574fbcd9fb9296fd99aac87fe3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.内容控制开关_仙界_二选一",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 155,
          "sourceName": "-内容控制开关-仙界 (二选一)",
          "contentHash": "sha256:acbef86e9bc5b1428314869940527d09aa17aa30b5a7cacd98b2daaf3f5dbdf7",
          "tavernObservableHash": "sha256:3ae31ea64e1ed568ae6e2d262c8961685f10a512a9f4b74afde950ad40a68995"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_血海地印",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 156,
          "sourceName": "详细:血海地印",
          "contentHash": "sha256:ce8dd942a6fff749aafe40c5cab71c30f3f52a08ac5c1057642cef7e0683aaeb",
          "tavernObservableHash": "sha256:aef475d0b0bc02c37dfd860094c500f14bbe676525a0ec3dedcae3f2e3458f14"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_尸王转生决",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 157,
          "sourceName": "详细:尸王转生决",
          "contentHash": "sha256:f9702e7ae37b1e5da6adfd36da2bdbf17de5ff4d438c807bfc2b2a64a3e84998",
          "tavernObservableHash": "sha256:9da779da069fa5cdf89b65eed50b43da875ef869d412998ec011e43115c71acb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_九大天雷秘术",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 158,
          "sourceName": "详细:九大天雷秘术",
          "contentHash": "sha256:6db262a0a6ce1435cac2e810489d1c8b8dc5d393ce46e5f88f0f9e1bea789919",
          "tavernObservableHash": "sha256:8b7ced4d2c481fed7f7fba22e81604fc43db5e980045bf2af41efb795f1636af"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_万毒混元身",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 159,
          "sourceName": "详细:万毒混元身",
          "contentHash": "sha256:cb49afb15fd530bf5768e6035b07c8d0752c7a0fccd5a33a6ebc32634557adda",
          "tavernObservableHash": "sha256:4e37f969a78262532361e17627d789d9ba432e7685fe63de70195ddf2e50d532"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_疑神刺",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 160,
          "sourceName": "详细:疑神刺",
          "contentHash": "sha256:e3c8fa301fa2b67a37d8c03b06730d9f0cf810162f9951e400c83f5715191a28",
          "tavernObservableHash": "sha256:ba5041ca2754f64a3a8c57f4b50a44a51d034aa514bbb92999a5844f821e2f61"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_血遁术",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 161,
          "sourceName": "详细:血遁术",
          "contentHash": "sha256:84a8f9f5629edca0368e489bb8b333ea2a75eabc3b58b5e45c021df72d20c0e1",
          "tavernObservableHash": "sha256:5bbe8b7abda40143f08bd57a06ce414daee39a77d7746374e64201afc2e0c6f0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_替死傀儡术",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 162,
          "sourceName": "详细:替死傀儡术",
          "contentHash": "sha256:061995df86913a09fb6e02f0a3403cb14b216af0dc091104f13143944f71731b",
          "tavernObservableHash": "sha256:77acad4a65749cb012c2ecff217df19398580aeb6b0c37ca774ba1ef680f92df"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_噬元噬魂诀",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 163,
          "sourceName": "详细:噬元噬魂诀",
          "contentHash": "sha256:4229f39b6f50f7f4967304e9d01da2bdd6f71bb675f7ac5fce023489cfe8dde0",
          "tavernObservableHash": "sha256:2ea1cb10dad21560ce10c14e4acd16d7f08dc780a336a84da8cc0156567764c3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_血祭术",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 164,
          "sourceName": "详细:血祭术",
          "contentHash": "sha256:6fd18e97152c276e484ab3fa6cf704088100c086b0cd7914eefd0ec7fd9f033e",
          "tavernObservableHash": "sha256:0d115791431fd4d6cf05900c454d87b5e0012dd4fca3df49a67976fb69c4ded9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_幽冥爪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 165,
          "sourceName": "详细:幽冥爪",
          "contentHash": "sha256:d0f914104693a987859a407641e1d5b46688c19a3f85d47860ceb876f4c3662b",
          "tavernObservableHash": "sha256:09c887fa71fc9fc90a94936263d8a00aad2cfb0718895315a94b87b23bfe1cc4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_嫣雨烟",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 166,
          "sourceName": "详细人物:嫣雨烟",
          "contentHash": "sha256:a95e572db6eb5b8b9c46bd54ee6cf055e52bdad3cf1bb144cabd2cabac80f506",
          "tavernObservableHash": "sha256:430aa2eeb1aafd2b750196d80b13ad225f0445a9c733b558a43a212b1563596d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_唐弎",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 167,
          "sourceName": "详细人物:唐弎",
          "contentHash": "sha256:6c4fdd4e6818c84566472961dffd2cb641a2df212ae3e95847573d0576f311df",
          "tavernObservableHash": "sha256:c29b1e5aed33d487408b4ad3786ce3dd9747e687460026b1627b6cbb46d3f2bf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_银黎",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 168,
          "sourceName": "详细人物:银黎",
          "contentHash": "sha256:57090398d912ff9b4125d4ce2b6b873afbbead7be914d9afb5b936af422b4ae7",
          "tavernObservableHash": "sha256:4ffa6fe8e334c038db28750cb4517c8876fd2e71b54b166b90170ff5cfed47b0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_红蝶",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 169,
          "sourceName": "详细人物:红蝶",
          "contentHash": "sha256:a854a33730ea2135e0c13635605168cc62c436c2ba388c8416cfe119e465581f",
          "tavernObservableHash": "sha256:416ffa41f2fcb173efeb68e90828a7e403b123f8200f6b5b832e662ed97bec11"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_王林",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 170,
          "sourceName": "详细人物:王林",
          "contentHash": "sha256:c1ed3974e99888fab7be42fef966845c8ed61f6d4250eb20cb14fe27285f90d2",
          "tavernObservableHash": "sha256:4a42a4d291404d01762eaeb4ee448ac9bdba356c739d0252c875074471dc5634"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_楚星绾",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 171,
          "sourceName": "详细人物:楚星绾",
          "contentHash": "sha256:a3f1ffab5eb715f36c2db20dd168b11ffd8fb576394f15dcde3ef545b5c4921c",
          "tavernObservableHash": "sha256:f6eeb73c18e019dd4f4fd7aaa03126b24cd8e8061c5ad53e0f8c9353ca513757"
        }
      },
      {
        "entryId": "daoyuan.worldbook.防全知",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 172,
          "sourceName": "防全知",
          "contentHash": "sha256:5a23145d16709631b0b1c64b0e410b1dfc4f0c1e66115d5817d8bb859d19cb86",
          "tavernObservableHash": "sha256:f7e86a92350f30b631704c9b883e0669791a4ea913f0c84c58c64be872455588"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_灵玥",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 173,
          "sourceName": "详细人物：灵玥",
          "contentHash": "sha256:e1f1d1e82b38e80090fb6d9a39517b91ec5bed1a5670fdaf64905083fcd40a19",
          "tavernObservableHash": "sha256:f2d68b654aef62268576dc0a6ce3c7e108fbd655403829f3fa00c9f6557239ac"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_上官玥",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 174,
          "sourceName": "详细人物:上官玥",
          "contentHash": "sha256:506bfe2c25f27dab279d12fbd7e3721af32bfd24af78edd3b28a502e76af4ea7",
          "tavernObservableHash": "sha256:0c236769da7a54768eb5916a7ce14333ee7b4f0538f0f01ac6c7e9156119e32c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.秘境详情_蓬莱仙岛",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 175,
          "sourceName": "秘境详情：蓬莱仙岛",
          "contentHash": "sha256:2dc0b407726e92738a82825ba42b82692e91991e04a797c398531eaf1bf5fd34",
          "tavernObservableHash": "sha256:31b05aaee4a06f28c6299f1ae3292d54da283713e73e677ea62b2d88761972c6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.道心值设定",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 176,
          "sourceName": "道心值设定",
          "contentHash": "sha256:1d6b6363cf657fd806927997bd9e270f766ae18e7b403475efc068259a34dac4",
          "tavernObservableHash": "sha256:17b25a6eaedad93b3d50afd504fc37e841b446d4dca07b0654998cd9ee731bea"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_幽林血沼",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 177,
          "sourceName": "地点详情：幽林血沼",
          "contentHash": "sha256:d0e3640dbd50aa4c7c2771c3ae175b47cc42964e7366ff091877c86f3f2e7ee3",
          "tavernObservableHash": "sha256:2c5a792eefa71b414e60f8d99c95bdff994c8143a6347c3a17c7a9ed75e017db"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_庚金剑冢",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 178,
          "sourceName": "地点详情：庚金剑冢",
          "contentHash": "sha256:3089cb8a1480b67d14c8b1cd4e3da68ad73a93b3d7fb692da3a6e63e2e3254dd",
          "tavernObservableHash": "sha256:9e3dc921f955bbffcd97a2c7e91cad1ee7276df5c9306c38eb6eb273f0239858"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_琉璃净月宫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 179,
          "sourceName": "地点详情：琉璃净月宫",
          "contentHash": "sha256:11b3b2c1b07a3ffd84ea3e4f3fbe09d687574b4f5de071104946b501848cec6c",
          "tavernObservableHash": "sha256:8bf896f2e842c0eb17eb6b057da2acdb3be18f21e3ca7818404302bdeabf80f5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_五行碎层",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 180,
          "sourceName": "地点详情：五行碎层",
          "contentHash": "sha256:886d11e3139d73a5ba2f920505c674b07443c37e685a8a446851b8d7f5145ebb",
          "tavernObservableHash": "sha256:4dfcb9a3a71be1a42357418fc8d370d9e1591bcf52ac1f45879b68ab51283e84"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_无垠沙海镜像",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 181,
          "sourceName": "地点详情：无垠沙海镜像",
          "contentHash": "sha256:e68335b62f35146e0508a0685130f3f1297b5ada729487423cf0b87321053f88",
          "tavernObservableHash": "sha256:3ecd13ebf0c16c1d4da1dcd91b4ca50f9bef350cb66ebcb2d3eee8a5eb956645"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_陨圣乱墟",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 182,
          "sourceName": "地点详情：陨圣乱墟",
          "contentHash": "sha256:4fe3cd60182c27b891376f0a157ca83ace594dcad2eb7d32e5fd2d8fe2251e79",
          "tavernObservableHash": "sha256:b6eeddfeb03173ccd4c4a0f3e4580b2f61a1db471e5da28de59c7e7c3d11998b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_黄泉冥河引",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 183,
          "sourceName": "地点详情：黄泉冥河引",
          "contentHash": "sha256:c171f384c70179671d0198ab03d8c2349357c9cdef492a8eb9b7e9d3527f789c",
          "tavernObservableHash": "sha256:7bc7f12c870dd332aaa6f33688d8c3779e21b8d275259e342e4b6a6aaa43a631"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_天渊起源地",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 184,
          "sourceName": "地点详情：天渊起源地",
          "contentHash": "sha256:6200f70678a384efb61bea63c144f7f4a2b025409b3d9d42004c53868942f699",
          "tavernObservableHash": "sha256:b92f4b760dbc59f7fe5db211eb2f60565d10d38551690494e349f3b79231b46e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.种族实力对应",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 185,
          "sourceName": "种族实力对应",
          "contentHash": "sha256:6e840cdec9f0bb7047ac29edbf98e80a23487923cf1365a3190dfe0336cf4487",
          "tavernObservableHash": "sha256:4990e1b8ac277d5c2a9c02436d899268b7af093e0a4b98c809ee42f3c72121e1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 186,
          "sourceName": "妖族",
          "contentHash": "sha256:a68ef6d86e02cbbf482ce50dfafe181abb8ebee277fac963119dbd4988a4213a",
          "tavernObservableHash": "sha256:b7cf6be0ec1fd8ee3c55a53a6f63cb27395229623d7d3563814a3459f1a93aea"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_秦浅月",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 187,
          "sourceName": "详细人物:秦浅月",
          "contentHash": "sha256:9def256da2fb795d6cab6b2385f6d83e9fc1ed496fd460907a42eb0ee9d6510d",
          "tavernObservableHash": "sha256:f47bdbab9623bbdd16c4e936d7ce92f56b3a4bd386e3eb6444512d2398052deb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_昆仑道门",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 188,
          "sourceName": "势力详情：昆仑道门",
          "contentHash": "sha256:4f2bf53dede6efe2fb39dd73ea1d8268d82ca5b2ee83b2a05d247366c5de869d",
          "tavernObservableHash": "sha256:ef6f8cbe53453d08f61aa25792c69f8ca7678f56ef3ee7aa3fe5d48b4df17e67"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细势力_万法宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 189,
          "sourceName": "详细势力:万法宗",
          "contentHash": "sha256:2961ea515998971c1e20b2a850dd37534b95f89447b010800ccd55bae822e1be",
          "tavernObservableHash": "sha256:0ebde2117abebf8f089bf3813bfdb39a6ecb8f1c6c1c554c8c3bffab4f2a3fc7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_许千寻",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 190,
          "sourceName": "详细人物:许千寻",
          "contentHash": "sha256:d16ad47ef57cf1537601d7631565ab4ed47c45098e580ec2c228037187e45b08",
          "tavernObservableHash": "sha256:f218c733a03aac39e315ad0c3b782d0f58562edcb4a5ef647a0dc73f110bdbc2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_玄清",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 191,
          "sourceName": "详细人物:玄清",
          "contentHash": "sha256:ed7cd499488561e0a970f158719867697162dd8a81c1b27720d7f0bfa6eca88a",
          "tavernObservableHash": "sha256:ce898ecbe64792785d2d239309e49289d9b124512496326da4db44a0499397e1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_柳依依",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 192,
          "sourceName": "详细人物:柳依依",
          "contentHash": "sha256:b8e9dca6d92095e95f9801836bb5d9bfda256f3319ca5e2a59ea8d9f266b9b1a",
          "tavernObservableHash": "sha256:73389032dd5ab479806ad99944ddf5dcaebc86bd3ae7df7e072640acfa8a51f4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_顾长枫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 193,
          "sourceName": "详细人物:顾长枫",
          "contentHash": "sha256:949d3246fdf5852d71e137c299bae4cd7ed1463798e3f76085ff4d0e30907c17",
          "tavernObservableHash": "sha256:4a6d8e3b45a51b097bf23959a3e30ff7b61da48776a3677a58e7550aa6698c30"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_萧玉寒",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 194,
          "sourceName": "详细人物:萧玉寒",
          "contentHash": "sha256:e4e983edc602e6563d45d4a7b5c5fb8d6eed2135751af4f9bea320767fac6bc5",
          "tavernObservableHash": "sha256:b018b263cb493d2cea081262dae308aae707dc78e2a441612841a853253ae5e8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_苏清禾",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 195,
          "sourceName": "详细人物:苏清禾",
          "contentHash": "sha256:ab1441261db50d5d2b00a1bbddce8ed8c5f7f6373d6cf7037475ae386350bdb1",
          "tavernObservableHash": "sha256:26edf2935f0beb83b0f4cd6cb77013e5a8b6cab064a1382160381ed73c50bb52"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_云糯糯",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 196,
          "sourceName": "详细人物:云糯糯",
          "contentHash": "sha256:183b1472eb51cadea7de238b161c0cf9f2f9261a608335f374382eff805c20de",
          "tavernObservableHash": "sha256:0dbad9ae28c955b57fb427f4591bfbdfd2a345585bea970a62e34a737df98642"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_苏绾影",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 197,
          "sourceName": "详细人物:苏绾影",
          "contentHash": "sha256:c283bbe8c465b59518a07d5a395435abb1f2df87d8b71012f57a943915aefeda",
          "tavernObservableHash": "sha256:65ece55976830a49c1e2715aae237f00ad6b22fa7a9fe1a9c973bb4254aea618"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凌阮阮",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 198,
          "sourceName": "详细人物:凌阮阮",
          "contentHash": "sha256:7423e41afb8be49ba487db02bc2fc087a0ebfbd56e5ec62e2eec18676a62ffcd",
          "tavernObservableHash": "sha256:5d20186abc2d95c33778438e63de10a68797f219f14bfbe0f7781781856a0183"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_叶倾心",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 199,
          "sourceName": "详细人物:叶倾心",
          "contentHash": "sha256:077561d44c47f43d6f426dd51a6a3c461cf424c38a7f8333307202306576f13e",
          "tavernObservableHash": "sha256:ac5a29d88b007c9d6d531dddcfb534c68cbc5fb3d85c532e293831bc61f84e81"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_汐怡",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 200,
          "sourceName": "详细人物:汐怡",
          "contentHash": "sha256:4e5ffe4154c0c2e242c55cb4252de75f60e5d37312e63bb1e4faddf3fc4bfc0c",
          "tavernObservableHash": "sha256:923a95256cf8f3b350a35f465894829392dc6d7afd0483647d587b2dbd7940ad"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_桃夭夭",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 201,
          "sourceName": "详细人物:桃夭夭",
          "contentHash": "sha256:e516d146f7404118b6b91ff1b60dc47366b8d52a5c2657c3cea70330f318878b",
          "tavernObservableHash": "sha256:6f565161329a8ba29f0c602ce0808dfe29685ab867e36b871f5b596a9b63b15d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_顾幽梵",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 202,
          "sourceName": "详细人物:顾幽梵",
          "contentHash": "sha256:dc06f8f94dec8f60022d33d9cfaf1b7af347a654dcefcc538c46d0a67bfdfd38",
          "tavernObservableHash": "sha256:ae8e516cecdd44cc6c815c9278175904d67e514e840985585106933b068f37f5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_苏珞刹",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 203,
          "sourceName": "详细人物:苏珞刹",
          "contentHash": "sha256:0aa97b99922876abaafec759928a6e861d189ce5598c69c38468c9d2c44af8fe",
          "tavernObservableHash": "sha256:26fddbde9cb8255e58e83e3ad46ee8e83eebafdcf816ddb607a8f421dfde0b7f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_霖仙怡",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 204,
          "sourceName": "详细人物:霖仙怡",
          "contentHash": "sha256:7c9735b7fe023760f8416d651508eb1a532452ef48c60138f82e990ada2a05c0",
          "tavernObservableHash": "sha256:738b8364631e6dc7d7cf42ccc1ba035cf8476db8b4e7c81b616793e6afc1185b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_冥霜儿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 205,
          "sourceName": "详细人物:冥霜儿",
          "contentHash": "sha256:fea14c81ea56f7f72b440bdee09fe0438f1989f1905247053ab13b5bd9a3873b",
          "tavernObservableHash": "sha256:f30c80d19169a247fba8f48625b271fb91060821e97fa7b37fa5ddd0fc6c9da9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_楚玉璃",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 206,
          "sourceName": "详细人物:楚玉璃",
          "contentHash": "sha256:3505413d4b3c1dc3d269406133f08e167048fc0ffecfb19d5a9843965405db3b",
          "tavernObservableHash": "sha256:aa3d2ca44bd614b13a4e662f245e29dcc05754f8a40c34976313118dd54d0724"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_白玖璃",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 207,
          "sourceName": "详细人物:白玖璃",
          "contentHash": "sha256:97cf36712a5f004b3eaa966e531b1375c32ee3a932fb4b76f4490c44c77260cb",
          "tavernObservableHash": "sha256:9752b7e410c7ce349092ec107a24b6a4fed32668ef5dacf0e6c326c85b209da8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_青木璇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 208,
          "sourceName": "详细人物:青木璇",
          "contentHash": "sha256:ced90fe9942179a4457ac8ceada4d73c200fa507e32a705e0145adba0dd2eef9",
          "tavernObservableHash": "sha256:8e089687c2f75583c40033fdbdc2e14133e5cc85538bc20c7f1115aea4bbeb41"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_璃杏",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 209,
          "sourceName": "详细人物:璃杏",
          "contentHash": "sha256:636f3208e44328d8c0a1a140f40f2032eeb43490882b8914158a810ddaff91b6",
          "tavernObservableHash": "sha256:acab2e634926b6100c69e2c70355dc1f2fec5b52bcc22522724247d9b642a86d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_杜月菲",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 210,
          "sourceName": "详细人物:杜月菲",
          "contentHash": "sha256:a32ec7fb36d92996861abbddf5ce867163fac897c0e86df9976270a35e6a2674",
          "tavernObservableHash": "sha256:a26e3c6eaf6a127aed3b7891482ccabf5a5d1a79daeccbf1acb94929191423bf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕容无尘",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 211,
          "sourceName": "详细人物:慕容无尘",
          "contentHash": "sha256:c21fc70dc52ead4da5f13724b0454ef174aee31b3e2daa670e5708886a99c59f",
          "tavernObservableHash": "sha256:d6e0ae745d6f951c1cf283fe0297cb4bc4b54335d80ddddf2536e0e62e4b9c0e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕容初袖",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 212,
          "sourceName": "详细人物:慕容初袖",
          "contentHash": "sha256:4a81a37ca642f9441c8cdf11f2da42eec962d0a28c082c37af8d0edfd4f237ff",
          "tavernObservableHash": "sha256:280e637693088de9df2dd8b4bd7e004eccd1b2436c79dcb3cf2c7a4190f41b47"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕容落羽",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 213,
          "sourceName": "详细人物:慕容落羽",
          "contentHash": "sha256:0b6b217f28d427782fc396c727391f1069db761f261af30d20c766d764aa781f",
          "tavernObservableHash": "sha256:a26d79fa698dec96ef2a53806f7e5a93fd7f095fc5d38a4079226c1354b78c7a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_萌梦",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 214,
          "sourceName": "详细人物:萌梦",
          "contentHash": "sha256:1cce8bec6c7852eedc5aa75151fc2855e4c3556c9529f83f22d28c4373c9dfa2",
          "tavernObservableHash": "sha256:b4fee34a6614d58677c11cdbcbbcf030d34c7014c7dacfce905ec1530e3cfa44"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_钰仙儿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 215,
          "sourceName": "详细人物:钰仙儿",
          "contentHash": "sha256:b80f283072d938772a8a262c3103512374e84490af3fe1bea73b5b6f52b3bcbd",
          "tavernObservableHash": "sha256:f4233ef80f1f3488ec3836b93f3263ebeb29fd320c2ba23bbd32ff9fb09bb48b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_青渝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 216,
          "sourceName": "详细人物:青渝",
          "contentHash": "sha256:02881d2ff001c50c19de69f2d7a8fbde35f67c8b15430a691189636b44b2c97e",
          "tavernObservableHash": "sha256:3b1227bd51d7380c18c53610ccc63a781d459467572cdfcf9c64e330cd0904cc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_齐天麟",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 217,
          "sourceName": "详细人物:齐天麟",
          "contentHash": "sha256:92babe983fcbdee970ea3ef47f30dddaf684c440fa6c7a502fa664259fc3e777",
          "tavernObservableHash": "sha256:fd4b1a051e8ca7e288e7ff3f4ef123942b21db08ca0a89cf4d83b9036dddd303"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_风梧音",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 218,
          "sourceName": "详细人物:风梧音",
          "contentHash": "sha256:0d8b5fda4a98830ef819346a69b2ccf35c7a204374fc549f2f9a824ca8fd3a0d",
          "tavernObservableHash": "sha256:7f6d1e0128f1f8c46e65dc360dd369627038b701d81c33bac2935b64a57b80ed"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_秦汐雅",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 219,
          "sourceName": "详细人物:秦汐雅",
          "contentHash": "sha256:f4d343e99e7fe41aefd0b14e84aa513069c433f884276b852968b96a41b925cc",
          "tavernObservableHash": "sha256:378481dec35b52fbaaae5d62939df23e5f6e248b4dd5be2864d5da987fa3f23c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凌天辰",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 220,
          "sourceName": "详细人物:凌天辰",
          "contentHash": "sha256:fd4b7f7af20639a59ddc566af8ab6b07b71dec35aa7fd10c8b3a2171f6705982",
          "tavernObservableHash": "sha256:5dffea4304268d2cbccbfed03c2328915e60b0c4f7b5b7cec0b2d0e98e92fd15"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凌紫嫣",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 221,
          "sourceName": "详细人物:凌紫嫣",
          "contentHash": "sha256:8ac2fe40e78e9baa39b046bc1a3f990fe091275094d8ffeabc4f8c6e898738a1",
          "tavernObservableHash": "sha256:266ca450b8f7dc0047a30ffa8fadb0852c683a97cb6e38af92c1ec61527b5aa1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_叶婷",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 222,
          "sourceName": "详细人物:叶婷",
          "contentHash": "sha256:34206b4b26df8ead7d1d3c81d5bca0d7523910c9be62b9035b7ade184bf3abef",
          "tavernObservableHash": "sha256:a1def82744867bf8dff8056f0a084dc9a2aa3b8f13d8f6a760aa9868f392a583"
        }
      },
      {
        "entryId": "daoyuan.worldbook.修炼突破判定",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 223,
          "sourceName": "修炼突破判定",
          "contentHash": "sha256:8f8360086778672e4b8709e396823084035328ede16baa1d83db2aa54766e3d5",
          "tavernObservableHash": "sha256:c99ae4e5cec474f745a8df4af8d5e2b9eef97c000392716fd651abb82c3a1a14"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_舞弦琴",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 224,
          "sourceName": "详细人物:舞弦琴",
          "contentHash": "sha256:c89f112b87de3905152e36023ef829624345356f2a9725c219e79fbb6fa9cec9",
          "tavernObservableHash": "sha256:9c53c2678b30e1665d68ea81fd643cda91c3fdc18df918fbdd6053fa359d7075"
        }
      },
      {
        "entryId": "daoyuan.worldbook.法则劫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 225,
          "sourceName": "法则劫",
          "contentHash": "sha256:be94970ce355bf1122ba7603920758cc5c0178f8981b6e58f97550d49602ce07",
          "tavernObservableHash": "sha256:98480748ae420136f2702d7f5feacc64f7ec815ebee815c93585e02e00df9192"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界宗门生成",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 226,
          "sourceName": "仙界宗门生成",
          "contentHash": "sha256:8efb98bca2bf2e7874afe1e5bf6d09791ff303d67d28608db6a7c98e20def79f",
          "tavernObservableHash": "sha256:d626a1f9a91f38abc2f1d074e11105327aa59c3929f2552b147ca8eb8ae0fbcd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu_update",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 227,
          "sourceName": "[mvu_update]",
          "contentHash": "sha256:05400ead5763d7cac363c1f92582a3ec001789f42cf72b935ae32ee1dacfa7ca",
          "tavernObservableHash": "sha256:87bbdb62b17751ed9520598f2bbcabcca0e8b1831d86894b56ae759c1c0129f3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.变量列表",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 228,
          "sourceName": "变量列表",
          "contentHash": "sha256:ca7a4453d650e69b99fb1a0439cab30e35f487d3ad497ab62d28520ae6f090f8",
          "tavernObservableHash": "sha256:1e30619072d1062aae3c0556b1b07530ab4d9974acd67ceee5a9739f1d86b1c0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu_update_变量输出格式",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 229,
          "sourceName": "[mvu_update]变量输出格式",
          "contentHash": "sha256:5b91f25e98ab83a956879431272806863cfb2d25f533fd94ed3ef6510c005848",
          "tavernObservableHash": "sha256:76c0f4a10dec61bea1a2ef83189abce6d192dc5b529e4f038d18a6688765de8c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu_update_变量输出格式强调",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 230,
          "sourceName": "[mvu_update]变量输出格式强调",
          "contentHash": "sha256:a0b740af6cd63d2b989f7554ea2a1508313ce1d6863827cea4e5912d5f84f598",
          "tavernObservableHash": "sha256:e720160265daef6c0d9de58aa59adb0013abf4a471be8098e5c3b85037bad78c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.initvar_初始",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 231,
          "sourceName": "[initvar] 初始",
          "contentHash": "sha256:dd7437757a3139c994b36fdec5eb9e047dc98446a82f2c5f9c3e6c08d37f78d3",
          "tavernObservableHash": "sha256:bdd781866595d2201a228e4358c2a3630d7f5ee6063d98b77fd4043072e87615"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_星宿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 232,
          "sourceName": "详细人物：星宿",
          "contentHash": "sha256:d47e2ac25971c1a887b7bd482baeda15b8b6d8001d19c75fa94b55255878175b",
          "tavernObservableHash": "sha256:3f54119c4e1fdce5c605c2bbd4546d8fa48293562eb00e43469c0e91d1827a6c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_红莲",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 233,
          "sourceName": "详细人物：红莲",
          "contentHash": "sha256:ca3172bc9499684bec08b6cee339505b2868a9d4bdfb2232b72d82d4a030ff2b",
          "tavernObservableHash": "sha256:3b80f26f75f9edead5c0080cf18df819990a7ad9e7d89b133f733e9a01012114"
        }
      },
      {
        "entryId": "daoyuan.worldbook.半步超脱",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 234,
          "sourceName": "半步超脱",
          "contentHash": "sha256:f43eb6dbab6bdb98c7fca599b891a641c88b6e911e7b8350ad40d59d7adfef2f",
          "tavernObservableHash": "sha256:d46f6e210a8e5295aabfcd6b40d1a4dcbae2d792568fad80d48a91143e86a0ad"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_南可熙",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 235,
          "sourceName": "详细人物：南可熙",
          "contentHash": "sha256:efe3330b276f61cc7531dae835a06f5ba76ce07e8f011c9aa3b35efe18f605e3",
          "tavernObservableHash": "sha256:d3d0f1c3ce57de8e894f82d599fdc4385d33c326a0f6fdb62e636904d7f14c8b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凤灵儿",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 236,
          "sourceName": "详细人物：凤灵儿",
          "contentHash": "sha256:6091cc448ad95f974cbdf42219b6e0b297d56656055f2866df4a8d27735121e8",
          "tavernObservableHash": "sha256:451e5b1c5086de520840f52a4da8190fcd5995aee0445268cbc8c771f543d4ae"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_公孙清",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 237,
          "sourceName": "详细人物：公孙清",
          "contentHash": "sha256:9cc824d1475a13aa5f1b3e42f7f13829361f7cc846964adfedf021da84081370",
          "tavernObservableHash": "sha256:e40a0239767f750aaefe759ece05f11f45da90efa1395d1081dcfb3d8ed98b66"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详细_星道宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 238,
          "sourceName": "势力详细：星道宗",
          "contentHash": "sha256:8190362907e882a7242c9f862bf3519e1a6676d10e3942705126483077795953",
          "tavernObservableHash": "sha256:39322d89ce40356459c028f4b87ec3beba7b1aba9d64802f8fd3215f447172a9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.丹器体系",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 239,
          "sourceName": "丹器体系",
          "contentHash": "sha256:202f0b54814c62570592bb65af4f80d11d164236568485e008064d857835d6b2",
          "tavernObservableHash": "sha256:8cc267710d733845d1b3f2d4b12e988c5c89b6e7ca5adbf83640891f461d3ef8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详细_大雷音寺",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 240,
          "sourceName": "势力详细:大雷音寺",
          "contentHash": "sha256:035492ddd4ac448a7aa282540b198f3a65574d08478fcab74db06da8004f2c17",
          "tavernObservableHash": "sha256:864c30d1aca0b0620df00b15bda55def52f647eea739e757592748eeaf329a41"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_魏喑",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 241,
          "sourceName": "人物详情：魏喑",
          "contentHash": "sha256:2313bdfe81abbdf4215f8d0b671ac85ad4ec2b65e9c8a842386484537b9ce608",
          "tavernObservableHash": "sha256:d47817fd59eb409eee346ee6af1de971e90c9cb976a071aa0eb533a6c9c71b8b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_五色孔雀族",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 242,
          "sourceName": "势力详情:五色孔雀族",
          "contentHash": "sha256:acd2435c61661edbd348cfd45d9b225316c11fbb34657e49afbc1b4b31fccdb3",
          "tavernObservableHash": "sha256:e076e139b8073d38849679df5e971e2cf46e90a4f0bce13764e256cd4203c3b9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_西漠佛国",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 243,
          "sourceName": "地点详情:西漠佛国",
          "contentHash": "sha256:4bdff3b67b7b5a78f3f4d410a96e08f80797730f582d79db9736877572cdcecf",
          "tavernObservableHash": "sha256:ca7305df7a0804d8c3a092e571ab2fa51b4518313717b0f38a6109e5cf6eb1fc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_柳蛇族",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 244,
          "sourceName": "势力详情:柳蛇族",
          "contentHash": "sha256:87eeabbba92449c2a80ea456cf6f5201f2d258e81a5109f7321c026e15a4ef06",
          "tavernObservableHash": "sha256:90104701debf2230cd7368610f5013accf8f21d3729d4f1de39a647312f6d97a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_湮丹宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 245,
          "sourceName": "势力详情:湮丹宗",
          "contentHash": "sha256:70891d56794ea9b5490438f47ee1a93ded771cc9cfe5e40be9800940bea8f9cf",
          "tavernObservableHash": "sha256:a2c7c86a9ca0e078eac880d60abcfc5998976998da3a05cd06f704b4def6c8e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_灵墟宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 246,
          "sourceName": "势力详情:灵墟宗",
          "contentHash": "sha256:9336aa24c2a916f92075e3b0f253c2c88e61c13afeb918d3964ba3a6cd1fef46",
          "tavernObservableHash": "sha256:4670bd350eda8b572f2d3e61d79a99e986af64c5a598f2bf6c33e60f73093ec4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_青玉宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 247,
          "sourceName": "势力详情:青玉宗",
          "contentHash": "sha256:72da754ac5bbb255277d0ba472a121de607795e9a4d352bd11e5996dfacc4fa0",
          "tavernObservableHash": "sha256:c5a2ab7bc51ed82a11568e522641eaa6a9fa854501eef5798347bdc0b429bb90"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_符韵门",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 248,
          "sourceName": "势力详情:符韵门",
          "contentHash": "sha256:af71935361510ba095891c202595364da8c0748755c8a333c607ee19209c09b6",
          "tavernObservableHash": "sha256:81cc4a4b2098dc1c2d2c3ec696999c2cede4ace980b0b5ce23b2fd58cfcf1a3b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_阵天宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 249,
          "sourceName": "势力详情:阵天宗",
          "contentHash": "sha256:ea9bc109d020230f86d6bc8a91e4fc47fbca16822237091b438931d54b05790a",
          "tavernObservableHash": "sha256:6f56676e1eb4dcd67622bd15176cabdd545bd0ad13bf2f7a465d8234db74f380"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_斩仙盟",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 250,
          "sourceName": "势力详情：斩仙盟",
          "contentHash": "sha256:b9eb7edceace8f6fcea7b5916f47bec73e41fc93ce591233290bc52bbadc14fb",
          "tavernObservableHash": "sha256:e1095777476845f68999c3043f91872f6af97ebe26b03feea10baa9a0ac6a41f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_乔梦玉",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 251,
          "sourceName": "人物详情：乔梦玉",
          "contentHash": "sha256:a335ef26c7030f1e9e0c4dc53656505c9a0232a74286d1b66706b6d57618c645",
          "tavernObservableHash": "sha256:0a785790021160aa8cb18b7b2e8f01100e92d321491ee17e49b9d4ca9b20ab07"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_元容",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 252,
          "sourceName": "人物详情：元容",
          "contentHash": "sha256:5ed2c48b5da97f24e8c656a0c559a7fe54da69dcfe202d961e472605288ac2c7",
          "tavernObservableHash": "sha256:37b8fa65ccb67436c16232e581e8f3e72507f604a71506b5ad78adb5d149d20d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_玄璃",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 253,
          "sourceName": "人物详情：玄璃",
          "contentHash": "sha256:4c94051033957b25180b19fe06cbda8320cdf0f24388d50d2a7f4e048eba5aa5",
          "tavernObservableHash": "sha256:d3dd857bd616c51cee2bfe098528096445b3bd1dc19fb071c07b701115507305"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_阳宇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 254,
          "sourceName": "人物详情：阳宇",
          "contentHash": "sha256:742ce6f66643c79a1026639ec5a359b9abfe4870a5ef9c417efc255718bb7dd9",
          "tavernObservableHash": "sha256:67f954520b910ef275705cbab37641fef432e58595c6a9ed2d2c3919cfc8cda8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林寒绾",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 255,
          "sourceName": "人物详情：林寒绾",
          "contentHash": "sha256:c479b85ebc418f33111be44f2ecf24a0af4ecea3ff78031271ba6990cd99fec6",
          "tavernObservableHash": "sha256:4f323b524418dc2983447790858873864398928c98bb8ef44b92a60fb124f005"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_朱离",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 256,
          "sourceName": "人物详情：朱离",
          "contentHash": "sha256:8b3c49171cf24865adf6745ea71a363261bb521e1cc20002f49417d4acc154fe",
          "tavernObservableHash": "sha256:5f2a35771605ec5045853794e098154974aa51123e8b4eaadd7f970bb561a0ff"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_侯景",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 257,
          "sourceName": "人物详情：侯景",
          "contentHash": "sha256:5aa39bef74ffe935b0f51d503d421bb9f3717b09e366c9ada1d4ec9aa0816d8e",
          "tavernObservableHash": "sha256:47ca348a03c3361dbe4ef1ee548c7498218828445dd2ea07cfdb75d98bc1f635"
        }
      },
      {
        "entryId": "daoyuan.worldbook.长孙镜华",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 258,
          "sourceName": "长孙镜华",
          "contentHash": "sha256:40982f8cf6c84d96183a2cde916e1394a3195dbc1245f63c62a250b1a6e2ac46",
          "tavernObservableHash": "sha256:3e2b15375d002650673b2b9c3b1e73a365993a7076b56cd6b4a9077658575526"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_柳青螭",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 259,
          "sourceName": "人物详情：柳青螭",
          "contentHash": "sha256:bb39fc1d8be3a623f522430885994512dc3d15d23d74ffa09433d3caffdd1c01",
          "tavernObservableHash": "sha256:c9600ee5bba7684b0ce7e74023af63e6bdd2cd7b1b960562e0b0ee5789d863e9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_希夷",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 260,
          "sourceName": "人物详情：希夷",
          "contentHash": "sha256:b94581e90e2b721eda7e63c074be2891ba9c4ea1ee5c4a71aff6edfbff1caace",
          "tavernObservableHash": "sha256:f9fa5f2dc5c715ba17f66d0a05a6bb4cbfc4cf212a6f16d2c4442248d3f2b4b5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_辟易川",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 261,
          "sourceName": "人物详情：辟易川",
          "contentHash": "sha256:859aa0dd67aefec00bda2b62a60408dc9fe75679b0fcc1f772d4ee34055edc8a",
          "tavernObservableHash": "sha256:3b1ba2cba0a9d84bc81fb42060ce5b48086ff9b0c5a7e0c49e1b5e7e513d182b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_欧阳灵",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 262,
          "sourceName": "人物详情：欧阳灵",
          "contentHash": "sha256:879d6d38a3a805331625ac86d3943d4ef90921902a0be9bc6503acb9f4a2efcb",
          "tavernObservableHash": "sha256:622f41b1ba0206c877fe2d9b2201ef2fbda13414bd50eb4d5d0b5b0896e10223"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_黑姬结灯",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 263,
          "sourceName": "人物详情：黑姬结灯",
          "contentHash": "sha256:23606674f63ad42a9f26008654e4e114e5a66b5e47b5d30180faa910390461ca",
          "tavernObservableHash": "sha256:8a9d6bb9a654610a9b483411c94669796dc9b37ef88fb2a51748fceeb99207dc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_李未晞",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 264,
          "sourceName": "人物详情：李未晞",
          "contentHash": "sha256:68c9971a915304dac03be590eb1329902346df23c4253396c88ac63c9b626cee",
          "tavernObservableHash": "sha256:d9ae3e592874dd6ebc3d53a93b97c266163d841309379748b410b18ff24a37d7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_阴丽华",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 265,
          "sourceName": "人物详情：阴丽华",
          "contentHash": "sha256:5b0a4e16590252cccf2c7f8c0957dd4b8757b0b486420dec6d4ca8799be205eb",
          "tavernObservableHash": "sha256:b0bc1da46426e7e0a6b02db75ad543dac1af59c11ddbe77d1a266f6bd54cb499"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_九歌",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 266,
          "sourceName": "人物详情：九歌",
          "contentHash": "sha256:160c70a640b456dfa4fdeaa5a24b21ac74a9065ed7deac064e660e2810ae9f43",
          "tavernObservableHash": "sha256:c2968af396d807fefe6da93586a02132defb85b97f814fbbf3ab2ca63546c7cf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_晏青",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 267,
          "sourceName": "人物详情：晏青",
          "contentHash": "sha256:518affcc15145e1a1a0bf65bb3d68c00836484e0646d961477d49b7d5dde5748",
          "tavernObservableHash": "sha256:58e5e6b8e70ce7fe831c83a6c4939be3f3c074131e9b8d5268ede4cdc3b1cccb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_小d",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 268,
          "sourceName": "人物详情：小D",
          "contentHash": "sha256:a66c5ccf4de7b8d71d701433f340194760a54bfe0f1d12374ea0551f09ca2914",
          "tavernObservableHash": "sha256:8bcf7d3fa76563d2ad8b0fe7e0508397280113783677f5a2edab16f4e1ac79a1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白祈昼",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 269,
          "sourceName": "人物详情：白祈昼",
          "contentHash": "sha256:9124cfd2dcc6518f34a29dd85937db391cb208d5dfae1165e504bb6628229f3d",
          "tavernObservableHash": "sha256:92368dc28fb5ed953c430f34402b59785ab3680d3073490f34a05dd0edbacafb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界宗门体系",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 270,
          "sourceName": "玄天界宗门体系",
          "contentHash": "sha256:8e8ae3e396f675916c31fb1fc50882fcb5afe1d5f354ddafe76265c7302f6588",
          "tavernObservableHash": "sha256:f38c40b24aafc045f87472ac9df873e16ab43157216c2069d21222730b33073d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_璃宫花火",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 271,
          "sourceName": "人物详情：璃宫花火",
          "contentHash": "sha256:37a3c7daafc7913c731280729eaf5a461b844f75c6ef0357a757bc5f981c3128",
          "tavernObservableHash": "sha256:7d1ff8a525491d28ec793de76ecaa161b885322174046978c8381c5b340e76ed"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_紫澪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 272,
          "sourceName": "人物详情：紫澪",
          "contentHash": "sha256:797c142ed2f08c0753c5999addaa670c7c1e96041af4d5a7e43f7e0683ec35c1",
          "tavernObservableHash": "sha256:af01e1479348ad8d50f25ce4a36112e5a5ed5dbf5bb59442496b3ef903617e94"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_万宝楼",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 273,
          "sourceName": "势力详情:万宝楼",
          "contentHash": "sha256:33a47eb7c5ad231a179a9d4f2df0533f041086dcf9f659b888fb2fb34079cf0a",
          "tavernObservableHash": "sha256:6463d873caa55f2ceb8f5587b4edb686b95ab2ef5afe5b7955b59c40331bc2bd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_黑金阁",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 274,
          "sourceName": "势力详情:黑金阁",
          "contentHash": "sha256:de182fd8effc09875595985916473613d4b0d2c4015571d7e838b897eab41416",
          "tavernObservableHash": "sha256:d9ad00e7d56e673aeffc5a97398caf5316cfe8c1562361495e38058cd9cfefb0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.npc人物修行",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 275,
          "sourceName": "NPC人物修行",
          "contentHash": "sha256:ea93bd336b83cfeea044e489f5c08764e3f1071cf248eac1760d3b1cd2e59671",
          "tavernObservableHash": "sha256:e4db98c13e7e51f16a77f0060783d7650d030a9de43bea6c8b07309da701c0c3"
        }
      },
      {
        "entryId": "daoyuan.character.金玉满",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 276,
          "sourceName": "人物详情:金玉满",
          "contentHash": "sha256:5ea34d12e40a1b5f34a3d2fb228eb901b47572f805746f9e3f9c4838fb77c3cc",
          "tavernObservableHash": "sha256:66879e14e3bd117a3c0330b541e06136450ac6127556c891b1e4b996e671950d"
        }
      },
      {
        "entryId": "daoyuan.character.小翠",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 277,
          "sourceName": "人物详情:小翠",
          "contentHash": "sha256:412c4c25435f103253920d2d46169cda4fc0c134ec8ecc3f5bb8d1d456ef9ab4",
          "tavernObservableHash": "sha256:298e576b1298c785400fab800427cd91fb10f7e37b91c4aac32c2db2174aa496"
        }
      },
      {
        "entryId": "daoyuan.character.万金柝",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 278,
          "sourceName": "人物详情:万金柝",
          "contentHash": "sha256:37d2e7912d83cd3c8e43abab79530f7d0947a9bf3d27289960c7daeb81b6420e",
          "tavernObservableHash": "sha256:942e4eedaddc5eb4bd1590d282c8d15103e910c029b900b22a5dc688deb4bb28"
        }
      },
      {
        "entryId": "daoyuan.character.万璇玑",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 279,
          "sourceName": "人物详情:万璇玑",
          "contentHash": "sha256:a6d1b4887ff12433c69f04e68e0a7e03e66348606d56960f2aedeb3ff5d61134",
          "tavernObservableHash": "sha256:3a2230ee00c8735640d74613e64df84260c8a9cbcfff3b30f5dc9e1a0a91dda2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_叶焚渊",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 280,
          "sourceName": "人物详情:叶焚渊",
          "contentHash": "sha256:6b8168d0e7284b10d4cedbc319d64c0f5f3c177432052ece015b7de94189fd86",
          "tavernObservableHash": "sha256:e7371c32b4e1ddf77c12a0b83cc987aabc45095302b12328f8cfc96a6a42d9e4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_显宝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 281,
          "sourceName": "人物详情:显宝",
          "contentHash": "sha256:1b91bf3d50d454c9ec73f547137641febc6e11049cd2094e44800ab03bcc481c",
          "tavernObservableHash": "sha256:be72c27f30853f5bce6e733b8ed4a6832a7151daa3fe75bf1739c6a86251dd5d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_海伊",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 282,
          "sourceName": "人物详情:海伊",
          "contentHash": "sha256:07635243cc6656824d6510ebaf00b9d8d17e66eab83dad2af53df10a6decfafe",
          "tavernObservableHash": "sha256:564fc3ce9e9de7c7f568755e3cae12515b2475bade6f7a40037dec5e252c71dc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_柳舞蝶",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 283,
          "sourceName": "人物详情:柳舞蝶",
          "contentHash": "sha256:c7960ad67badbb2dacd90fcdeed716a7f810c0058459eb8e35089ea84b484e3e",
          "tavernObservableHash": "sha256:92579fdd3802bca4b41f8e14b9c98feeab14af69473626727e32b95e581e7f4a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白疏影",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 284,
          "sourceName": "人物详情：白疏影",
          "contentHash": "sha256:d9b16c31924d7bb78219232a3124786c27835160344675b7c22d2a1d995c9c86",
          "tavernObservableHash": "sha256:95b1a2f32859599cba21d135e647b87998e74d0acb725dad840a62f5098c11d2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界动态人物相遇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 285,
          "sourceName": "玄天界动态人物相遇",
          "contentHash": "sha256:1da2a701cc2570402558931278f6957ff1710233539e2182ae2dfe1237afe0bb",
          "tavernObservableHash": "sha256:859ef2c1cc126cbc0fc123e501d3d0e535e9d6d8b8e102eebb4265724b9578df"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界动态人物相遇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 286,
          "sourceName": "仙界动态人物相遇",
          "contentHash": "sha256:75303eba9de5598cc7a8548d5329b7b43f70dae1afb0a0b967c65c30891ae100",
          "tavernObservableHash": "sha256:ab936690d797dfe2d278b9d044e46487c5adb8fe6a758b51c161452b842e70d7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_李溯",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 287,
          "sourceName": "人物详情：李溯",
          "contentHash": "sha256:7a89efed78f3b282c10f5bf27606a3ea91f216b64c7bba22f190dd46f6fd5ecd",
          "tavernObservableHash": "sha256:ebe6f1bd814ccdde7f8b53d4416c80cd7dd83c2660af8ec646f93941e5dc3e9b"
        }
      },
      {
        "entryId": "daoyuan.character.百铃",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 288,
          "sourceName": "人物详情：百铃",
          "contentHash": "sha256:f86240e39e7dca3db1e8f5c4e38220668bac1bb25ea7d12e02c6e46db81944a6",
          "tavernObservableHash": "sha256:b0fe463d2ef492f58b1ad0c62b568275d8e99001098a2c7da5e66a6d3ecf6ff0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_樊月汐",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 289,
          "sourceName": "人物详情：樊月汐",
          "contentHash": "sha256:f55c24ccd264f4e14cd87d7a8d7d6e52742139b0e822cbbfbbe13df941ac0c5e",
          "tavernObservableHash": "sha256:6cf74bb1233e9ac5cc17d488eb375c9eb134c2dbac0f05e1eb48580b29b4a028"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_卡斯蒂利亚_哈布斯堡",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 290,
          "sourceName": "人物详情：卡斯蒂利亚_哈布斯堡",
          "contentHash": "sha256:cb48657bfab08a74382c2b7105e6259c624ed089aeb37c647da787220f66da35",
          "tavernObservableHash": "sha256:dcd0931d257d168f2aa32117a92acaf7b2a8a6d5d44676b39dcb6bdd9bd65f05"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_君姝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 291,
          "sourceName": "人物详情：君姝",
          "contentHash": "sha256:9786674200488aa164b9a072815ef0fbb932b673c5926038ce24d740cf2f0eec",
          "tavernObservableHash": "sha256:0f7f3b3f3f2c9466a502d787855b860a781d43f609a9395947937fe9bcacfdf9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_代安池",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 292,
          "sourceName": "人物详情：代安池",
          "contentHash": "sha256:421a444550d62b8aa406df21e9d805aab532702e53f15c0e8e807ae0ceb98ad1",
          "tavernObservableHash": "sha256:18bd2c77a4422bafcff3d6de9eb954eaa46a791ebd5eb3f2c7eb6e741d602267"
        }
      },
      {
        "entryId": "daoyuan.character.桃幽",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 293,
          "sourceName": "人物详情：桃幽",
          "contentHash": "sha256:8d590313e5690b3e427fbf41787d0ff6caa9c1348b6a491919429c2a099c2c21",
          "tavernObservableHash": "sha256:5891a8004bac0957edd30b9d44e088befa1431e9b9bc67d747aa402b277a0862"
        }
      },
      {
        "entryId": "daoyuan.character.颜小落",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 294,
          "sourceName": "人物详情：颜小落",
          "contentHash": "sha256:827ce2a7368c1b3d616fecaca92d9910e07bc1a50f8ecb03c61af203b5897ac0",
          "tavernObservableHash": "sha256:668f9d2b01964d2cc129eab311473a6b17232218eca2b338ddeaffee7c550a91"
        }
      },
      {
        "entryId": "daoyuan.character.桃夭诺",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 295,
          "sourceName": "人物详情：桃夭诺",
          "contentHash": "sha256:35546f605a5cbd9928a3a6d221989e88163a5a6c044b74f1abdd491d883e5c57",
          "tavernObservableHash": "sha256:84622526bc5c199d07ca19de5394e3ba8ba1e02b86188c8dd1f25adacc85df27"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏慕渊",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 296,
          "sourceName": "人物详情：苏慕渊",
          "contentHash": "sha256:046cd9962ac6d4ed075d8e60ed7abbd072e1a3f1692f89e9746fd3a897628e8e",
          "tavernObservableHash": "sha256:e7f120ba059d03074f82effb27055f184839de63b532ce6068a5a9aea65a9ecd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_姬觅弥",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 297,
          "sourceName": "人物详情：姬觅弥",
          "contentHash": "sha256:e1c01ca7c288e369315d60172b9476a53c854d229a1da84d587edc9bafdec7d5",
          "tavernObservableHash": "sha256:92c48fa1b4eef7dc35e42dec66fcae50a035f4baf091e0b2e0ef76529e2c3b7e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_燕重微",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 298,
          "sourceName": "人物详情：燕重微",
          "contentHash": "sha256:5f42056493b6972452b2eddeb8a25ce1f5e03690ecf6ad4782e4aaf79f1d9efe",
          "tavernObservableHash": "sha256:298d49c9f773ab18f1476a0dfd5a099324a2fa46d92b606610733282d5c34123"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林素铃",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 299,
          "sourceName": "人物详情：林素铃",
          "contentHash": "sha256:80b1a6b56c81d903804947bab9a607b4ccdfb344cf6b805122e2edd39fa41426",
          "tavernObservableHash": "sha256:37113c99fd37ca3712151fa28f78828f17a1f98b22ee94f757e64105d76fb660"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_李铭",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 300,
          "sourceName": "人物详情：李铭",
          "contentHash": "sha256:45ceb4c0208050481fd0b0ebe4617266dd783209fac22b1ebe19a6b4ebc064a0",
          "tavernObservableHash": "sha256:1b9fdfa6cf4327ed1dbb7f3a5788eb4a28cbf5744ebb170fff5d29741492a9a9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏清漪",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 301,
          "sourceName": "人物详情：苏清漪",
          "contentHash": "sha256:990c40b7d7537e866dd2e9bd6665d327f90e20fc77deb49326c65d2759f26228",
          "tavernObservableHash": "sha256:de0cbbdaadd818825121cf81a19dbdec1412ac651bcdd3625925cb80da9af9ae"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_桃花宗",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 302,
          "sourceName": "势力详情：桃花宗",
          "contentHash": "sha256:1adea26ff33e7628dcc7182501c6bd2018a9e4a88c8d5843fba162057acd5f47",
          "tavernObservableHash": "sha256:a037f2e94015f61b96ff0b5c29a790b6ffb714bef0075b83fa106af31a78f424"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_姜梦",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 303,
          "sourceName": "人物详情：姜梦",
          "contentHash": "sha256:4e2c8575c9e14376ff7cab0dcc0dcfb498a578141799d0abc8a43e6f03366c68",
          "tavernObservableHash": "sha256:cc71f70e8b561203260798c882c3439c0c23066bbf9b4670bfe9f91d02c734a1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_云初未来",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 304,
          "sourceName": "人物详情：云初未来",
          "contentHash": "sha256:78e30cc52f325e4a0b613c1870cde65ecd60213f3097508b1d7b33b25d481fe6",
          "tavernObservableHash": "sha256:9e192eb45a8b03c0052b044df56c36dd6f46a628db92d535fa6a336dcd24c419"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白倾颜",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 305,
          "sourceName": "人物详情：白倾颜",
          "contentHash": "sha256:6ff4dbd8dce138f4a522fff8e208f19817fa03928afe4c83084d0b41499dd5d7",
          "tavernObservableHash": "sha256:76f4a261c0509d89b1ebbdb60b0df1f2baf12530a99433850351363baf2cf6a6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_顾清清",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 306,
          "sourceName": "人物详情：顾清清",
          "contentHash": "sha256:22e99baad4d5e992352de6ed1288f24ee2d87ba2629bc56c7c9bdeb85f3fbdec",
          "tavernObservableHash": "sha256:0fc69ced0ce9d06353f9fdb004d6b60e897315dffd0241f81d6ae6b9e0aea7af"
        }
      },
      {
        "entryId": "daoyuan.regex.美化_变量更新中",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "ca6fe732-68f5-4a66-a729-27b15a38f29c",
          "sourceName": "[美化]变量更新中",
          "contentHash": "sha256:30944964aae7d654c81c6b89a24ea02e626f6eda4793ccb0908727a1cb6ef8fc",
          "tavernObservableHash": "sha256:22b3be95844a65d4ff12dd8442cde4420f4c4d3ad4a56d8872e2e469e1cc08ca"
        }
      },
      {
        "entryId": "daoyuan.regex.不发送_去除变量更新",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "74ec406d-c738-4c87-a3c2-1bb4c2e81d29",
          "sourceName": "[不发送]去除变量更新",
          "contentHash": "sha256:57dc5df887a5cd0e22d53b002e93915a2e2e9b6bda2f21feb8bd9cc1a0b1d44a",
          "tavernObservableHash": "sha256:bcf5f80d7b015a2cfefcd2de9cde7c16aba54aa94b040345dd656aa447f1cdbf"
        }
      },
      {
        "entryId": "daoyuan.regex.美化_完整变量更新",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "3079bdfe-d2c2-45a8-a9a8-4c55945548db",
          "sourceName": "[美化]完整变量更新",
          "contentHash": "sha256:e6617112807c80a00758a0f38e359970233277b42f065b9f9e7190678ca0328e",
          "tavernObservableHash": "sha256:ce0b7a51d0f5e96cf44af935e077490dfe1d79dac10ce3ba021755618ceda163"
        }
      },
      {
        "entryId": "daoyuan.regex.不输出思考",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "dc051ce0-419e-4a05-a39a-7a47855720b8",
          "sourceName": "不输出思考",
          "contentHash": "sha256:4d7aea8169e339d124fb1e4df5659a215a49bc94141dc41fd8cd1065bec94abf",
          "tavernObservableHash": "sha256:6605ba7a71a32a46565bea8bcc2d6457abc052cfe69887a46c12c08c33faa16a"
        }
      },
      {
        "entryId": "daoyuan.regex.仅输出最后三条状态栏",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "f00f48c2-26aa-4064-88ba-f39926743c6f",
          "sourceName": "仅输出最后三条状态栏",
          "contentHash": "sha256:835d014c4d547de256f8faf86dd54f495c75a0f57346b4c57ada65c0144b22ad",
          "tavernObservableHash": "sha256:f25019dde842eb6d4be1a2b263a2ff03559ae9411e99d1c9cdaaf0e3d470f8cb"
        }
      },
      {
        "entryId": "daoyuan.regex.xml状态栏",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "9abdff6f-f537-467f-9df3-74fd64881057",
          "sourceName": "XML状态栏",
          "contentHash": "sha256:3a5d617114a114dd06b54ff56031d74f229aa114df180d0d12705adbc316a7a2",
          "tavernObservableHash": "sha256:c8def03960e04f6c1476cd635927b8152f06dbcabd9d48e21bfd18fad741b706"
        }
      },
      {
        "entryId": "daoyuan.regex.mvu_statusbar",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "42f2dc7e-7433-420e-a2c1-b66c4de0f3bb",
          "sourceName": "MVU状态栏",
          "contentHash": "sha256:513152a92ed218861741906bf331cf405a371eeb014940f9bf691fc2b24dfc37",
          "tavernObservableHash": "sha256:ca2eb47b5c8a03acf2aefa5462093a0b21dbd54da426806a1e0d0162e53e4e0b"
        }
      },
      {
        "entryId": "daoyuan.regex.开局创造人物2",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "525b64bd-cb0c-4bc4-886d-fdd8d0a1c428",
          "sourceName": "开局创造人物2",
          "contentHash": "sha256:2a86efb2a17448f80c31e829677e3f41f966c9a5d3a20000a0745a560e4a418c",
          "tavernObservableHash": "sha256:cf3cba00ec58d28ccece104c4a5d7711a8f517fecb9001cc10635718f00c56d0"
        }
      },
      {
        "entryId": "daoyuan.regex.开局创造角色",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "03b7c8f9-80e2-4b35-acc3-55cbde64ca5b",
          "sourceName": "开局创造角色",
          "contentHash": "sha256:9a6be1349039226f4c8eecd4093a0a4c8ccff42cb8092ed939109669bb5d1b26",
          "tavernObservableHash": "sha256:d5ea1ca9a971b249ef091ab1619d21d5b38119de3dacb5ce2e68822603b95f2d"
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界低阶随机npc注入",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "50421786-fbde-475d-aa43-6ed546d1bbbc",
          "sourceName": "玄天界低阶随机NPC注入",
          "contentHash": "sha256:d0f3b594b8f8474b1b9fd6ffd82124092c9d7c3a565a2d3f6636182502d4b1bc",
          "tavernObservableHash": "sha256:0290c0746a5ec4e28f0bba6840939b5ccb0a755d66ba3a1c6b174ea9bf17965c"
        },
        "tavernRegex": {
          "id": "50421786-fbde-475d-aa43-6ed546d1bbbc",
          "scriptName": "玄天界低阶随机NPC注入",
          "enabled": true,
          "findRegex": "\\[RANDOM_NPC\\]",
          "replaceString": "{{random::灵玥::温月清::温小暖::慕清弦::苏灿灿::苏辰::龙傲飞::萧婉儿::苏媚::韩立::南宫婉::银月::白小纯::侯小妹::宋文::古月方源::石昊::商心慈::王林::红蝶::宫银叶::红莲::公孙清::辟易川::长孙镜华::晏青::欧阳灵::柳舞蝶::海伊::小翠::代安池::苏慕渊::燕重微::李溯::百铃::姬觅弥::林素铃::李铭::魏喑::唐弎::苏清漪::萧衍}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界低阶随机npc注入.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": true,
        "derivedFromEntryId": "daoyuan.regex.玄天界低阶随机npc注入",
        "tavernRegex": {
          "id": "50421786-fbde-475d-aa43-6ed546d1bbbc",
          "scriptName": "玄天界低阶随机NPC注入",
          "enabled": true,
          "findRegex": "/\\[RANDOM_NPC\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界高阶随机npc注入",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "8de4aaf2-cd8f-4f19-81ad-d793f1a4d1b1",
          "sourceName": "玄天界高阶随机NPC注入",
          "contentHash": "sha256:2f730f6de3bd71699e0ed363877a5c96fb6606f3c2fd890dd7d76eb871ac813f",
          "tavernObservableHash": "sha256:3f8b2bc44b3d2dbb63db0ecdc4769d31bc20db6ea9f96e76de6766b195c758d9"
        },
        "tavernRegex": {
          "id": "8de4aaf2-cd8f-4f19-81ad-d793f1a4d1b1",
          "scriptName": "玄天界高阶随机NPC注入",
          "enabled": true,
          "findRegex": "\\[RANDOM_NPC_HIGH\\]",
          "replaceString": "{{random::瑶汐::林雪::苏沐雪::白薇::苏清雪::玄虚::陆雪琪::慧空::般若::希夷::紫薇::炎帝::曦和::许千寻::绯月::秦心::秦浅月::幽梦::天妤::红绡::幽悦::凌月::星宿::凤灵儿::万金柝::万璇玑::乔梦玉::元容::黑姬结灯::玄璃::阳宇::林寒绾::朱离::小显示::叶焚渊::江楚楚::韩月灵::姬昊天::阴丽华::冰凤::姬紫月::苏千媚::青衣::樊月汐::卡斯蒂利亚·哈布斯堡::君姝::桃幽::颜小落::桃夭诺::姜梦::云初未来::白倾颜::小D::叶冰::云舒窈::广慧::大衍::烈阳::玄清::嫣雨烟::构军::噬魂::林欣::璃宫花火::阴罗::晚絮::金玉满::侯景::白祈昼::李牧::秦无夜::叶清::林妙音::九歌::白疏影::苏琉璃::袁琪::孔灵月::蛛心儿::敖凌霜::银黎::青练::柳青螭,顾清清}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界高阶随机npc注入.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": true,
        "derivedFromEntryId": "daoyuan.regex.玄天界高阶随机npc注入",
        "tavernRegex": {
          "id": "8de4aaf2-cd8f-4f19-81ad-d793f1a4d1b1",
          "scriptName": "玄天界高阶随机NPC注入",
          "enabled": true,
          "findRegex": "/\\[RANDOM_NPC_HIGH\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界低阶随机npc注入",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "8e7cc4c4-4c14-45ad-bfef-bc47ef61dc98",
          "sourceName": "仙界低阶随机NPC注入",
          "contentHash": "sha256:276b834407b5a07b98b03eec14e1badf77c32f0a578b835d5c1560c922976958",
          "tavernObservableHash": "sha256:4d673886462b675f5a5519fa465c0149b6870ef773dde2d242c29b70e43e4913"
        },
        "tavernRegex": {
          "id": "8e7cc4c4-4c14-45ad-bfef-bc47ef61dc98",
          "scriptName": "仙界低阶随机NPC注入",
          "enabled": false,
          "findRegex": "\\[RANDOM_FAIRY_LOW\\]",
          "replaceString": "{{random::柳依依::上官玥::苏清禾::云糯糯::萧玉寒::桃夭夭::苏珞刹::冥霜儿::楚玉璃::璃杏::杜月菲::萌梦::秦汐雅::叶婷}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界低阶随机npc注入.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": false,
        "derivedFromEntryId": "daoyuan.regex.仙界低阶随机npc注入",
        "tavernRegex": {
          "id": "8e7cc4c4-4c14-45ad-bfef-bc47ef61dc98",
          "scriptName": "仙界低阶随机NPC注入",
          "enabled": false,
          "findRegex": "/\\[RANDOM_FAIRY_LOW\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界高阶随机npc注入",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "011a1e59-caf6-4edd-83c1-ca651f2789da",
          "sourceName": "仙界高阶随机NPC注入",
          "contentHash": "sha256:a8838b6d49a86d2040aab55f16a9ee3f4415af035e85108b5fd5adcd147051a7",
          "tavernObservableHash": "sha256:67f1f0543c53dce3e4de665d3e752aa65d034d7c231d907d7bfda4310cd7db3f"
        },
        "tavernRegex": {
          "id": "011a1e59-caf6-4edd-83c1-ca651f2789da",
          "scriptName": "仙界高阶随机NPC注入",
          "enabled": false,
          "findRegex": "\\[RANDOM_FAIRY_HIGH\\]",
          "replaceString": "{{random::玖柒::南可熙::李未晞::舞弦琴::慕欣心::楚星绾::顾长枫::林若悠::苏绾影::凌阮阮::叶倾心::汐怡::顾幽梵::霖仙怡::白玖璃::青木璇::慕容无尘::慕容初袖::慕容落羽::钰仙儿::青渝::齐天麟::风梧音::凌天辰::凌紫嫣}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界高阶随机npc注入.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": false,
        "derivedFromEntryId": "daoyuan.regex.仙界高阶随机npc注入",
        "tavernRegex": {
          "id": "011a1e59-caf6-4edd-83c1-ca651f2789da",
          "scriptName": "仙界高阶随机NPC注入",
          "enabled": false,
          "findRegex": "/\\[RANDOM_FAIRY_HIGH\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界绝色榜人物注入1",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "b451ab2e-dc68-4f61-a4ea-6ffac2fac39b",
          "sourceName": "玄天界绝色榜人物注入1",
          "contentHash": "sha256:f882a29fb561aaad864b403b109cad157ec95f90f883c108c74590439365278d",
          "tavernObservableHash": "sha256:37f62a934443832fd536c149e8f9098ef7b979dcc58c50e1d3bd47c28d628cb5"
        },
        "tavernRegex": {
          "id": "b451ab2e-dc68-4f61-a4ea-6ffac2fac39b",
          "scriptName": "玄天界绝色榜人物注入1",
          "enabled": true,
          "findRegex": "\\[RANDOM_BEAUTY\\]",
          "replaceString": "{{random:瑶汐,林雪,苏沐雪,小D,白薇,苏清雪,叶冰,陆雪琪,云舒窈,般若,紫薇,大衍,曦和,许千寻,嫣雨烟,绯月,秦心,秦浅月,幽梦,天妤,红绡,林欣,璃宫花火,幽悦,凌月,晚絮,星宿,凤灵儿,公孙清,万璇玑,小翠,乔梦玉,黑姬结灯,玄璃,林寒绾,朱离,小显示,叶焚渊,江楚楚,叶清,韩月灵,林妙音,慕清弦,九歌,白疏影,欧阳灵,海伊,银月,南宫婉,红蝶,温月清,红莲,宫银叶,侯小妹,温小暖,苏灿灿,灵玥,阴丽华,冰凤,姬紫月,苏媚,萧婉儿,商心慈,苏千媚,苏琉璃,袁琪,孔灵月,蛛心儿,敖凌霜,银黎,青练,青衣,柳青螭,柳舞蝶,长孙镜华,白祈昼,金玉满,姜梦,林素铃,桃幽,颜小落,桃夭诺,百铃,卡斯蒂利亚·哈布斯堡,云初未来,苏清漪,君姝,樊月汐,李溯,姬觅弥,李铭,魏喑,白倾颜,代安池,顾清清}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界绝色榜人物注入1.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": true,
        "derivedFromEntryId": "daoyuan.regex.玄天界绝色榜人物注入1",
        "tavernRegex": {
          "id": "b451ab2e-dc68-4f61-a4ea-6ffac2fac39b",
          "scriptName": "玄天界绝色榜人物注入1",
          "enabled": true,
          "findRegex": "/\\[RANDOM_BEAUTY\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界绝色榜人物注入2",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "02a5a645-a664-4107-9cfb-2b5bad52dab9",
          "sourceName": "玄天界绝色榜人物注入2",
          "contentHash": "sha256:b132d0ab17f281c2dff5ba72f10a77a20b8d0044fd01444a4c04382e236ff1b1",
          "tavernObservableHash": "sha256:b1d358a9587cd95c6f67f0e3128ad0c4c8e8d082c1285145ed7d74cbf0e8e494"
        },
        "tavernRegex": {
          "id": "02a5a645-a664-4107-9cfb-2b5bad52dab9",
          "scriptName": "玄天界绝色榜人物注入2",
          "enabled": true,
          "findRegex": "\\[RANDOM_JUESE\\]",
          "replaceString": "{{random:瑶汐,林雪,苏沐雪,小D,白薇,苏清雪,叶冰,陆雪琪,云舒窈,般若,紫薇,大衍,曦和,许千寻,嫣雨烟,绯月,秦心,秦浅月,幽梦,天妤,红绡,林欣,璃宫花火,幽悦,凌月,晚絮,星宿,凤灵儿,公孙清,万璇玑,小翠,乔梦玉,黑姬结灯,玄璃,林寒绾,朱离,小显示,叶焚渊,江楚楚,叶清,韩月灵,林妙音,慕清弦,九歌,白疏影,欧阳灵,海伊,银月,南宫婉,红蝶,温月清,红莲,宫银叶,侯小妹,温小暖,苏灿灿,灵玥,阴丽华,冰凤,姬紫月,苏媚,萧婉儿,商心慈,苏千媚,苏琉璃,袁琪,孔灵月,蛛心儿,敖凌霜,银黎,青练,青衣,柳青螭,柳舞蝶,长孙镜华,白祈昼,金玉满,姜梦,林素铃,桃幽,颜小落,桃夭诺,百铃,卡斯蒂利亚·哈布斯堡,云初未来,苏清漪,君姝,樊月汐,李溯,姬觅弥,李铭,魏喑,白倾颜,代安池,顾清清}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界绝色榜人物注入2.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": true,
        "derivedFromEntryId": "daoyuan.regex.玄天界绝色榜人物注入2",
        "tavernRegex": {
          "id": "02a5a645-a664-4107-9cfb-2b5bad52dab9",
          "scriptName": "玄天界绝色榜人物注入2",
          "enabled": true,
          "findRegex": "/\\[RANDOM_JUESE\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界绝色榜人物注入1",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "adacad05-93c7-4cfa-b54e-33d384825a54",
          "sourceName": "仙界绝色榜人物注入1",
          "contentHash": "sha256:2f8d0eb5537504b26aff5abba748e107e84e276e1ad1a468f7db4d159e4f3d39",
          "tavernObservableHash": "sha256:e13420e84ba1a682e05635245ac9220b0480e93c6eb13d62a48352dfce4d26ac"
        },
        "tavernRegex": {
          "id": "adacad05-93c7-4cfa-b54e-33d384825a54",
          "scriptName": "仙界绝色榜人物注入1",
          "enabled": false,
          "findRegex": "\\[RANDOM_XUAN\\]",
          "replaceString": "{{random:玖柒,南可熙,李未晞,舞弦琴,慕欣心,楚星绾,上官玥,柳依依,林若悠,萧玉寒,苏清禾,云糯糯,苏绾影,凌阮阮,叶倾心,汐怡,桃夭夭,苏珞刹,霖仙怡,冥霜儿,楚玉璃,白玖璃,青木璇,璃杏,杜月菲,慕容初袖,慕容落羽,萌梦,钰仙儿,青渝,风梧音,秦汐雅,凌紫嫣,叶婷}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界绝色榜人物注入1.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": false,
        "derivedFromEntryId": "daoyuan.regex.仙界绝色榜人物注入1",
        "tavernRegex": {
          "id": "adacad05-93c7-4cfa-b54e-33d384825a54",
          "scriptName": "仙界绝色榜人物注入1",
          "enabled": false,
          "findRegex": "/\\[RANDOM_XUAN\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界绝色榜人物注入2",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "c4a0fb64-9a1d-414e-b856-d8e09cae7385",
          "sourceName": "仙界绝色榜人物注入2",
          "contentHash": "sha256:42b48ebabdeaed316695fab361e804ddfb68d7138ce019ebb2721aa88966f453",
          "tavernObservableHash": "sha256:a8794165d343f51f449919ffaf9dc73e1e2b48e58ac6039eef0b8936bffa18a8"
        },
        "tavernRegex": {
          "id": "c4a0fb64-9a1d-414e-b856-d8e09cae7385",
          "scriptName": "仙界绝色榜人物注入2",
          "enabled": false,
          "findRegex": "\\[RANDOM_XIAN\\]",
          "replaceString": "{{random:玖柒,南可熙,李未晞,舞弦琴,慕欣心,楚星绾,上官玥,柳依依,林若悠,萧玉寒,苏清禾,云糯糯,苏绾影,凌阮阮,叶倾心,汐怡,桃夭夭,苏珞刹,霖仙怡,冥霜儿,楚玉璃,白玖璃,青木璇,璃杏,杜月菲,慕容初袖,慕容落羽,萌梦,钰仙儿,青渝,风梧音,秦汐雅,凌紫嫣,叶婷}}",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      },
      {
        "entryId": "daoyuan.regex.仙界绝色榜人物注入2.workshop",
        "kind": "regex",
        "provenance": "build-generated",
        "defaultEnabled": false,
        "derivedFromEntryId": "daoyuan.regex.仙界绝色榜人物注入2",
        "tavernRegex": {
          "id": "c4a0fb64-9a1d-414e-b856-d8e09cae7385",
          "scriptName": "仙界绝色榜人物注入2",
          "enabled": false,
          "findRegex": "/\\[RANDOM_XIAN\\]/g",
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.2.0', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>",
          "trimStrings": [],
          "source": {
            "userInput": false,
            "aiOutput": false,
            "slashCommand": false,
            "worldInfo": true,
            "reasoning": false
          },
          "destination": {
            "display": false,
            "prompt": true
          },
          "runOnEdit": true,
          "minDepth": null,
          "maxDepth": null
        }
      }
    ]
  }
};

export default manifest;

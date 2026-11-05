/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
const manifest: unknown = {
  "schemaVersion": 1,
  "data": {
    "coreVersion": "5.4.2",
    "source": {
      "catalogVersion": "v54",
      "formalName": "《道渊》v5.4.2",
      "aliases": [],
      "contentHash": "sha256:09cd4f80e75a6c2bd9ae45fba8df8cf8e5b0395528a09aa752798e866194d1fd"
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
          "daoyuan.worldbook.人物详情_顾清清",
          "daoyuan.worldbook.详细_万祀尸皇经",
          "daoyuan.worldbook.详细_幽悦神通",
          "daoyuan.worldbook.详细_本命天尸_烬璃",
          "daoyuan.worldbook.人物详情_绯萝",
          "daoyuan.worldbook.人物详情_月珑",
          "daoyuan.worldbook.人物详情_辛绫",
          "daoyuan.worldbook.人物详情_幽姬",
          "daoyuan.worldbook.人物详情_玄曦",
          "daoyuan.worldbook.人物详情_霜甄",
          "daoyuan.worldbook.人物详情_蜃娆",
          "daoyuan.worldbook.人物详情_袁战天",
          "daoyuan.worldbook.人物详情_虚渊",
          "daoyuan.worldbook.生成类",
          "daoyuan.worldbook.基础类",
          "daoyuan.worldbook.玄天界人物",
          "daoyuan.worldbook.仙界人物",
          "daoyuan.worldbook.关键人物",
          "daoyuan.worldbook.分隔符",
          "daoyuan.worldbook.境界类",
          "daoyuan.worldbook.玄天界信息",
          "daoyuan.worldbook.仙界信息",
          "daoyuan.worldbook.开关",
          "daoyuan.worldbook.物品",
          "daoyuan.worldbook.特别人物",
          "daoyuan.worldbook.mvu",
          "daoyuan.worldbook.oc人物",
          "daoyuan.worldbook.世界底层法",
          "daoyuan.worldbook.妖族人物_萝敏",
          "daoyuan.worldbook.人物详情_檀虹羽",
          "daoyuan.worldbook.人物详情_尹熙雯",
          "daoyuan.worldbook.人物详情_岚清影",
          "daoyuan.worldbook.人物详情_岚德",
          "daoyuan.worldbook.人物详情_艾瑟莉雅",
          "daoyuan.worldbook.人物详情_残无心",
          "daoyuan.worldbook.人物详情_毋忘",
          "daoyuan.worldbook.人物详情_祈",
          "daoyuan.worldbook.人物详情_龙清宛",
          "daoyuan.worldbook.人物详情_苏半夏",
          "daoyuan.worldbook.人物详情_洛挽心",
          "daoyuan.worldbook.人物详情_叶云娇",
          "daoyuan.worldbook.人物详情_夜魅魇",
          "daoyuan.worldbook.人物详情_古娜扎",
          "daoyuan.worldbook.人物详情_苏灵素",
          "daoyuan.worldbook.人物详情_白玖",
          "daoyuan.worldbook.妖族人物_白噗噜",
          "daoyuan.worldbook.人物详情_天铭虚",
          "daoyuan.worldbook.人物详情_文十七"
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
          "daoyuan.worldbook.initvar_初始",
          "daoyuan.script.mvu",
          "daoyuan.script.mvu_schema"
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
          "daoyuan.worldbook.防全知",
          "daoyuan.worldbook.天道战斗审查"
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
          "daoyuan.regex.仅输出最后三条状态栏",
          "daoyuan.regex.不输出思考",
          "daoyuan.regex.隐藏_天道判定上下文过滤",
          "daoyuan.regex.xml状态栏",
          "daoyuan.regex.天道战斗判定",
          "daoyuan.regex.行动选项_修复版",
          "daoyuan.regex.行动选项对ai隐藏"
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
          "daoyuan.regex.mvu_statusbar",
          "daoyuan.regex.吃鱼_mvu状态栏_v1_9_5"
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
          "daoyuan.character.百铃",
          "daoyuan.character.谭茜"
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
      },
      {
        "id": "daoyuan.mvu.floating_statusbar",
        "displayName": "MVU 悬浮状态栏",
        "description": "在酒馆父页面显示 MVU 悬浮状态栏。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.script.mvu_floating_statusbar"
        ],
        "dependencies": {
          "daoyuan.worldbook.core.mvu": ">=5.4.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.wiki",
        "displayName": "道渊 Wiki",
        "description": "道渊词条查询 Widget。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.script.wiki"
        ],
        "dependencies": {
          "daoyuan.core": ">=5.4.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.workshop",
        "displayName": "道渊工坊",
        "description": "角色卡内的道渊工坊入口与运行时。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.script.workshop"
        ],
        "dependencies": {
          "daoyuan.core": ">=5.4.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.phone",
        "displayName": "道渊小手机",
        "description": "道渊小手机界面与 MVU 数据交互。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.script.phone"
        ],
        "dependencies": {
          "daoyuan.worldbook.core.mvu": ">=5.4.0 <6.0.0"
        },
        "conflicts": {}
      }
    ],
    "contentVersion": 2,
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
          "contentHash": "sha256:0e9bd730c81f68d8682c726d6cde8241888eb6be8f0fbead81563f91345a324d",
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
          "contentHash": "sha256:9d4caa47611f3c3e521167b4d5a19a0cbc6931e3cf5f9b27cab54aa654251060",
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
          "sourceName": "人物详情：林若悠",
          "contentHash": "sha256:6868a783ca9cf508d7082223af8e75353faf9c06cebe8f223a6b2b0f0975419d",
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
          "sourceName": "人物详情：宫银叶",
          "contentHash": "sha256:550fad9c0b2cb70d1bf69574b3a43cf6d0776c811d67bd0ca2ace409005fdcfe",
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
          "contentHash": "sha256:13878263570483b251904648ee546a23fca073574add6a2b1ad6d2d8da6514f6",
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
          "contentHash": "sha256:5054ea30f3880bb8fd8dde1b18d5a22ab40d4adbb19141644cdfaca9774db30c",
          "tavernObservableHash": "sha256:e63f8a4a30b093b99fb731e8af4c9923c125fc1bb3c726093f62f480cf439206"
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
          "sourceName": "人物详情：慕欣心",
          "contentHash": "sha256:d47ec91fbd44f3f757d36c2f1e29e8a0641c9013643c7eb0319528c2613b7df7",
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
          "contentHash": "sha256:25cd44d7466853af77939276198ed051b4c911abcbfe611935e5af2b7c23ea1a",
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
          "contentHash": "sha256:f2a02cbf155e223dfbdc2546b5442a42605ab05be5e69c61deb3490766317463",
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
          "contentHash": "sha256:9bcb087a6c3aae289f01b42983ab73015d4c974c4592e577a2215302b9830b21",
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
          "contentHash": "sha256:0154809e3267c8c3460a5aecdbfca07da15c06501b6eb55647a64c3bfce42fac",
          "tavernObservableHash": "sha256:f16dac9206c85bcd3ba9572a2900fa35e7f783a37b3678ab266834f3e6d9c8ec"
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
          "contentHash": "sha256:cdd2df23ffa31d8224c6a7a9b171ee598a8eaad8636040bd6c4424063bcfe6b2",
          "tavernObservableHash": "sha256:e15ed4bf30e825354158d9967bb944b3ea2c1e0e0542986dea6639b88f1c5de4"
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
          "contentHash": "sha256:a7e6ddd17a482f344731658641485307dc8b1365cc112861a3a68263f23da3ae",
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
          "contentHash": "sha256:2b39398b7476a73321406e6ca01aa559589a1b3a7dc07ca8dc97573027ee6201",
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
          "contentHash": "sha256:8a118016e319524e255b1dd11e771bae3d725b621577ffed2ce0d1806a88a986",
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
          "contentHash": "sha256:16d13fb98a235caa4bc3d06ea26c03b9dfe8a924edde47f6bb9b0c492f6663f6",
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
          "contentHash": "sha256:bb17ac39dda6355b9f3b402a3dc4a6edaae522a4430eb648dd85fee6f71f8711",
          "tavernObservableHash": "sha256:1ce61015ca79825f2ebeede844cd4388d83c65cd7abb09441e99910c8a4aa05f"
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
          "contentHash": "sha256:f8b02e29378cfbf696eea26aeae0b796b8f06d8eb7235b9a4ba456024e9a6f1b",
          "tavernObservableHash": "sha256:69c667409e08531dcf94e6e3913c4b0fca4ce6cb025ea48c3723f00e5f60fa6f"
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
          "contentHash": "sha256:e6be4f55e703869e6a3b8b4035bdcf4d1dc6f707e745fbaa5e03b65609a8f607",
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
          "contentHash": "sha256:182e1ce92a150acc3ced932f25f6c67be3448297b0333016a435f7093674bfe0",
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
          "contentHash": "sha256:a566e9701aa47a910f44d6bdefaf69091b58d02691297d63e546339f4350cf35",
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
          "contentHash": "sha256:2da96b6a478ebf1afb7cdb8683d403bf41861733df5a9f4e36507c96ebeb113e",
          "tavernObservableHash": "sha256:6345fe5ccbb6cc502dc37ac0b687461fa0b8b1bf1863a884944456401bd01fad"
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
          "contentHash": "sha256:0cd5a8e44c5f84eb2bc5e60ff16e6a340e7dd7c72a258902129ed7e6a7a117bb",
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
          "contentHash": "sha256:b33e71e1fb2eb1c7aa974b0a7e012dae759b8422924f4e5e2dc014462e6cd7b6",
          "tavernObservableHash": "sha256:30fa0630584d70520a295952f2a02fa0a6e96b36a17b3b884de1ccaa32989712"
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
          "contentHash": "sha256:6fe25108580351e7419f6d8d24e3466011de6de929b5130f8d5cfaef9fac031a",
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
          "contentHash": "sha256:0d00ef8a80f6f8faac4a5a892d49bf2ee57b5840231e46e685bac246e99c20d1",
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
          "sourceName": "地点：中央神州",
          "contentHash": "sha256:d2a37481d255a09a5ba7992a33d7645c0973dbe590028e9ccaa1f70e006c77dc",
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
          "contentHash": "sha256:4c02d4358178e9b129dc80d0c3009972e86ea1531127a63711c9542a27dc2c69",
          "tavernObservableHash": "sha256:7656c1864c74b3cfb7b64a6a59d59bf19154a5a3a879abf36a7a1a71521dfe1e"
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
          "contentHash": "sha256:403a1024b91b8bf59f5421cec1e11b27d998942214a681d339206bebe6bb9b9b",
          "tavernObservableHash": "sha256:e289c11d9ad9e6b82fb978377e4b68d094d8b5f446c946215a682a9f112770f2"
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
          "contentHash": "sha256:8e2ad38f11bf8e2f3fd528e01e0a8d9409b6892cff179c633d7f587c3320c6e0",
          "tavernObservableHash": "sha256:ae3e91bbdfac7d47933227153da1e7073371b0bb4958cde07156b33d54a95bf8"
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
          "contentHash": "sha256:3366fd1701b19b02c0325371ddeab26adbad737a2a769afa8490ea8f8efbac56",
          "tavernObservableHash": "sha256:32fe5d8bbdd065c8c07f4129eecb14aa2940216f9be6abc26f5b8bd6464441fd"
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
          "contentHash": "sha256:709df596e9d88c60e0d5179112398738397ea5c673455713ff631f81843e7727",
          "tavernObservableHash": "sha256:e540d8084b0d81c9169ccff1f5eff4f01eeaaa9d0a6b580b32bfc2d6592c73ea"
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
          "contentHash": "sha256:ba300331dcba072c5c608a8fbf3eac12a4fbad6370470a027c385c2bbe6afe9d",
          "tavernObservableHash": "sha256:5a669701ea89f300ef3ea4662e088f4c753fc4522221c0e582f66971dcb230aa"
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
          "contentHash": "sha256:0c0a52e7111a65269e36112aeaaac0964f20162085162e47a34188f06921cc90",
          "tavernObservableHash": "sha256:41856cb3f5dcb8ccf9a9e49e694a581430e847e253701f0db3c06536a94a33e3"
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
          "contentHash": "sha256:56ff3040d066667b221283d9b7a4f3fbf2e701cc48ca7dcbbaff0753e05e572c",
          "tavernObservableHash": "sha256:ae2d249927f81a29003d341836ae5e5dbd4f9fa0a08f5775d7bc468f93eaef1d"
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
          "contentHash": "sha256:2f1bdf9533ad8580679f49d85f6eed3496b9e59495c5ad17a27e0ed90bdc8124",
          "tavernObservableHash": "sha256:46f7e438bfe18c78d80b8a0877fa3fc896bec9db02cde89b04e5197e318344a1"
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
          "contentHash": "sha256:0642a1e4d65e549b53c6ec488c485ffb72ced52d79f19e321143e2d9d43b1476",
          "tavernObservableHash": "sha256:ddb931837df8eb957cd23a7f852f13dfefcb337ef600bf043ca8564f336a125a"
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
          "contentHash": "sha256:4ccdd0f10ff5836558278cbc886de7b9238d2ee8adda8cd269ebb4867b18d583",
          "tavernObservableHash": "sha256:5f5a62ba4f790653025bfab0cd0e274b6172b9c4da910cf3ed9fe6b530fee4e5"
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
          "contentHash": "sha256:50d56edacbef728de646ada32a25d24efc19b0c8f7b35795bd8af601fc17f5f9",
          "tavernObservableHash": "sha256:1f5e911b9a0f095b30c39fd47faa78b3fd78ec0e5d985dd029a556960b6badda"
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
          "contentHash": "sha256:bf1249bbb625bc87fd9b30ea695247b4a8a722e164e05152d0a3c36a1bd3550e",
          "tavernObservableHash": "sha256:0ecab31eb4a8dbd53c0e2911881838cc6478aeb941b45c5e70ddb466958c86a4"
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
          "contentHash": "sha256:c3e2623637876bf3e5a378c39dc172b541e936f4a3670e07282c361f40d650fe",
          "tavernObservableHash": "sha256:ec3920a21353ba7eaf425e5807d357b655ebfcc64aebec1daf7a814c8cbc74db"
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
          "contentHash": "sha256:1eaed1d57918f99428d3b4a927aecbb0a2e223ed0f090286d458e1fdbe455b10",
          "tavernObservableHash": "sha256:08398042d79764e588e0f6cd7b02369ea89ff279e45d309545845e71e4348bc4"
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
          "contentHash": "sha256:1ba439a45c458877ad20ccd2a8c6eb296d3012fc5352a00a940e70d2071f28dd",
          "tavernObservableHash": "sha256:3adf75e5ea51131b8c6a8bfef9d56e079551487e2b4462b89b9feaf50a815425"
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
          "contentHash": "sha256:3b34ff8343aa974a46661ae47f3d8cff3f46ec723a3275205fee0c528a0b3193",
          "tavernObservableHash": "sha256:a6322b1f18ff3a8e15c79bf89e62d55c083ec260ce4157f00f9e0cabbd0cb350"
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
          "contentHash": "sha256:063f0b53c4d16bd45629d80c9f19d06c5e0aed0b092fc4d3344c9362e457d19d",
          "tavernObservableHash": "sha256:04285f698cbb26fcf5fae02e86e780d48e1531a1c8698e4c887b869814ee4baa"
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
          "contentHash": "sha256:986e8f696566b5762d3fbafb92c09d847b8e08bef476e8740e31b0bc5694de23",
          "tavernObservableHash": "sha256:6ad74c2ac7114e5fb3a466e70e7053da89250abfe59566344fed9f4824ffe572"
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
          "contentHash": "sha256:f0e4a5ad3282a6bb4e4435225a43ec96733fb776331b46444168614d63fc22cd",
          "tavernObservableHash": "sha256:ae0731fa890d4ac9c2f439d6061dec63d76b9e161a973701fd80cb5ffd5bfa9b"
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
          "contentHash": "sha256:d5e80e790def4bed758994895243b05c50a6f8e2db4fa61da96659df5c32b78c",
          "tavernObservableHash": "sha256:d1c62eb7b24e18e47742dedd2e79cd6e2cbbf9f497c3bbe37bbb7a70019fb9a0"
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
          "contentHash": "sha256:a9f7fe1142178f9f5fc3c0b3384f05f0562d27796f8a577a11e11d92723a6682",
          "tavernObservableHash": "sha256:6e3149634769d9677c2e4903b772550d295e02e67ceb51070d298311d9c4a0ef"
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
          "contentHash": "sha256:1cefa7a489a5f57508979872ce8e9339a2de752dede404ee184008689fecca01",
          "tavernObservableHash": "sha256:fb9c013607538f68121221771127776773bb13f3ba0f7d44a1a4171cb1cfe3d9"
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
          "contentHash": "sha256:118a06f289c64cca149f588ddf6f5ab8b67510e541d77d8c0a656e1049a37867",
          "tavernObservableHash": "sha256:6d8a28280ab58ea9cd3b62650e05eb4f2f213e063adc8e3c98b582e16417ffd8"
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
          "contentHash": "sha256:32fcafcb8f0e1aa25429d92ec75272daba90d7fc3c937f14024c180466d8d95b",
          "tavernObservableHash": "sha256:69debca4a1ac1b85fcd9dc8f6fda2c5bc268c4e8427a6e86e06869c82d2d895c"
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
          "contentHash": "sha256:f18580b4c1c7f8d5b6c497c360a2f26b8eb9275214aedd658b9a2e4715b75ba0",
          "tavernObservableHash": "sha256:cb270bced6e7209e429f1b9cead16b2bd4e9c80fb10f47bc5b74739b5921f3f8"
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
          "contentHash": "sha256:9fb3d455daa3963d71ff5209e2e44ee5ea88157443032dedd9baef4ded074fa8",
          "tavernObservableHash": "sha256:aab86886a8d7df3145733acff296af4a62eb741e8c296cf58d453d08701611f9"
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
          "contentHash": "sha256:1163d271cde2f273e3ea6a62ceba1c151f2ee7539c04cf559bdcecc286cf6841",
          "tavernObservableHash": "sha256:0e578abc84119718df4fc714ca8cfc74c6d3f3a145a8b629b435cc3db9837f0e"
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
          "contentHash": "sha256:924b083528550357c75f0e0f6d7404065aa5fb0b05d76fb0f4ff15b7f4b0dc53",
          "tavernObservableHash": "sha256:0bf370e628732670d65749702dbb2961777e9da66927e584815d4b2cd1f3bedd"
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
          "contentHash": "sha256:aa90b2de10014b3c0c03ddce8c8391f7019096d60452e47657163eee6f777fd9",
          "tavernObservableHash": "sha256:5eb21d21733718244227012a50d0eb715170b9c94d73ac062b4cb61b46dbddb7"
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
          "contentHash": "sha256:a7501135fec449358dcb732007087e9f9d8421e058c68b915bab4e12da864a95",
          "tavernObservableHash": "sha256:11e8ad3b9175424df4dfba3abea1f036e14ab9f9d63d061668f6da553dc8998c"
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
          "contentHash": "sha256:83c7485043dfb2ebb884a8d39ea00b1abff002607bd4a4584dfa98ccd0be7332",
          "tavernObservableHash": "sha256:7c42df91a1b6f409d1740cc1dd0fe7b1dc45ae66e16ed4a8377fbf0ca19288a1"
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
          "contentHash": "sha256:e2217b133d7f82d450c0a99a2cd895545a3da59fa31b218f26e678f6ca5c88b7",
          "tavernObservableHash": "sha256:b927c6d709bef9814b10fc7a4daa5cc8beaa136f886e58352e051c918735c910"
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
          "contentHash": "sha256:768998b5f725e2ca3f9a100d0ac1720bd6d900c5f716d516a7b27a1ee224f810",
          "tavernObservableHash": "sha256:16c6393be7dbd8f8ef7e23dc6062b3956f8866d097a8a4f6fd6a27067403c544"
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
          "contentHash": "sha256:516118f71b02d768328f4039d73907ae6d240507083179935ffd3c0b2445d348",
          "tavernObservableHash": "sha256:ec102c30b9f91dca042c1a7a93763cf56b808b6ef1864b67b8acc7bd0ac41e50"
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
          "contentHash": "sha256:6ede7531fa32015d95eefecbd2e9e542ee414364028ca142a0575452abbee67a",
          "tavernObservableHash": "sha256:a70daf47004d0055f4b874435830bb793e94807cc4594bc2a0f3476d186d3607"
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
          "contentHash": "sha256:edf3d2f21f5645a78d0b1377894aa5c14c8b61471e01fb6d60ec51b4be4fc7be",
          "tavernObservableHash": "sha256:ee924a77dc7cf65105b387d8f3b9cdb1103a07933d6344e07459fe5e2c3da294"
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
          "contentHash": "sha256:ba6c36d163546ae46b4844e7b8350382afee08861280774dbc2f9b17d5d1c72a",
          "tavernObservableHash": "sha256:d3e30355309b3e828d72d11fdbb12458202a554b7983696178f338644d75ff5c"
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
          "contentHash": "sha256:2398224988597727b7ce99f5f43e775c9fdd03efefc72fff92255b658f89b17c",
          "tavernObservableHash": "sha256:5a550738a342698f412851ed4ef1224c18139411345db5d930858855c5c9907c"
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
          "contentHash": "sha256:f19317a5a5503a43aacdb2e37713158f83dbb62091500a1184decddaf9438497",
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
          "contentHash": "sha256:98758c772648b73efad1fbb50f8fa25904e68818532ff0a9d6d915cb36c38319",
          "tavernObservableHash": "sha256:f5c7e093f8053149395095ff11ecd479f0012860c315622e77de56ea6fafd2c4"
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
          "contentHash": "sha256:b158339b86d0da1ae45bf46b5f82b5fcf41d95ac5ecc8488c3438f162a0950cc",
          "tavernObservableHash": "sha256:eab0f3376c26ca1d2e48deb4cbbe3156794c16418d2564c67c7bd48400dc2584"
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
          "contentHash": "sha256:6fc79cb5b6a15e89855e91b2b437e06cbd19df7e9c943cc7c0563d431ac56a24",
          "tavernObservableHash": "sha256:35efc83352a5626a11b9db8e7c1272c761d3131fc96283072166e5ed7cc78f10"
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
          "contentHash": "sha256:864fdacf06feaf21813dbf4dfc64d5c36461aa94fe330c206afcb7e7c815cbff",
          "tavernObservableHash": "sha256:3b31a3c628178a1823ca8950f19ce34be5de8ef61988387ae7e12b42337a4cb0"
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
          "contentHash": "sha256:48f0f8bdd32f99701eb26f61bed5a0f56ed614a1994226236fefcaab2b2b3809",
          "tavernObservableHash": "sha256:f855c120b8df58d7e5c0fc2b7ee990fbcd0d6a52aa0f021f47d328658ea1569e"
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
          "contentHash": "sha256:4cf5f54b5011aca7424b8399bef0248a46a659f7ec8c5eb73e4d1974bcbe61ea",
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
          "contentHash": "sha256:337ccc9d1ce887f023e3dd87eff5b2b442332135ec4ea8b83b9d933a3969f2d9",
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
          "contentHash": "sha256:6f56286e0ff1702068d2c90c58172fdc8066648debb844da285c812f466e7b3e",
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
          "contentHash": "sha256:da0208f2302f0358a0f70c84a6143bac711b4311b4245a050d4eef8385242a56",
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
          "contentHash": "sha256:78d8c1f19bbfe406204bd0c10ed204c2ed661eff509b4b7e336c9b1f14e00f67",
          "tavernObservableHash": "sha256:7f30053c19d992e5ccf204b002529fdbee3cbcb60ca2f8dd6ff454613b7f767e"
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
          "contentHash": "sha256:9e5618352f1e316cc8ec2e87cd4ac3c84d62e89b35b2f3ddf0316811df95df5e",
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
          "contentHash": "sha256:e5f138367542879eb5efbc1cf24c771113b73a29648862db53f7baaa66dabf6f",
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
          "contentHash": "sha256:d1ff1abe7ba677d4f064d1842f7d1376833b5808220eff947f42a534e61dd303",
          "tavernObservableHash": "sha256:68f32bca8f4810e3389b70180c88374b1940cf34e157d3eefc50372e6ccc8c85"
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
          "contentHash": "sha256:5a536a32684496fdc84f770d091ffb3e8dd56131e60d685b9548f71d359ce79f",
          "tavernObservableHash": "sha256:db09571e7e46a45fdd9b30b4101a647f0d41b3d5dce4cb8a74d8ba9e35736507"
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
          "contentHash": "sha256:d5955f12c2499a73edbbbac9b7a1a4b3eb1e015137cd1a0c27f47d80d75346e4",
          "tavernObservableHash": "sha256:ba0e34f77e4a4266e34b3ad407492981736138415bc415bce386396592a903e6"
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
          "contentHash": "sha256:ccab4593fbcf8c5a7a488fee6a0e88c861e58928345d9563fd96b3d723a7581a",
          "tavernObservableHash": "sha256:265cf99b68d9b59cc8666e14b08628f6da6c9b035c943dea9150872da2b99973"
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
          "contentHash": "sha256:fd02903cd67519abf56e14cf6c1d5a8630d370251a2772986966288e33e8afe5",
          "tavernObservableHash": "sha256:2d2bb2102ba852b8bf165a2e3a632bf82bbc9d4df4ec45094fcab6e533784804"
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
          "contentHash": "sha256:ca0bd2ae6c264ec8b83e76a0be08a77fafd8eeb15e279d08a7895c8f44929853",
          "tavernObservableHash": "sha256:a3a515adeb80d21be2d7e451913d5448b677032e77280bee0fddcf06d07dbfd0"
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
          "contentHash": "sha256:bf027342853917cd5a1be157860fc0b62b5d880d3523ca2c2d92b9907a91d965",
          "tavernObservableHash": "sha256:fb490524da04e246626439ca6302d50bf5a49dbe3bdb47bbc61712fa338356d0"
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
          "contentHash": "sha256:0b4eb63c53282fcd642b28948adf4a0cb4fc55e3ddfc5a6f36f56374bfe4d81b",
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
          "contentHash": "sha256:c9db3b92009664d791c328900d4ba85c466834fc4f2f782513e79ebe28da6a68",
          "tavernObservableHash": "sha256:085a8d5e6bc83799d727ecec86668168c37745ce088e03ee1eeecf6a3c3157bf"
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
          "contentHash": "sha256:9b19d98e8e5b61ba70c976d591c8c9c7408c9274ded7b5cbcd9e90f5a7f151ee",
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
          "contentHash": "sha256:229e1f593c8125eee311fa54ed8dfe7c2e82b7e27b6db2215e3462ef3313cd2e",
          "tavernObservableHash": "sha256:d9a1bd6bd55952bc25b6073567fdad36e160d235f2daed64d881e44cb93f5a41"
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
          "contentHash": "sha256:ee83b9bb3a0dadfb69d2be59b7bc819e358ffaaa1825482debbe1341efbb646c",
          "tavernObservableHash": "sha256:b4930b1e9ed061f33e064c5ddeca719cf846d1e7adc6522fa6be1836257bdf17"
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
          "contentHash": "sha256:98b738ed79b2349d89ef47dbacf74f7b6f43f8b79c72dfa3d062b64a5f15fea7",
          "tavernObservableHash": "sha256:01503998dbb6d93c9ff797cd07c452b7ba42a7ad6ef51858ade163b3bea3a8c7"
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
          "contentHash": "sha256:3bcc95f1d45c894455993ca3ef6fce8e0498c4cf766404b62f67b229c5d7d2bc",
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
          "contentHash": "sha256:e8b0914d837597f085a16d67b95120dda37e65b81d1f3d9483fafe7f1a129d89",
          "tavernObservableHash": "sha256:a59c9209497654378a82bc280e5e7ead324ce38cde9b6a1e567ebb37fdf9bbbd"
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
          "contentHash": "sha256:3f283194bd381db3e32f7b00f13162059acd6b7f7a07143cd1f0ace898d02570",
          "tavernObservableHash": "sha256:0a43252d316fc57934194bebcc09b379136c75a253a0917d21a2d4926d744ea2"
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
          "sourceName": "妖族人物：孔灵月",
          "contentHash": "sha256:0e7a021b8229f1cefb9016990528a6ec1880d8aa9a1a26ec280551b713af70e2",
          "tavernObservableHash": "sha256:d7738f63b86fb06e9a0121633817fb987b3df06715224f4bbcd57a8b962b7e93"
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
          "contentHash": "sha256:bfec3fde5fd9161dbaedb8e815f4894e62ba096e13435cd503c04a2275533162",
          "tavernObservableHash": "sha256:2a65f624cd505f0e02020d6d7203e7c4a93d96c6855f2df771e27af8a829d5b8"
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
          "contentHash": "sha256:91be00edce797a8db496be2c3cd405cbb47e278ee0afc5a2e3a1777084df4c9b",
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
          "contentHash": "sha256:dd22bedd06283bd50447dcba6de4b72c3310481750aabdb86ed858fb754fb899",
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
          "contentHash": "sha256:98785d28eb140d49a9e9f2264bc3cfbdc888c71c87647c5f1c08b01248c5795d",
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
          "contentHash": "sha256:ef46204cee117fa15508230c21d119790633b28e775363985f28debc1762b717",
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
          "contentHash": "sha256:fcc8b10dabc2266f687e6fb6cbfb97ccf0c2c07e375326cfade9478743a6ee84",
          "tavernObservableHash": "sha256:1c8187bd9bb094eff97201b736b55f087fa653ef48d38ca3782567eb10f63f73"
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
          "contentHash": "sha256:2da5074d36c46eddd993ff86327f1a2fba08d81540638b911e027c226774d1f7",
          "tavernObservableHash": "sha256:60286810b4fc6e6950850ee73760e3ac33dd06d450ab129066270f1f866c98ad"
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
          "contentHash": "sha256:889dcf80df5747d2c0e06eb2ace16369510d2bc3af7e6b5954127535400aa968",
          "tavernObservableHash": "sha256:42005ebc6fd8ec6fd8e5f926a4c87d51c8e27a91f17e3537444a380e72823bdb"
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
          "contentHash": "sha256:8f27c8b5a0264cf739e87b65e2aea1175ae9173e358e2f47b83d4afffbbe7794",
          "tavernObservableHash": "sha256:24723f6d94ecd8710c00184465240802fcedc8f95cc37857913ff2fc917a2f94"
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
          "sourceName": "妖族人物：苏千媚",
          "contentHash": "sha256:94c35c5153aeb847b9f008f60d0640aae4e1d94e896f9e04f9becf968419d117",
          "tavernObservableHash": "sha256:cd5258307560a3b216ff8682334036fe5b72a94885715ea167046cb911b5b504"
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
          "contentHash": "sha256:cacae6886f831c3d4cd7f4a4a9a53c1a5c8b469c73c7deef9ab91b9ad46337f1",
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
          "contentHash": "sha256:1c9676e6b3319a79029f1551e3b9fdfe644c455ea59e6ba83850dfd48ddcc183",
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
          "contentHash": "sha256:b8be11c3984d5f50d6e4f72ef2bd03300cf54187e6328a7dfb7c0ff57eafd8e4",
          "tavernObservableHash": "sha256:9030bf9fe8cef140bdb572327e2060a001fe84aff320800401aa01c78bde096c"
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
          "contentHash": "sha256:8cb2490aa8fe628aad3de42c39c8f5031f68681c828f1f08a529128433ca5ede",
          "tavernObservableHash": "sha256:f404bd04df7f0d07490c22c1fe95edb4c71efc2e7a5ae7293c3102874a6022b1"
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
          "contentHash": "sha256:e0f1a38c1103b102ca8c8964c6d09de351f5cb277faceecdd6aa3d06713af7aa",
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
          "contentHash": "sha256:b5d81679b08c2fbed03c73637febf9684a8411c5bcdea4330a555956b2927860",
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
          "contentHash": "sha256:43f08fffdd2ad9063578937a6c00852833452c645f390f5d2fe39b46c2694806",
          "tavernObservableHash": "sha256:2bdcb9dd91040421243252b9254889589acaa4ef00bc2f04a15b372b78f333b4"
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
          "sourceName": "地点：南离火洲",
          "contentHash": "sha256:c17674bb08276b8011f8fc84ef5b5352429c95da17763e0f45dfa0122931b3e4",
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
          "sourceName": "地点：北冥雪原",
          "contentHash": "sha256:276dcc6b7bbbb148831e6be00d280b96398ef506c933ebcca104653ad197fcba",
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
          "sourceName": "人物详情：苏灿灿",
          "contentHash": "sha256:818659ac2a6b4b3f46c34e9b172edc603b92d17b8ab7b7ce7a2483d6e5c59b0c",
          "tavernObservableHash": "sha256:cf6460b1a296419fa3117be4c3f1c77f0efd10f37677c0aa6ce5aa79a2590806"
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
          "sourceName": "人物详情：苏辰",
          "contentHash": "sha256:aabbfb5e6f0c3e063792e9ad8222bb3c9ba5c8be3fd403e068b235f382415717",
          "tavernObservableHash": "sha256:7ea9e4b0ca7d715a0515142a9832a0e2da968cd6e72b79586f40d92b07a3da4a"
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
          "sourceName": "人物详情：慕清弦",
          "contentHash": "sha256:517dd7dc4dda9c3172052d819893a3d3f7acf848d4fe6c7b112fb03223a7ceec",
          "tavernObservableHash": "sha256:49fd94507f292aacca607731e99d65ce3e7da25551621c0bb023c0aecc74b37e"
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
          "sourceName": "人物详情：温月清",
          "contentHash": "sha256:fabf8f2cce6d7e887c8c9d13c93d761d014eeac0012eabfcc9d519519acf37f0",
          "tavernObservableHash": "sha256:990516b4caeed0114c34301b3a2bd549fc343c1c7f03549e00f3a647e0b0b6db"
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
          "sourceName": "人物详情：温小暖",
          "contentHash": "sha256:65398bc467a99881665bb74756c9eb91c1ef4077245e29cd8858cd8cfaf9843f",
          "tavernObservableHash": "sha256:883e5668eff0c427f6b8c32b72e3a5f56c775141f9e69564445a1f9f5e03df73"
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
          "contentHash": "sha256:c2393dd2e4f387ad43c5aaff50592661fd1ac2dfaa30661150e402457cd56c77",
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
          "contentHash": "sha256:727e46a85072548fc0a5c6d07caf14f3cd73881a06a0198ea3a251531b92da61",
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
          "contentHash": "sha256:dc145fd2009619df6490a09e15ce0d5ad6e8b43a5286b544c5a798b6e0958443",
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
          "contentHash": "sha256:e05460f0e371fa25ff13fc5a6aab40dd39ce68ecbe500eafb6077ac0b58fe694",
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
          "contentHash": "sha256:218664383bc64d25e2f3e0843fe784122a1378021f1acaed2689389d47c5c737",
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
          "contentHash": "sha256:0107f1da515dfa9b7a4e6b6b1218bee8482b99172aeccbae83006c90bdd4b512",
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
          "contentHash": "sha256:8102c9ba330833f734c5d1e108595bb008aa1125b5ad1a6c1f87c839a170cff3",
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
          "contentHash": "sha256:ab04c900a134fb512c5371a208a5cfedf779d5d4f203df7e043369fe0a53aeb6",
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
          "contentHash": "sha256:43ddd49d1faf6cb3a8f6bcb09fbcf0ef7209dd019817dee1d809a14f516fbab7",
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
          "contentHash": "sha256:406d1db84d6d1e365ff8bfc598429afd48d2c689774df21d83f44358c80ff4ce",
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
          "contentHash": "sha256:f5fd1445a04b2c6bf9b53164c8573c9136f61be5e49fde01f1c4eaf8802ab27e",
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
          "contentHash": "sha256:74a63044dd943a09480b0e46dd5665f11664be3991da432b5351a781da7bfdbe",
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
          "contentHash": "sha256:19e48d7a9a6b3962e120613b8926a82feb8a2f10912785a1a093aac865486da2",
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
          "contentHash": "sha256:3074a0c286384aaf1bb36390f87f631c8a53fda6807e4c1468aa4d30b35a3881",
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
          "contentHash": "sha256:ddea9e5f09cf66054ed8ef03e7ecd513a3197df6ade53ef10e3f424bc213089f",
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
          "contentHash": "sha256:da50a786d2429482cd4665eacd9012fcb02b7cf821afbb143a7caa22cbfb915a",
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
          "contentHash": "sha256:5adf1ee283daf363ef4661d0adf1f376eb481f1a857330ec8040ccff4a40037c",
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
          "contentHash": "sha256:94b8b1290eafc895059a4e1aa475180c2c7ecfd84244342873bc63fc73948e9c",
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
          "sourceName": "人物详情：韩立",
          "contentHash": "sha256:451ac225e7ad9b3ae257ac508a2c7659fc4d298745a4c3176f64ea9cdf78a14e",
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
          "sourceName": "人物详情：南宫婉",
          "contentHash": "sha256:2985b9b9d125d86a09202d537934f3cb2c0130b578667501a5d8910ea181ded5",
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
          "sourceName": "人物详情：银月",
          "contentHash": "sha256:56c4777cdb0d046a842e3f9b16bf691c3cdb5a868b6cdea834ba5300d7e1a818",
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
          "sourceName": "物品详情：小绿瓶",
          "contentHash": "sha256:5c7715a0a912dce2330a0800a03abb8a396664cd5d5cd7c7c362cc2690b81b69",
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
          "sourceName": "物品详情：青竹蜂云剑",
          "contentHash": "sha256:08a518ca46fffeddef635b81abf24fe6d9b9480f9f44a48da9c96d05075d4b0c",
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
          "sourceName": "灵兽详情:噬金虫群",
          "contentHash": "sha256:f8a5af04ef35227bc1897ab76573122a551b37b79145a0f05a653a99753c3b75",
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
          "sourceName": "物品详情：风雷翅",
          "contentHash": "sha256:0832db79a00183e4f0b25e5617920fe0220abfc9dd0038141e7e39a746daf248",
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
          "sourceName": "灵宠详情:啼魂兽",
          "contentHash": "sha256:25427eb350b68fa5535f565f60046a8ef704d7bbc5a556ee58f7aa527b0a5025",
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
          "sourceName": "物品详情：虚天鼎",
          "contentHash": "sha256:40fcc1edfa736ea2b7fb51501f6d4d4533428456b0aeda5d1cc9b8b58087a2fa",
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
          "sourceName": "物品详情：辟邪神雷",
          "contentHash": "sha256:85975bfe28c4005546b5c0e39ba26047c9e1aeca9e0acb839d4aa0add1979aa7",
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
          "sourceName": "人物详情：石昊",
          "contentHash": "sha256:a917126a47ea443016662b2af85c1ffdcace5357691ffc848f861633f78d8e9c",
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
          "sourceName": "人物详情：白小纯",
          "contentHash": "sha256:2230e498039de8d8367fb1e00c84e43fbce7077d27874386ca783f614b021b58",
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
          "sourceName": "人物详情：候小妹",
          "contentHash": "sha256:9e4cf82af8b66af86d79c1515349ef66057858818d1c821eccbaa77a1f179d9a",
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
          "sourceName": "人物详情：古月方源",
          "contentHash": "sha256:41c96f2311faeef09323506308800fe7bf12ec328214c4ead1547f14b266c05e",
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
          "sourceName": "人物详情：宋文",
          "contentHash": "sha256:f98ec776d21e036e77de449bb486677a83116921049f7b18a4e2483ef6b4c3fb",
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
          "sourceName": "人物详情：商心慈",
          "contentHash": "sha256:a367e259356c020bd6728df630b95b5704ed6d25ca8801d5fb7bcef04e4b72ed",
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
          "contentHash": "sha256:fb83ebcc1993543d480869b92e9a5afc5d3ff779afde17487b0ea3a4817b2acc",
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
          "sourceName": "详情：血海地印",
          "contentHash": "sha256:64990f4ffa720c0a194a10df5b988203444272c52b787f261298e79ae7e07791",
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
          "sourceName": "详情：尸王转生决",
          "contentHash": "sha256:ba6039d9aafc8a3876fde7eb4b9745e639c16cc5cda63cf33849cc4d1df4b348",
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
          "sourceName": "详情：九大天雷秘术",
          "contentHash": "sha256:4a974f45e5d3176d43acfad19b4089348d6ac8787b1cf9df3cdfa38cadcf4a23",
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
          "sourceName": "详情：万毒混元身",
          "contentHash": "sha256:673bcb33704b67948c3ced898bff9d7d315fd8c7cb5c0bc81fe1edb8d518fc95",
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
          "sourceName": "详情：疑神刺",
          "contentHash": "sha256:1e0fdf2fe6baa0b83d700efd6a2567279b625fa36c600f2280ba07cffe72055a",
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
          "sourceName": "详情：血遁术",
          "contentHash": "sha256:a1bd490388355cd3088b86da86bad157519ddaf55682ef3e3df5c75b85cfcd5c",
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
          "sourceName": "详情：替死傀儡术",
          "contentHash": "sha256:2a2680ca03043ec15afad87f0b8798cb501dcdd2f1ca2cc8ea2c11ee1c0ab403",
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
          "sourceName": "详情：噬元噬魂诀",
          "contentHash": "sha256:03231bfe23c26a15a1518795d50ebff98fd1b06fa43171ed08c305b1505e8903",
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
          "sourceName": "详情：血祭术",
          "contentHash": "sha256:5dfcdecbaa11a32a963ca519572f0f91d4bd97cfb72e64170a8bd47e2526099f",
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
          "sourceName": "详情：幽冥爪",
          "contentHash": "sha256:948f6f376e716fa2bba89eb74db43db9bc651e56db28902f10ecab5c3e2a1b87",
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
          "sourceName": "人物详情：嫣雨烟",
          "contentHash": "sha256:e1176de69e1ee82538614b19f82bfe92455cac8867a52b248d5719e470cf94e5",
          "tavernObservableHash": "sha256:3b15712653b446bcc25e46ed1af86dff2c34520142ced6af078fa63487eaf145"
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
          "sourceName": "人物详情：唐弎",
          "contentHash": "sha256:adb4f5ae206c4d66f9fad69d46fa21be3af1f3f8eacde06322bfd33b1cc4c009",
          "tavernObservableHash": "sha256:136f9813c9566d310cc22392fe4bfa833974345ac11c3a13e809e7b8da7b9ae5"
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
          "sourceName": "人物详情：银黎",
          "contentHash": "sha256:6711ca3b83b16939464693e01025ed302b2bb5e1085617b2cdd85ff91d732502",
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
          "sourceName": "人物详情：红蝶",
          "contentHash": "sha256:3b207029a1cae2fdcaa683711dea591ed6e156bfb3245b3359ba6eb87fca9247",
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
          "sourceName": "人物详情：王林",
          "contentHash": "sha256:bfdff68189e037a06aea8d74f2ccf6b205e6bf53c1a0098eed2a134853afc020",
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
          "sourceName": "人物详情：楚星绾",
          "contentHash": "sha256:294b61c9dfef8e790d035dd44f6c64811e8fa2cd111950b65a783921a880adb0",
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
          "contentHash": "sha256:c4dd066102b53ba46117304b2e525e83a4083d8c30b43fe980d0e0732721d005",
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
          "contentHash": "sha256:d2c95176e2ff405e6dbdb12a5cd3a9dfdc3075890586cb1e78b286106559a74d",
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
          "sourceName": "人物详情：上官玥",
          "contentHash": "sha256:c8e8654405a892526ee97d60218c475a765aee1869b1a1f4c19972fbb0a4325d",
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
          "contentHash": "sha256:792009726e11e2a361defd3c26ddb85facf54f771ffe1e4629b7b17987316f60",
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
          "contentHash": "sha256:43850eeb3ee2811d6ceffd7001155947d4cfff80c2676078c144e97ce35626fb",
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
          "sourceName": "地点：幽林血沼",
          "contentHash": "sha256:0582f92503312e2812d25adb1f4321cceedf210d04b2ffb5c738e5dae2e31e3f",
          "tavernObservableHash": "sha256:d16dff36fdcd348abec8d58f8d79d2ad9627bd85f9aa55ca342aa14792d83916"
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
          "sourceName": "地点：庚金剑冢",
          "contentHash": "sha256:30c63ede10b39bf277f40ae46870e90a04aa7b3103714cb4804f81832770da1b",
          "tavernObservableHash": "sha256:2df8fd89c8aaadae39fe1c5bf4738a8905cbeb0716cf2203ccd55193974c9e2c"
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
          "sourceName": "地点：琉璃净月宫",
          "contentHash": "sha256:6964ed7ba17ce576d6c566756ffd1263f599dcf55f6a9cd0a1defb563e27c2e7",
          "tavernObservableHash": "sha256:7b8d184e20ed6fb062f02ac2eed17b764419f577646e56b2b92534ba47c51f5d"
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
          "sourceName": "地点：五行碎层",
          "contentHash": "sha256:bebe5200bb4a223cb3b373349f79e70fd42b84b158fe78e176a3028d456daa0b",
          "tavernObservableHash": "sha256:06053e0e9d071b151ee72515ff71448affcfd380a3cdbdfb538d0f59ad6fba3f"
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
          "sourceName": "地点：无垠沙海镜像",
          "contentHash": "sha256:f750a6bbb4c229ae802ada24895b37d3e00dacbadd7aa7d08045b2c75f862c51",
          "tavernObservableHash": "sha256:c9aa2485126910740ae0bc79adea91b4b4fb8fbbb402e6b7cca3faa210abbec8"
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
          "sourceName": "地点：陨圣乱墟",
          "contentHash": "sha256:79ed1055dd448dc7c85fd0a4c0a3e6211a749a483efdaff5186a09ead74bcf3e",
          "tavernObservableHash": "sha256:173870e40cfe21ceafbe1ad4d2814971a0a9875f9e76d282145844a509bb5bb5"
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
          "sourceName": "地点：黄泉冥河引",
          "contentHash": "sha256:d7e7bbb2fced98b3926d79ad6aa3496f47242606c114f32302dc4498f572651b",
          "tavernObservableHash": "sha256:abc756a2bdc3ff72f94713bdcb74b25e2e0c361ae7990e8ba93fce81596f2f81"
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
          "sourceName": "地点：天渊起源地",
          "contentHash": "sha256:103effb2773d18f754b7aaa7aa5d740e20e12011b1dc93602cc6f7a59842842c",
          "tavernObservableHash": "sha256:8bb82ae289db64be6b3d335ad01f7406d989eee8214a2f52f7ff782c0d16183c"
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
          "contentHash": "sha256:7d6ede339f5a77a3d62aec37700c97b1c96e805a03ad96e5fc4504f3ab1736fe",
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
          "contentHash": "sha256:51c000f5f9f8a82ee4c8cdb818336be61d3351c78275c36ad20e6c3505c0fd01",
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
          "sourceName": "人物详情：秦浅月",
          "contentHash": "sha256:58937b2a8bceb119fb96438c28941902a7f85abcda4cc3551f5c6b95310abacc",
          "tavernObservableHash": "sha256:c9f5c2a3e586baeb2fc0982d17bac0d779d58ae1a8e21aa174d0ea0db09f1365"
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
          "contentHash": "sha256:7dd3ca5fff2e55667c8fa0a3852a4e6d8e8da3f70a2f34c3059079d8a60ac5d7",
          "tavernObservableHash": "sha256:4732406a974b249a3957e66c23037bb27c8cca34f9d5292ebc1b78617d65e309"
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
          "sourceName": "势力详情：万法宗",
          "contentHash": "sha256:42174bc793544482accc5160c4feba6d21e46870625e5d46d696c827ead745aa",
          "tavernObservableHash": "sha256:bc98005394908a88a6944bb1fdc09152a411afe9e67552ce4bb3621bc4475e84"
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
          "sourceName": "人物详情：许千寻",
          "contentHash": "sha256:c6fa8b338384e207279bb8e52a44fdd26ffcaebc44d8110da197ff61053a07cc",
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
          "sourceName": "人物详情：玄清",
          "contentHash": "sha256:9c0780067f2fc23eb15ee641df376cb6aa7066fdf77c3c78bc597f57cfd463e2",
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
          "sourceName": "人物详情：柳依依",
          "contentHash": "sha256:d5d2e577657726c1f88438191d38947385a5345e3bf10c778524873a8d06f584",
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
          "sourceName": "人物详情：顾长枫",
          "contentHash": "sha256:1147d8128d719e8bc704b01c6b78a2d6512fdc1ec145bc7f5cdd276611e87707",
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
          "sourceName": "人物详情：萧玉寒",
          "contentHash": "sha256:c3918ec5b31f2dfe6f6720bd746a5929ce54f667e48a0458396771db89d4c2a7",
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
          "sourceName": "人物详情：苏清禾",
          "contentHash": "sha256:dc66d3c92b3bd76cba32807f7934a5a1165e5eb99450ea50ea480997bf898bcf",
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
          "sourceName": "人物详情：云糯糯",
          "contentHash": "sha256:d5e9d37e8faf9462e30cf3a657ff8cb0c0bd6d454418033a70346ed96566d280",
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
          "sourceName": "人物详情：苏绾影",
          "contentHash": "sha256:64c1417cdaa6cf2ee80fc2e07de280cc3fec96dbcd1ac46fa5e820deb379ee81",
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
          "sourceName": "人物详情：凌阮阮",
          "contentHash": "sha256:5a357fc32be1b0ff5e1267ec6e3d2698b8c1c0c916cf76fc1d285f06762bc67c",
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
          "sourceName": "人物详情：叶倾心",
          "contentHash": "sha256:960d9630f5393275cf5fb9b130f04e2a3eab359244f6d9a03c483b897cb961d7",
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
          "sourceName": "人物详情：汐怡",
          "contentHash": "sha256:e5a0dec02319b2344ced1bafd44d3cd94fc6664e6bfed1f284842a1317efe1e2",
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
          "sourceName": "人物详情：桃夭夭",
          "contentHash": "sha256:493a07a146c860b6e31905f3ff388092f39f8c223dcf5cba87050bb2202a2b18",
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
          "sourceName": "人物详情：顾幽梵",
          "contentHash": "sha256:ce02df48b02f14764e1b22aa9e298fffaac7dac51dd85b05a15d72003059d9a2",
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
          "sourceName": "人物详情：苏珞刹",
          "contentHash": "sha256:81b55b6bed8d0ed2cccd53931dc7dd56bd34a1abfaf790edad1ac6e56bf14d5e",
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
          "sourceName": "人物详情：霖仙怡",
          "contentHash": "sha256:288a362e4c9e2e11e2f597575a7ff23168c1eeb24a5f66c226f5e7ec3a6b6b47",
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
          "sourceName": "人物详情：冥霜儿",
          "contentHash": "sha256:a028ed1f11a9b553a5177f487342bfa3ba708612cf56357e9c1fe63979c46bfa",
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
          "sourceName": "人物详情：楚玉璃",
          "contentHash": "sha256:56763bea8c99fd4898cc0d6ae13739f6e6f45281220d850ebdbb531fb459132e",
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
          "sourceName": "人物详情：白玖璃",
          "contentHash": "sha256:4df3eea95963db7d7c95beaff26b3d86617c00b9ea16087db618d82cd71b5ddb",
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
          "sourceName": "人物详情：青木璇",
          "contentHash": "sha256:0d1a75947e5645fc960f5b6c500e9c83edb6a30ee2e9a0580b7e98bff2b08186",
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
          "sourceName": "人物详情：璃杏",
          "contentHash": "sha256:eefa1a98c0b00774caeec5c369a89da0095160e148a1bfe98e9b7399f3b01aec",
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
          "sourceName": "人物详情：杜月菲",
          "contentHash": "sha256:f51ef58aa3853f1cfbf06f181f2900e133765c23edb1c5eb654c0565eec0760b",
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
          "sourceName": "人物详情：慕容无尘",
          "contentHash": "sha256:86252dc9abecad0d002d75e8b39d0c9d8db93f29c13e5bb0179e344d2a5da64e",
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
          "sourceName": "人物详情：慕容初袖",
          "contentHash": "sha256:77862e9e415b999318f47457f31982eb1d37fca6308729aeca1ed37630a8a7cd",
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
          "sourceName": "人物详情：慕容落羽",
          "contentHash": "sha256:fccdcdcf2a645b3e7966f9a61cbd1bd420b9f69558818a8f744f82895b579ad3",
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
          "sourceName": "人物详情：萌梦",
          "contentHash": "sha256:75768306a71b30e5dd62c70a5bbb5a7c3a9e15d4bafa42340aa8102463766466",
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
          "sourceName": "人物详情：钰仙儿",
          "contentHash": "sha256:213c69c7b0380130b97eae8feb2019d5104a74e146011c58fd1dd66ab2e64d8d",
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
          "sourceName": "人物详情：青渝",
          "contentHash": "sha256:8a32518bacf7c0e6df1d2b56ec160d2aa36b232b1fc0c37d26beb4dd45e6bae9",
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
          "sourceName": "人物详情：齐天麟",
          "contentHash": "sha256:08260b22c9d45a0867c4c2a1798799e8c38ece212bca1f8eb8a5fa6a08c25574",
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
          "sourceName": "人物详情：风梧音",
          "contentHash": "sha256:9c7bd181c1acc4913ab84676a6e3cdc7105043ab7cddc04af7c86aded123163a",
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
          "sourceName": "人物详情：秦汐雅",
          "contentHash": "sha256:75905c9bf46a597ed992c7e58ed04d257f32e667eb6432c1a966ee83b6f5eb34",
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
          "sourceName": "人物详情：凌天辰",
          "contentHash": "sha256:d844172fb7d34c4bfefdea0a9b1ea183c3abd3f97840307aeb2a23f6505c08c5",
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
          "sourceName": "人物详情：凌紫嫣",
          "contentHash": "sha256:59464d134a58e481bd7fcc5f7cfaf7b65f384baf92bbdd45b2f52bf768c41d99",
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
          "sourceName": "人物详情：叶婷",
          "contentHash": "sha256:774a5efc55b6fe29f1a2492eb1585e04cab803c7eb30e8efed158564772cf8eb",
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
          "contentHash": "sha256:e1ea063c7546d66cb0c0aed8261a8e1e7358aab2a20b3ec5d73fa1cdfc910f0e",
          "tavernObservableHash": "sha256:83207d82fdfb60e4895e1ad92cbb83747227da46d4eba1892547bb262e9f9812"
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
          "sourceName": "人物详情：舞弦琴",
          "contentHash": "sha256:49ffdaa071d5289d4793e701e6ef5ebbf21283d1de34b0734b7ae59efa949da7",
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
          "contentHash": "sha256:b93b51f8e6aa597b6441f1d17b3cea197a99dadc8dda3d44a7ac3581f76a86bc",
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
          "contentHash": "sha256:9297e60a89adadb26af22acf5bbe99cab55ec7adeeb7d674c4fde86bf696c6df",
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
          "contentHash": "sha256:a756c32b4d24fd8df68bac1a24695f30a81785dbf182abeb4063e4b35df68ef6",
          "tavernObservableHash": "sha256:2041fe4705fd2e4729c08e77b9621b4e5d3ac5b3e0b1fe3440ddc50885bfdaee"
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
          "contentHash": "sha256:d1e0e93f304e4893d0f4eb988aae9fa248be4250d545ca804ede2a95e06395de",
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
          "contentHash": "sha256:d66e4eced9e193a91893f5dbac7ed8e6bb4d2b6f8e04fbbb702918c9cb6bc500",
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
          "contentHash": "sha256:096ad25a1340350612bb1927c4bc59954aec694cd9ce77c188bb70c21637c97c",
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
          "contentHash": "sha256:60d85cbf0c5bccbfe0225b78ec41054a7cf344572abe6432b9252ccb4238d673",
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
          "sourceName": "人物详情：星宿",
          "contentHash": "sha256:69f625c229ff1caca0448248cc2df30b862b6b5e0d1e7b8c43b7adb7ce521887",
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
          "sourceName": "人物详情：红莲",
          "contentHash": "sha256:7010b58ac7b2b618e5895a4b9950432abc737214da939d70cb60891631b7a4b7",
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
          "contentHash": "sha256:2b3b2ce11067a576b7c9e215af14581bdfd00485ee578baa44065f1782849077",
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
          "sourceName": "人物详情：南可熙",
          "contentHash": "sha256:4fe9da8aab518d22bf8a1398560277b44a63139903c4187265a6a24c185d091b",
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
          "sourceName": "人物详情：凤灵儿",
          "contentHash": "sha256:ae489606f3249df3ebfeaa013b1d16f2b09cc964cb21a3f8b231b2a9a806c754",
          "tavernObservableHash": "sha256:7480cbcdce7f1af53ea68e7e1c883f390e8799aeb49894040d5910c0b03dbe6d"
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
          "sourceName": "人物详情：公孙清",
          "contentHash": "sha256:c59e4cbf0b3c2fcc36c2f99d7b702a1c5b1d65c896f9a614bbff1f0fd20848ca",
          "tavernObservableHash": "sha256:b65f2a9d341edb931951426ded77d339d2d1c9149f55d96a98efd23616c37a62"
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
          "sourceName": "势力详情：星道宗",
          "contentHash": "sha256:5099d33e1dd754c4868c45e4c4cdbc8f1bd81bfeebb0a77fe80174271f080953",
          "tavernObservableHash": "sha256:27b1cb7aed3da4911357e8d7374f2726be5f288da6090728caaec550c7b1c2f2"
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
          "contentHash": "sha256:1a99aed8938c6919f04b2c143a6f58f7e68dcfe7a5f12ef35f8a6d87076b910b",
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
          "contentHash": "sha256:f5d05f366f86c3baacfa6ae04357f8e1ad49f892ca7e277e4db37804fa5ef3d7",
          "tavernObservableHash": "sha256:501964935d0a914af59f17c7815baa0416ef7147e76f892ae775cf380717c573"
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
          "contentHash": "sha256:b50840804e767940381d01d5002562a01028f2a51c6016b50b1b1ed522aa9b2d",
          "tavernObservableHash": "sha256:ecc2b5210a0d12b1357356ef6ada3fe44c77c7ee8822ea9ee2ce03c2630f9036"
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
          "contentHash": "sha256:75e48ae09e3ffdc26bb2562cc32ebaa4aedbc5d23a350c6392f5f98c924c3def",
          "tavernObservableHash": "sha256:0dcdba70a89cc9e7a670d9ac56c919ed0f710993576bd93b8f4b906562ee21ab"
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
          "sourceName": "地点：西漠佛国",
          "contentHash": "sha256:8b555912fc4532d85a7c562f126d15e2582f48519e6366b93ead44f030b77555",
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
          "contentHash": "sha256:021984e586262bc535e35c63e6636d3a298c8085c89f850356a2a6c8b349c5e9",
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
          "sourceName": "势力详情：湮丹宗",
          "contentHash": "sha256:ef3a54d6dc32ec2302cdb641f4f20efc1984919cce489b792fa1bfdbcb41f8cd",
          "tavernObservableHash": "sha256:969a050de94498c9a0ef4700e059ef3f1d8f13da58a723613b035a50e9493313"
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
          "sourceName": "势力详情：灵墟宗",
          "contentHash": "sha256:41da07c110c33078728061f34f51395032dc7959a5b1f65d81b89f2ac1c0cef1",
          "tavernObservableHash": "sha256:2adcb7ef95b787e9faa163fe363f71c9dfa784d7bc647e3240e6cd35a5a9c289"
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
          "sourceName": "势力详情：青玉宗",
          "contentHash": "sha256:a0d4318482411efbd3537e7bf7c4539eb87c9d23a10ad19b6c8f46bbd9ae928f",
          "tavernObservableHash": "sha256:087e8fc44e9e7a88d30119960b3e23a7a155b9c4348d8d86b5f8d9a41f698fcd"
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
          "sourceName": "势力详情：符韵门",
          "contentHash": "sha256:1121d1b64b69df47322fc05d9eaa734aa8ae35f509e1bb927c892ce572c5f744",
          "tavernObservableHash": "sha256:c12f82968a8d769a0c9138e145ef965097a391bd1ac8325a62bf77f351a5e21c"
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
          "sourceName": "势力详情：阵天宗",
          "contentHash": "sha256:52b86814484b5fc4a5e0a78ddcdc5f48131fb4e1170bc982d0e727d26562275d",
          "tavernObservableHash": "sha256:bcd987c29b0dc3bbace0e34fe1c77105eac2ece44f751990f64e65341aab65fa"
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
          "contentHash": "sha256:f44ad06b8a65f22130e08f4bc5c2aac1e6c2fb6b70215faaa7249aaccea938d9",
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
          "contentHash": "sha256:eeddfcb43c9eaad632b59c627271bf59704cf7159179dbdc6c7489cea2e025b8",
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
          "contentHash": "sha256:efee1f63a0db1f055448e67d1a7a59b2e5b19b8c6463f6eb15ceae92f25a4f73",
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
          "contentHash": "sha256:8c9c23fda41f9f5ffcaec25ca097fe17de11fffc17c7bd495381d411824ec57c",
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
          "contentHash": "sha256:d751f1a13e973b5b36aba72e9a50f4f8a543f503ddbc4ad93af5ee7e237f14d3",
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
          "contentHash": "sha256:9ef91abee865140ff584f48ef6b4270cf297706d924ccd64f4398cde760eae87",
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
          "contentHash": "sha256:2417181169a18a4156abccb5110b321f1cc0304720c7596ee04f000f8bd734a6",
          "tavernObservableHash": "sha256:65769bd4b58d6a50f6517e9e98b3c69b5e8c956302c7708ae36e62c54c4ef659"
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
          "contentHash": "sha256:af8904a48315648a9382b2aba5d68a96ace2860ac6197f12d8340daa519fada8",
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
          "sourceName": "人物详情：长孙镜华",
          "contentHash": "sha256:d4c9959b2b79993f1a6ba6e9af932039e785d6fe2ba2d639cd67cab15253831d",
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
          "contentHash": "sha256:70db504caf6988755349c66d512395d6dfbeb77a5a42c4798442513159d49a2c",
          "tavernObservableHash": "sha256:05fd8eda735ddf7f5b94542f8528eac6af881d475ea15a2652d3d966959516b0"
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
          "contentHash": "sha256:16155f2240bd4d50d01d84521dae0276d83fce798510ea0256583481da8f8b7c",
          "tavernObservableHash": "sha256:897ad0a5aad9e528a5a72ad10e7a64d9e9d3d8fdd589526d693a0f81a20f7f2a"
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
          "contentHash": "sha256:0cdf047f62d4f4e2bb5de3addd42c5687a7a1144fd1194e4e88e99fee4680ab6",
          "tavernObservableHash": "sha256:0c121cfc4f9ec7c47fb9dcd10dd651c8013af31f22f28efe682d3860bc6058ae"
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
          "contentHash": "sha256:27fa91a07bdeb05bf99b33ab9da4b26ea1964fd114fa09e36f15e91ecc30023b",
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
          "contentHash": "sha256:b4a9045fca5c9b24d6fab345b1078a4750259fc70ce8f5a8d0c17361945968b1",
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
          "contentHash": "sha256:21c8f5dbf435bebcef9433bf19b1aed260e73f9d9e2209193d53a9305728663e",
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
          "contentHash": "sha256:200c6f492118f26bae95a44c177c0461ef0569b999a02d89a71dab9114b2cff4",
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
          "contentHash": "sha256:76d72e2331c84053dd97ff7229a6abe434473c9748c2f6863557d7cd40dc6d3a",
          "tavernObservableHash": "sha256:3ee73bed459e7cb1b09b6b08d7ecf3cff6a28a9c620a9719f6a55f0821f8a9fd"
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
          "contentHash": "sha256:4f21747e8eb52aa8486aef6f6ac96183aa5ae7edb1591874da2537b48a038eef",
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
          "contentHash": "sha256:e1ad72b45231e5a57fff3141d9c3536ac35a70e2040b9b5e9b328bb7043ff9ad",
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
          "contentHash": "sha256:b3a81afeaeaa448f5e6f0b5cd158410ac6fa58e1e3672966685a081e59fcfefb",
          "tavernObservableHash": "sha256:d3c5b388b126515988050b86af7ca60f7f291546c98a1afdbc2a873b598aebc9"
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
          "contentHash": "sha256:523b38b42a50d5cad61083774b0899622850c55ca14f1cd965a9f7f536c08eff",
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
          "contentHash": "sha256:9bb4113498bfce07fcde6e598dd80e1aac3f3d6415200b8fd8c716c010a48d7d",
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
          "contentHash": "sha256:9ce2edd450fcc4b65cdb202e4c1692e63c78b657ff1d721468ec19bf73b8103e",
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
          "sourceName": "势力详情：万宝楼",
          "contentHash": "sha256:cc4682a26fc206305019a65e6b31c5f6190c4c8255adb9c590b3b1f24163cbd6",
          "tavernObservableHash": "sha256:425690fa00357f38f36b2031c190fc30cbb4232cefc1e35cf3a0eca257e473e3"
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
          "sourceName": "势力详情：黑金阁",
          "contentHash": "sha256:e765c2dde10b7ebaef6773cc66e3baad035930ce4e27b59e03794cb1154e8251",
          "tavernObservableHash": "sha256:6ab25f6d2f481314cf2e23ef093a466e5fa0ede49225f78f35cf0c4c78e81519"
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
          "contentHash": "sha256:364a4df8d01677e8c24a994fac1ee59e03f619d6d436bd263c2095aece4945a8",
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
          "sourceName": "人物详情：金玉满",
          "contentHash": "sha256:a42264437a4ff7bc6f98ddd3d5a3b5003e8fef79d8180e38b6c78a151a419993",
          "tavernObservableHash": "sha256:7835aea9790cccdd92a99d7343a532c96f320699454e5db7f9688c15ac440995"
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
          "sourceName": "人物详情：小翠",
          "contentHash": "sha256:9afd220a1fc06f3a86ccd1f0b362a750b1f66b39e5c4a6a23e61d8c5c9382b0b",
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
          "sourceName": "人物详情：万金柝",
          "contentHash": "sha256:3850fa1d9f149a5b7626a973d14e3ba3d11a266e679a0d8e49b8134804fa6ff7",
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
          "sourceName": "人物详情：万璇玑",
          "contentHash": "sha256:8d290b6c01160a45ab30e6ac86684fcc962d1db1ca08458858bf38ce97eeed14",
          "tavernObservableHash": "sha256:b421d3ef433fdc1e933a516bdda8bcd06cb9331488eed9ca21b68503ebd92aaf"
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
          "sourceName": "人物详情：叶焚渊",
          "contentHash": "sha256:ffcdef210b337528bca55fdbd06752f3ccf1da669030e6f15437fb359b54d381",
          "tavernObservableHash": "sha256:a86664d089154c3b62c84c691623556e820d025c2e253d7ef587bd7e17ba7a87"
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
          "sourceName": "人物详情：显宝",
          "contentHash": "sha256:b47837c8b6090f0d5a7f37c6011b767ff925f4c3a409792c94e146f9b45da00c",
          "tavernObservableHash": "sha256:28b9386127d7afbab09631a142496bad0013af48403ac0da46a007254828d85d"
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
          "sourceName": "人物详情：海伊",
          "contentHash": "sha256:5c7255e347354d94b49979d2f62b5a4902fde9858452cb68c3bf7f2ac479fe80",
          "tavernObservableHash": "sha256:93d3789dda28ad4d850ec93c006d08bdcd454791ca51b3753c4e524144f3c9f8"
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
          "sourceName": "人物详情：柳舞蝶",
          "contentHash": "sha256:5b1022c5650d49202a1075560cd28290d589ad9c8d6f6a59c9716a06d8a863a4",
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
          "contentHash": "sha256:bb473eeb467d2d6d83166ba82088dfa2c75e7cfee72621676dfc19276e57d898",
          "tavernObservableHash": "sha256:3f6f6b0dcd5345e4174ecb13933aca3634dccf0e7bbf422357d997406970a389"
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
          "contentHash": "sha256:5e440eb377cd61e0978bfeed16a86058f7d848021360d48f35215f354b3cda40",
          "tavernObservableHash": "sha256:efbd6360110df234aeeb641d00069c70f1771240cf0d146c47c1d906603f9d95"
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
          "contentHash": "sha256:b65977d5693252af5d62a8cd855000defe7a81e9245cdb66776d4dbf02c47138",
          "tavernObservableHash": "sha256:df2eaa247eec90ee1192d4d4e58dd7e45ed45337744afec429782e74b33f3c87"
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
          "contentHash": "sha256:685a2ba84e95713e10820f8ef9245a69e07b0844445fab459b7a6d7eebf90449",
          "tavernObservableHash": "sha256:6a3371e17948eb38094c173fd4db9bb0d9b9fb5be144f78550a772b9b4816ec3"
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
          "contentHash": "sha256:05ebfbc7f52eca7e1cff10498be2c9720ead97ef8fce9ab0fe5c653b15bd89eb",
          "tavernObservableHash": "sha256:909968ef78818d06214e29c0770daabe4f0137ed12b434a6f8023173850b81ba"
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
          "contentHash": "sha256:6dd7d1c0a9676bb3f24750c6eb60515d187fe9c57e0f48433cc0ea4ab297c6ae",
          "tavernObservableHash": "sha256:eb7a04a6560441c8fc051484ee9a61310e0ac636b3334a37aebdcbd0916d33c4"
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
          "contentHash": "sha256:c9405c17baa87f92f18e0cb1a2d2b2ce301c93b9592e11d1377db8bc59c257b7",
          "tavernObservableHash": "sha256:13f4a80ffe12389e206b7707b1c005d79ef58e2f56621f5105e0fc9c9e915dff"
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
          "contentHash": "sha256:f111f143a1373fbd307f0f6bdec69a7981a104dedffecf00f91de217c0ec9666",
          "tavernObservableHash": "sha256:75a1e3808e0bde123c2ca459e258b2b9fd2f6546f0a0e0e5cca80a9b59ac34a0"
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
          "contentHash": "sha256:6654d319bdeff6a95dc926cac96912836fcd18f01334601cac4edb3828a9f774",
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
          "contentHash": "sha256:7fe208d7f576cf79cece25faaa0f469e49257cc72280dfce99df03b2cd3363c2",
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
          "contentHash": "sha256:8cdd1be1a4415bbbab9a416f9d7262d0c692ab1e85cde5713ec5173081576f26",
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
          "contentHash": "sha256:cf80c4074ac99ab8baf78c922f2b3d772dc94f3e0226848810f8413dc58405a5",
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
          "contentHash": "sha256:a58e68d20a15ffc754de181b28bf04d19f4d4c9da80f3edbfa2e8e71df1af247",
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
          "contentHash": "sha256:614b945b28b6ace2613c89b37692028f9a8e4870c674c6b557f2b2d49c8c8558",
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
          "contentHash": "sha256:e5a02ca359d9903007e1595707b99ebc3a61d232d90d3d1d8e8150f8a291e34b",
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
          "contentHash": "sha256:c8ac32e29bd144f18f03d813e10b107eb997ba4d9dd13402d6f3693358cef1d1",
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
          "contentHash": "sha256:c5048d0926eb134ac4a387f1652564b4918c8530fa0a5ce4c3f774536458de3a",
          "tavernObservableHash": "sha256:c1b43daf3989518f84fcf7d9bdbe63bd3aaaaa30ddc095d32d2cc25a030c2e59"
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
          "contentHash": "sha256:10f444bb6a967ccaaec0765263fab13ebfbe26e6231b0ba481f7f9f7dd7cffb9",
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
          "contentHash": "sha256:62e3bbac4a2e075d53bc4d0197b17b4283b7494d9a8997badebbda482dc86226",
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
          "contentHash": "sha256:e10492ec54bcc16a64db36333b41eb1bfa423d7048342920c8fe52d29a129074",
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
          "contentHash": "sha256:8be011074d1695fa9d91ce2809a63ea6aff4c65b64468f28bcde2b633748652c",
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
          "contentHash": "sha256:763767b27c831eb7427c5383d847c264f9e1d89ce070aac7ec14e86655c9e1d7",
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
          "contentHash": "sha256:8f935f939b432ae206323495fc5bbbfc52670a5e29b3803b2963551ccb1ce42c",
          "tavernObservableHash": "sha256:0fc69ced0ce9d06353f9fdb004d6b60e897315dffd0241f81d6ae6b9e0aea7af"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_万祀尸皇经",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 307,
          "sourceName": "详细：万祀尸皇经",
          "contentHash": "sha256:3ebfda0d3b19622c6e32bdfd018a2b35dc6fe4715436b4ff13de1d851360d00b",
          "tavernObservableHash": "sha256:85defe7616cacee74df0cf66962baf02b063cd7ec796451fb7f787d3762e1449"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_幽悦神通",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 308,
          "sourceName": "详细：幽悦神通",
          "contentHash": "sha256:72380b087be50a01807de1015abe60af4968d07e26330a3d2211a4a2b98f7779",
          "tavernObservableHash": "sha256:dfbaf8b0d2b3c83df63e1fddf026739555d8e0ed5bfa6352c983c61c157300de"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_本命天尸_烬璃",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 309,
          "sourceName": "详细：本命天尸·烬璃",
          "contentHash": "sha256:5df0ec07827993fb30576fc000dc8da2e9eac8ad0d570c43ead2949f7defd0a0",
          "tavernObservableHash": "sha256:7be2b67bcd59aa7b999be6f41b7ff84962cec3753e42118f74220223ea04048f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_绯萝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 310,
          "sourceName": "人物详情：绯萝",
          "contentHash": "sha256:c4269e685cfef07ceab1d51e9a968f7b36cad319fab6a8b7504059a918f5dadb",
          "tavernObservableHash": "sha256:daf79e9c79ec810ef11e0c1e077c2b43c8d8210486754d20ac064dc04efe47c7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_月珑",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 311,
          "sourceName": "人物详情：月珑",
          "contentHash": "sha256:9b6162dccefe4e136b4af7373544b623f5e17f65893c065cf0f51c1ab44e734e",
          "tavernObservableHash": "sha256:88d4654cb346a66b73601bfeddedb35431e1fae343b8354bf43c5aa2c5c4076e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_辛绫",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 312,
          "sourceName": "人物详情：辛绫",
          "contentHash": "sha256:cca04011be9d82e56f81e6a6d5fcac9b040177d4f874d4547c04387c04f4e7c4",
          "tavernObservableHash": "sha256:e3a4a206e091fa8eb2f639147f902b9a14dae5f9d6c41229e65ed84281cbe1e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_幽姬",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 313,
          "sourceName": "人物详情：幽姬",
          "contentHash": "sha256:77834d132b73bd8a8ce11c9f83a095fe3f14ce58eead5b3f7cd43a1ae096ac27",
          "tavernObservableHash": "sha256:7e4fa949581fffb72f06bbdccc5edbbdc2a57445f325914e65d9d482bbdca309"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_玄曦",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 314,
          "sourceName": "人物详情：玄曦",
          "contentHash": "sha256:eb953553ab16af87c8af7335ef4fda823791f073d96608bd9655846e811dff07",
          "tavernObservableHash": "sha256:2719e462530bd5ce49488474fe91198c2fca53714b768befcf3b2257be1c971f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_霜甄",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 315,
          "sourceName": "人物详情：霜甄",
          "contentHash": "sha256:83fd33c61d613b35cf4286a9fdd71d03c36f1dff063e5ea971175c3e2ef2651b",
          "tavernObservableHash": "sha256:687dfae962d79b97901c32f6e1a17cbcebf96b1b4c0697b91ca3a469f7bba92f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_蜃娆",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 316,
          "sourceName": "人物详情：蜃娆",
          "contentHash": "sha256:fbf3cf0e920707deeadb736cdd4231561941e2a337cb16fcbdf558075e76b12e",
          "tavernObservableHash": "sha256:79215927a1fd95d72133111a303a4447024a873647704d5afbd4c03ab14c2595"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_袁战天",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 317,
          "sourceName": "人物详情：袁战天",
          "contentHash": "sha256:201deec79bab9f41d6ac43032a15878ec198593b20a3b06fefeb791a86517fe6",
          "tavernObservableHash": "sha256:10358fb6afec3cfd466274c725d8a87881c6852904c3a0fa68071331abc60fe2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_虚渊",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 318,
          "sourceName": "人物详情：虚渊",
          "contentHash": "sha256:eb6f15a1f57a6bd77b3a9463e997104e269207a4191b2e17bf0b5d5cd8a815d8",
          "tavernObservableHash": "sha256:5130553e19fee4d88c5ded949c54f567fe876196c684246eff2c4a2a6818c067"
        }
      },
      {
        "entryId": "daoyuan.worldbook.生成类",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 319,
          "sourceName": "—— 生成类 ——",
          "contentHash": "sha256:4aeb9354c3a1923dbab58701ca7407a3dbecd8a744d2e0a2730fa1b8ad9354c8",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.基础类",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 320,
          "sourceName": "—— 基础类 ——",
          "contentHash": "sha256:2c81be277a30a69694c09eae25a4228409790a943b7bc49cb8d636e86cc8cf10",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界人物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 321,
          "sourceName": "—— 玄天界人物 ——",
          "contentHash": "sha256:d3b55d1aaf189e49e97d6c32cb82c97af668df6069e82aa1439dd30fa38e32e3",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界人物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 322,
          "sourceName": "—— 仙界人物 —— ",
          "contentHash": "sha256:39b1b830d936b9d44f40207f5632c48802770bec6766531d64d025d1f2fd1b39",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.关键人物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 323,
          "sourceName": "—— 关键人物 —— ",
          "contentHash": "sha256:1d0177e67ccbc6de911899e7fea5aab2fcac6f50a0035ece912a418bbfec49ea",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.分隔符",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 324,
          "sourceName": "—— 分隔符 —— ",
          "contentHash": "sha256:1ed38bfbf8e34c0965f3a931af1135f847eb72a5d06941c4fecf30e736fd1d71",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.境界类",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 325,
          "sourceName": "—— 境界类 —— ",
          "contentHash": "sha256:eeb4bd10c411ef649580444fa453022429339bc2bb0306cf06a7cd358ceed9ae",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界信息",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 326,
          "sourceName": "—— 玄天界信息 ——  ",
          "contentHash": "sha256:f2bfed86b4d102c2bb2e764db58b75c160d21020ecf9712fe87f4dffdd74bd11",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界信息",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 327,
          "sourceName": "—— 仙界信息 ——   ",
          "contentHash": "sha256:718f9b0b24853ff44ac91131885c5290a50f1a21ba1f5f79001c200a4c61ff35",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.开关",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 328,
          "sourceName": "—— 开关 ——",
          "contentHash": "sha256:64e3a67c5f25e7fa9d5901426569bf12e86925300cd1d262cf6f219077b2eb2f",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.物品",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 329,
          "sourceName": "—— 物品 ——  ",
          "contentHash": "sha256:6e4717bde0048ca7e06168562acc40e486e1e304fbec3b4637cbccafbbf79416",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.特别人物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 330,
          "sourceName": "—— 特别人物 ——  ",
          "contentHash": "sha256:f699c5e2bbc25bdebc91b8681f03c82effeb76cc5e522b89f5bd393f9f775422",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 331,
          "sourceName": "—— MVU ——  ",
          "contentHash": "sha256:dbeb2f627b4168e5acd9345d63f4dbae824847086d98eecbf1767eddbab24b2d",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.oc人物",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 332,
          "sourceName": "—— OC人物 ——  ",
          "contentHash": "sha256:690e248733e16aa14d9a860c83207a6e56ad2ce8f721ef80f20c8be55e2a18ad",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.世界底层法",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 333,
          "sourceName": "世界底层法",
          "contentHash": "sha256:d273aef883b84a129f2ccf0421077385a257cb7f287438179a6f046b043c23d8",
          "tavernObservableHash": "sha256:d3663e4c70fcedb6583fe48cd25025eb07856d0e9a3b2ce13a601b419cd1e8dd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_萝敏",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 334,
          "sourceName": "妖族人物：萝敏",
          "contentHash": "sha256:322f2c0243922e1e1de9fde46b91575ab5afce2b318542559b57526ee2382905",
          "tavernObservableHash": "sha256:c177c0cde4b58224218e6875338b4fbe6ee0fbbb7cdc9e53a07bac202a709239"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_檀虹羽",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 335,
          "sourceName": "人物详情：檀虹羽",
          "contentHash": "sha256:f57cd6a4a75cb4f1e991f8105e750f6424809bd2183c5fa221fd030f04d7b03f",
          "tavernObservableHash": "sha256:e713469f9da749090f4d337c310953b71d886986f3e547f7383744162e62786e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.天道战斗审查",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 336,
          "sourceName": "天道战斗审查",
          "contentHash": "sha256:a5e03ae72d8433a1ccd7bce94e0d1ac1d8b99ce847bd3af6f557a60754d4e0cb",
          "tavernObservableHash": "sha256:0a9aa3b2c3a69d660cb478a96992952620ed810bb7cf52248f839c03ce092801"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_尹熙雯",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 337,
          "sourceName": "人物详情：尹熙雯",
          "contentHash": "sha256:1e760b15dd77d9703eae30087a2e79b65061f92ba56cc2b5057d858b61ba8721",
          "tavernObservableHash": "sha256:db52bae31ff9a20c52dfa6ae5f06b53c5b1fecda3f10c02019c278891d3b65f6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_岚清影",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 338,
          "sourceName": "人物详情：岚清影",
          "contentHash": "sha256:e278bd661cc82acc8fda035b5a91a0b0f7c52c3b8c156f36162c32f92875b49f",
          "tavernObservableHash": "sha256:9be00099995c63b819d485140d6830b7569fa19939853f2685ea2725d0d039ff"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_岚德",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 339,
          "sourceName": "人物详情：岚德",
          "contentHash": "sha256:486fd32c48ec51bbb0b6d8727103e8a5c9c982a11ec7cfd12601afec4bf91127",
          "tavernObservableHash": "sha256:907621ed5c02b47f1aa93a2ced9f2d78a42e66891db1b4a3d2ce9509d6ce343e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_艾瑟莉雅",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 340,
          "sourceName": "人物详情：艾瑟莉雅",
          "contentHash": "sha256:abcbfc7b4a99b793c6de3a3650c4e119aafd5698901af2e3652ac1901a743ec5",
          "tavernObservableHash": "sha256:746897e85afa3774a3bd1f1dfd501229d46dcdd85fb1e860b173de355b6f8da3"
        }
      },
      {
        "entryId": "daoyuan.character.谭茜",
        "kind": "character",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 341,
          "sourceName": "人物详情：谭茜",
          "contentHash": "sha256:bf12b7781d74dc127607f1deb6564ebdad735e2c941ef5d254cbd98f79d28e5d",
          "tavernObservableHash": "sha256:0032cfb9806f1b171314aa1bffd6d244c5b423043a79a0519ea9a7ef9788e8a7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_残无心",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 342,
          "sourceName": "人物详情：残无心",
          "contentHash": "sha256:c104a285b6eb68696d8d1744324fa0767dcd135b9efe85506b4759489ea72773",
          "tavernObservableHash": "sha256:ab88b73ea09a398610ac3fb68deb563353ea23d01a041e64337210375be001e4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_毋忘",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 343,
          "sourceName": "人物详情：毋忘",
          "contentHash": "sha256:393ae1ec99256cbdbde9d30368c26f1876f036af665e8c0e29f53edf686e5f08",
          "tavernObservableHash": "sha256:70ef8f8a0e530a4cf83a62ba203bd54fc7ed39d3758ae0c4608fbe6c79879209"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_祈",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 344,
          "sourceName": "人物详情：祈",
          "contentHash": "sha256:c1d0d7cd351f4214c03b6217c67315bed5e858ab01d938054916687e750609f8",
          "tavernObservableHash": "sha256:fd963d54ee96f32d96731ec2646c336ab14b211244d68c8d388b14f86d2082c2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_龙清宛",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 345,
          "sourceName": "人物详情：龙清宛",
          "contentHash": "sha256:0d2275dac22888fbc941fd2bd7baef2bf08146135ef4932a3be9905216454c4e",
          "tavernObservableHash": "sha256:291278eaf3c210c04f31c1b235dd1c63ebc765a036c54da2e2464066e923a6b0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏半夏",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 346,
          "sourceName": "人物详情：苏半夏",
          "contentHash": "sha256:70d7947ed577131016e0db46b7a4a3e7f8d5528337972f6df7045bf3941b6b62",
          "tavernObservableHash": "sha256:d343a6245bd7c5bffb5c2bac660bd86ec2867ba5ad806e64435fa70a8a87231c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_洛挽心",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 347,
          "sourceName": "人物详情：洛挽心",
          "contentHash": "sha256:8ed9d0511127ef86338569fdea5b4c76e4837a6052268bae72fa79fb7268103a",
          "tavernObservableHash": "sha256:ec461904cba81110a68df608a34ff773032b6c2270d3e3d339b82c9cc03c96d8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_叶云娇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 348,
          "sourceName": "人物详情：叶云娇",
          "contentHash": "sha256:629ef35a873b5db59f26c42a0a06eadfd5e4f89aa2a5b5e9bd2bffefa27f1caf",
          "tavernObservableHash": "sha256:a8c1fff44a85ff3c0d01758d3f82a37f3cee4f9b8981b4813ba1f8743ac5994c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_夜魅魇",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 349,
          "sourceName": "人物详情：夜魅魇",
          "contentHash": "sha256:c60fcdf767151cbd931707dc9fc31b8a5f6723bbdf73071257f19cc23f14fefc",
          "tavernObservableHash": "sha256:a512bc1597cc9fb9d0971b0d3a998afcba83ded41bba14613e755791966828ae"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_古娜扎",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 350,
          "sourceName": "人物详情：古娜扎",
          "contentHash": "sha256:e222f982ae82699c03b1418b6da13616270fc0c00e56ee5d6934e865cd31cbee",
          "tavernObservableHash": "sha256:19a03ca8354aa36ade85576773df78cdef7f2c20767529a13488e52a3bc2e1dd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏灵素",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 351,
          "sourceName": "人物详情：苏灵素",
          "contentHash": "sha256:baf5c7b0844339a80acce9ffb994a36a96ac3341c21a677f744918d6f5175d5d",
          "tavernObservableHash": "sha256:86df02a7d186b5b3c79138bdf0822b4b3249e83b9ff6187b0c2988d2f6e5bec5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白玖",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 352,
          "sourceName": "人物详情：白玖",
          "contentHash": "sha256:b51bd9df3064ad6b2e62839a1a848eb9ce5ac39a03ed4801e8c8cbd307bbc9b8",
          "tavernObservableHash": "sha256:2eebcf57cddc84e66583f328cd737431330e452584fcd28b1513b5b2488305ab"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_白噗噜",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 353,
          "sourceName": "妖族人物：白噗噜",
          "contentHash": "sha256:62fff58470265dfbc7e23f9abe1a728f104f4c9e8ce648baa2fde2fd878680fc",
          "tavernObservableHash": "sha256:61b758548e175824abe32d19bb945013bb4de70c0e6db6611155b38987c65136"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_天铭虚",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 354,
          "sourceName": "人物详情：天铭虚",
          "contentHash": "sha256:5135779f108df3fd370ae1c0a6b667322e019fdafeb909be4ffb0f3ea6c02a6f",
          "tavernObservableHash": "sha256:a6316f6dc220fce585a1184edc98f48ca5f2ba814f5864057c56d9b10c1487f3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_文十七",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 355,
          "sourceName": "人物详情：文十七",
          "contentHash": "sha256:d72b1b3d12bb56a969a07320004ce9eeda42668955e3fdd6c1e4ad8a23625197",
          "tavernObservableHash": "sha256:ddd86546b0a1b8c8dfec82e194d95b344f0750aca0bbe4642e0de4da5c347e47"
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
        "entryId": "daoyuan.regex.不输出思考",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "72509e49-5633-438f-b31e-9296f9783e3c",
          "sourceName": "不输出思考",
          "contentHash": "sha256:139bf2281ee7c4aeaac0b66b15f3a37fb0a5363db08564622b231823240a7396",
          "tavernObservableHash": "sha256:6605ba7a71a32a46565bea8bcc2d6457abc052cfe69887a46c12c08c33faa16a"
        }
      },
      {
        "entryId": "daoyuan.regex.隐藏_天道判定上下文过滤",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "569dfe47-1de6-4959-9fd9-b0ebc05db06d",
          "sourceName": "[隐藏]天道判定上下文过滤",
          "contentHash": "sha256:b1c5522f88ae5599710d55a44d18adc97fb62a96459352ecc982d478bcb03eaf",
          "tavernObservableHash": "sha256:7d56b51cc06c162a1a655a309c81265aa116585de07f744723a3d8e4af3249d0"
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
          "sourceId": "b3401833-e93e-4c76-92ff-2220083959d0",
          "sourceName": "MVU状态栏",
          "contentHash": "sha256:653cb4f1736cb15beaa86619dba2a310ee8961685e9f257424603f81d993b2a4",
          "tavernObservableHash": "sha256:d7901e2594f350015cd8834e0ab78d68ae947a6af7c4468b8bb8b245e20d735f"
        }
      },
      {
        "entryId": "daoyuan.regex.吃鱼_mvu状态栏_v1_9_5",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "bc2fa25b-fbb8-460e-914f-d79c7178ddf2",
          "sourceName": "道渊状态栏 V1.9.5",
          "contentHash": "sha256:ccc8783bbd738e333b30bd5397aa61696b15471719fa60752ba67b87f46a4588",
          "tavernObservableHash": "sha256:649acfc4540ffa82569272d520bfcc056357c4e71b50c90eb8bc08a8e43e30e3"
        }
      },
      {
        "entryId": "daoyuan.regex.天道战斗判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "11a50feb-6291-4928-a0d7-c839ee19c89f",
          "sourceName": "天道战斗判定",
          "contentHash": "sha256:84fe3588fe14183b61c431e373ed0f0566b8efda7385980fa611d2ddcbb1d312",
          "tavernObservableHash": "sha256:8549000a6f93896c6cc48b5f0ed70606a4bddb5e765c906101dacb61e846490e"
        }
      },
      {
        "entryId": "daoyuan.regex.行动选项_修复版",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "8f6f2e68-74f6-4c1a-b893-67b1747ce977",
          "sourceName": "行动选项(修复版)",
          "contentHash": "sha256:a8198bd326803fa81edbd1d12212944ba8aa62484c0a099db8e325bcc82ac5d5",
          "tavernObservableHash": "sha256:37e12e90d49d43d0a947c1574ec9070db63c16b2137942a691eb255d30cd6cb2"
        }
      },
      {
        "entryId": "daoyuan.regex.行动选项对ai隐藏",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "93390300-821b-4c24-88aa-dfa4dc6d7c28",
          "sourceName": "行动选项对AI隐藏",
          "contentHash": "sha256:513c5d75dbf3f54679d8c4f699c366926d3bc4f3dac74bd30fcddfd061f98e24",
          "tavernObservableHash": "sha256:c90e21a54701feb82ee121c444098a7b98d13b6c73803145c2dabde583517f6c"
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
          "contentHash": "sha256:bd1cfa939aea87e7f6eed05585ad55281679f1beaff1f643570b30ae0c30b32d",
          "tavernObservableHash": "sha256:27adb7c884b51599f7af9fb5599723eb98cd7450fffb829dba46ac4092adea02"
        },
        "tavernRegex": {
          "id": "50421786-fbde-475d-aa43-6ed546d1bbbc",
          "scriptName": "玄天界低阶随机NPC注入",
          "enabled": true,
          "findRegex": "\\[RANDOM_NPC\\]",
          "replaceString": "{{random::灵玥::温月清::温小暖::慕清弦::苏灿灿::苏辰::龙傲飞::萧婉儿::苏媚::韩立::南宫婉::银月::白小纯::侯小妹::宋文::古月方源::石昊::商心慈::王林::红蝶::宫银叶::红莲::公孙清::长孙镜华::晏青::欧阳灵::柳舞蝶::海伊::小翠::代安池::苏慕渊::燕重微::李溯::百铃::姬觅弥::林素铃::李铭::魏喑::唐弎::苏清漪::萧衍::萝敏::尹熙雯::岚德::艾瑟莉雅::谭茜::残无心::毋忘::龙清宛::苏半夏::洛挽心::叶云娇::夜魅魇::古娜扎::苏灵素::白玖::白噗噜::天铭虚::文十七}}",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>",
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
          "contentHash": "sha256:9869615dda0999fbd36c886e9638bb5b6287c29495a6c7ba2622b487dcf635e6",
          "tavernObservableHash": "sha256:287213421b2c1d57e29aa7d1797cbb55664ec8ba06db2ab1a8569a85ad285a9b"
        },
        "tavernRegex": {
          "id": "8de4aaf2-cd8f-4f19-81ad-d793f1a4d1b1",
          "scriptName": "玄天界高阶随机NPC注入",
          "enabled": true,
          "findRegex": "\\[RANDOM_NPC_HIGH\\]",
          "replaceString": "{{random::瑶汐::林雪::苏沐雪::白薇::苏清雪::玄虚::陆雪琪::慧空::般若::希夷::紫薇::炎帝::曦和::许千寻::绯月::秦心::秦浅月::幽梦::天妤::红绡::幽悦::凌月::星宿::凤灵儿::万金柝::万璇玑::乔梦玉::元容::黑姬结灯::玄璃::阳宇::林寒绾::朱离::小显示::叶焚渊::江楚楚::韩月灵::姬昊天::阴丽华::冰凤::姬紫月::苏千媚::青衣::樊月汐::卡斯蒂利亚·哈布斯堡::君姝::桃幽::颜小落::桃夭诺::姜梦::云初未来::白倾颜::小D::叶冰::云舒窈::广慧::大衍::烈阳::玄清::嫣雨烟::构军::噬魂::林欣::璃宫花火::阴罗::晚絮::金玉满::侯景::白祈昼::李牧::秦无夜::叶清::林妙音::九歌::白疏影::苏琉璃::袁琪::孔灵月::蛛心儿::敖凌霜::银黎::青练::柳青螭::辟易川::顾清清::袁战天::玄曦::岚清影::祈::檀虹羽}}",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>",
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
          "contentHash": "sha256:9e2463a4021590b225820d8dbae7fd718c588a92822f2e5f58236da246b52caa",
          "tavernObservableHash": "sha256:defa4571a11820e2991d396a49f10d98e54053b7e126e7c00ae7480057eeaa71"
        },
        "tavernRegex": {
          "id": "8e7cc4c4-4c14-45ad-bfef-bc47ef61dc98",
          "scriptName": "仙界低阶随机NPC注入",
          "enabled": false,
          "findRegex": "\\[RANDOM_FAIRY_LOW\\]/g",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>",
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
          "contentHash": "sha256:9ae31b62e435a543f094e413351c127b11c079efe9d975379e5d442073302300",
          "tavernObservableHash": "sha256:242d52e78be52702bccbfcb4d29c3cb248a8c9005cd3a4a782a6b30beae63319"
        },
        "tavernRegex": {
          "id": "011a1e59-caf6-4edd-83c1-ca651f2789da",
          "scriptName": "仙界高阶随机NPC注入",
          "enabled": false,
          "findRegex": "\\[RANDOM_FAIRY_HIGH\\]",
          "replaceString": "{{random::玖柒::南可熙::李未晞::舞弦琴::慕欣心::楚星绾::顾长枫::林若悠::苏绾影::凌阮阮::叶倾心::汐怡::顾幽梵::霖仙怡::白玖璃::青木璇::慕容无尘::慕容初袖::慕容落羽::钰仙儿::青渝::齐天麟::风梧音::凌天辰::凌紫嫣::檀虹羽}}",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>",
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
          "contentHash": "sha256:343b950999d4440cb0302dd6ab165d52ca73c5309e89bdcbe3563e73d71032b1",
          "tavernObservableHash": "sha256:7d0a2dd08c2fc2c689a37dc28ea9edb1ea3a7d2ca29ae69abff346f1eb50c7b0"
        },
        "tavernRegex": {
          "id": "b451ab2e-dc68-4f61-a4ea-6ffac2fac39b",
          "scriptName": "玄天界绝色榜人物注入1",
          "enabled": true,
          "findRegex": "\\[RANDOM_BEAUTY\\]",
          "replaceString": "{{random:瑶汐,林雪,苏沐雪,小D,白薇,苏清雪,叶冰,陆雪琪,云舒窈,般若,紫薇,大衍,曦和,许千寻,嫣雨烟,绯月,秦心,秦浅月,幽梦,天妤,红绡,林欣,璃宫花火,幽悦,凌月,晚絮,星宿,凤灵儿,公孙清,万璇玑,小翠,乔梦玉,黑姬结灯,玄璃,林寒绾,朱离,小显示,叶焚渊,江楚楚,叶清,韩月灵,林妙音,慕清弦,九歌,白疏影,欧阳灵,海伊,银月,南宫婉,红蝶,温月清,红莲,宫银叶,侯小妹,温小暖,苏灿灿,灵玥,阴丽华,冰凤,姬紫月,苏媚,萧婉儿,商心慈,苏千媚,苏琉璃,袁琪,孔灵月,蛛心儿,敖凌霜,银黎,青练,青衣,柳青螭,柳舞蝶,长孙镜华,白祈昼,金玉满,姜梦,林素铃,桃幽,颜小落,桃夭诺,百铃,卡斯蒂利亚·哈布斯堡,云初未来,苏清漪,君姝,樊月汐,李溯,姬觅弥,李铭,魏喑,白倾颜,代安池,绯萝,月珑,辛绫,幽姬,霜甄,蜃娆,烬璃,玄曦,顾清清,萝敏,檀虹羽,尹熙雯,岚清影,岚德,艾瑟莉雅,谭茜,残无心,毋忘,祈,龙清宛,苏半夏,洛挽心,叶云娇,夜魅魇,古娜扎,苏灵素,白玖,白噗噜,天铭虚,文十七}}",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>",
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
          "contentHash": "sha256:8a282a499962ba7769e2d9057fa5851cf87a1a0759caf1b35e17d0ca5ed22485",
          "tavernObservableHash": "sha256:588f33827b50589864f24a895df4285227d144fe2d96865cb60e5b471363b3d0"
        },
        "tavernRegex": {
          "id": "02a5a645-a664-4107-9cfb-2b5bad52dab9",
          "scriptName": "玄天界绝色榜人物注入2",
          "enabled": true,
          "findRegex": "\\[RANDOM_JUESE\\]",
          "replaceString": "{{random:瑶汐,林雪,苏沐雪,小D,白薇,苏清雪,叶冰,陆雪琪,云舒窈,般若,紫薇,大衍,曦和,许千寻,嫣雨烟,绯月,秦心,秦浅月,幽梦,天妤,红绡,林欣,璃宫花火,幽悦,凌月,晚絮,星宿,凤灵儿,公孙清,万璇玑,小翠,乔梦玉,黑姬结灯,玄璃,林寒绾,朱离,小显示,叶焚渊,江楚楚,叶清,韩月灵,林妙音,慕清弦,九歌,白疏影,欧阳灵,海伊,银月,南宫婉,红蝶,温月清,红莲,宫银叶,侯小妹,温小暖,苏灿灿,灵玥,阴丽华,冰凤,姬紫月,苏媚,萧婉儿,商心慈,苏千媚,苏琉璃,袁琪,孔灵月,蛛心儿,敖凌霜,银黎,青练,青衣,柳青螭,柳舞蝶,长孙镜华,白祈昼,金玉满,姜梦,林素铃,桃幽,颜小落,桃夭诺,百铃,卡斯蒂利亚·哈布斯堡,云初未来,苏清漪,君姝,樊月汐,李溯,姬觅弥,李铭,魏喑,白倾颜,代安池,绯萝,月珑,辛绫,幽姬,霜甄,蜃娆,烬璃,玄曦,顾清清,萝敏,檀虹羽,尹熙雯,岚清影,岚德,艾瑟莉雅,谭茜,残无心,毋忘,祈,龙清宛,苏半夏,洛挽心,叶云娇,夜魅魇,古娜扎,苏灵素,白玖,白噗噜,天铭虚,文十七}}",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>",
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
          "contentHash": "sha256:5e5bbade3c48961742a11b1c612ab13e36f35f4261d35dfa7891e09f9c09501a",
          "tavernObservableHash": "sha256:18c09b0bfc3c60d7c42121b47400fd037a917fac928be57e0359dde48ac6b8bd"
        },
        "tavernRegex": {
          "id": "adacad05-93c7-4cfa-b54e-33d384825a54",
          "scriptName": "仙界绝色榜人物注入1",
          "enabled": false,
          "findRegex": "\\[RANDOM_XUAN\\]",
          "replaceString": "{{random:玖柒,南可熙,李未晞,舞弦琴,慕欣心,楚星绾,上官玥,柳依依,林若悠,萧玉寒,苏清禾,云糯糯,苏绾影,凌阮阮,叶倾心,汐怡,桃夭夭,苏珞刹,霖仙怡,冥霜儿,楚玉璃,白玖璃,青木璇,璃杏,杜月菲,慕容初袖,慕容落羽,萌梦,钰仙儿,青渝,风梧音,秦汐雅,凌紫嫣,叶婷,檀虹羽}}",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>",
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
          "contentHash": "sha256:92e3fe18d3d6897410ac9b37dfb4f91ef66add7e88e5de34d9f6519f9b9285ec",
          "tavernObservableHash": "sha256:495fabbb0f5d0103b5cb8a47c1de8c2a4f80989a51164bc189af7f3af1a6b08a"
        },
        "tavernRegex": {
          "id": "c4a0fb64-9a1d-414e-b856-d8e09cae7385",
          "scriptName": "仙界绝色榜人物注入2",
          "enabled": false,
          "findRegex": "\\[RANDOM_XIAN\\]",
          "replaceString": "{{random:玖柒,南可熙,李未晞,舞弦琴,慕欣心,楚星绾,上官玥,柳依依,林若悠,萧玉寒,苏清禾,云糯糯,苏绾影,凌阮阮,叶倾心,汐怡,桃夭夭,苏珞刹,霖仙怡,冥霜儿,楚玉璃,白玖璃,青木璇,璃杏,杜月菲,慕容初袖,慕容落羽,萌梦,钰仙儿,青渝,风梧音,秦汐雅,凌紫嫣,叶婷,檀虹羽}}",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>",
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
        "entryId": "daoyuan.regex.开局创造人物2",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "86184967-d9de-4918-bee1-da2af0ed860d",
          "sourceName": "开局创造人物2",
          "contentHash": "sha256:fec2dbcdc14786313204b57a8981956a2d5b2169ff56c0720605e6de4bfd6373",
          "tavernObservableHash": "sha256:4173226bc210f434b55ae89545774684dc6cf1a5b149ca3a938125414ea9a1fb"
        }
      },
      {
        "entryId": "daoyuan.script.mvu",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "bcf2ba69-20d6-49c1-a355-9a99d52257b7",
          "sourceName": "MVU",
          "contentHash": "sha256:1552736da178308c2c333c30726177f696e42ec00996553277f1a0f12620254a"
        }
      },
      {
        "entryId": "daoyuan.script.mvu_schema",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "fc83c3a3-0bc0-4170-a36a-f40f773204ab",
          "sourceName": "ZOD",
          "contentHash": "sha256:ab1786967e8f6592ef7ae7fe977fe681009c7a600bf3783e90acdeb25a5b6121"
        }
      },
      {
        "entryId": "daoyuan.script.wiki",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "d556bd75-8bfe-48e8-b4cb-a7b177a95b0c",
          "sourceName": "道渊Wiki",
          "contentHash": "sha256:a89dd59a495e71259fa3305c729ac471ef8fa9c355982cdba1c49f3a7d5fb836"
        }
      },
      {
        "entryId": "daoyuan.script.mvu_floating_statusbar",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "114bde17-2d56-433d-95cf-68e0c05ca861",
          "sourceName": "道渊 MVU 悬浮状态栏",
          "contentHash": "sha256:03f8572b53657ef19e630dc2305b29bb2c58a6fcee3b60c16d8c87abfb5b746d"
        }
      },
      {
        "entryId": "daoyuan.script.workshop",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "8cbb0085-f69f-41c4-99a8-8e37a6a89365",
          "sourceName": "道渊工坊",
          "contentHash": "sha256:05e4ea6f4992bfff1579186ace73dbc3674a7ed143cc218cf9baf97fd40451de"
        }
      },
      {
        "entryId": "daoyuan.script.phone",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "e8877b99-1d92-46b1-9e0f-87ddcf55a57a",
          "sourceName": "道渊小手机V1.2-CDN外链版",
          "contentHash": "sha256:fbaab4dd1c0898f5c0b20dc06ca1b68e87ef03be6df0d30b106657f8e2959f16"
        }
      }
    ]
  }
};

export default manifest;

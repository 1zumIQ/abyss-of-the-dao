/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
const manifest: unknown = {
  "schemaVersion": 1,
  "data": {
    "coreVersion": "5.7.0",
    "source": {
      "catalogVersion": "v57",
      "formalName": "《道渊》v5.7",
      "aliases": [],
      "contentHash": "sha256:43fb00ab322a859af8b733ce6d3fccddd3b24f35b1445b94fd869c14a05cbf3e"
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
          "daoyuan.worldbook.境界",
          "daoyuan.worldbook.金丹期",
          "daoyuan.worldbook.元婴期",
          "daoyuan.worldbook.化神期",
          "daoyuan.worldbook.炼虚期",
          "daoyuan.worldbook.合体期",
          "daoyuan.worldbook.大乘期",
          "daoyuan.worldbook.苏千媚",
          "daoyuan.worldbook.法宝",
          "daoyuan.worldbook.雷劫",
          "daoyuan.worldbook.恋爱",
          "daoyuan.worldbook.人物详情_青衣",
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
          "daoyuan.worldbook.礼仪",
          "daoyuan.worldbook.详情人物_温小暖",
          "daoyuan.worldbook.困难模式",
          "daoyuan.worldbook.dc点数判定",
          "daoyuan.worldbook.真仙境",
          "daoyuan.worldbook.金仙境",
          "daoyuan.worldbook.玄仙境",
          "daoyuan.worldbook.仙帝境",
          "daoyuan.worldbook.超脱境",
          "daoyuan.worldbook.法器",
          "daoyuan.worldbook.仙界地点详情_钧天仙域",
          "daoyuan.worldbook.仙界地点详情_青华仙域",
          "daoyuan.worldbook.仙界地点详情_炎极仙域",
          "daoyuan.worldbook.仙界地点详情_太白仙域",
          "daoyuan.worldbook.仙界地点详情_玄冥仙域",
          "daoyuan.worldbook.仙界人物详情_玖柒",
          "daoyuan.worldbook.仙界势力详情_云上瑶池",
          "daoyuan.worldbook.详细人物_韩立",
          "daoyuan.worldbook.神识",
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
          "daoyuan.worldbook.器物",
          "daoyuan.worldbook.详细人物_白小纯",
          "daoyuan.worldbook.详细人物_候小妹",
          "daoyuan.worldbook.详细人物_古月方源",
          "daoyuan.worldbook.详细人物_宋文",
          "daoyuan.worldbook.详细人物设定_商心慈",
          "daoyuan.worldbook.详细_血海地印",
          "daoyuan.worldbook.详细_尸王转生决",
          "daoyuan.worldbook.详细_九大天雷秘术",
          "daoyuan.worldbook.详细_万毒混元身",
          "daoyuan.worldbook.状态栏",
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
          "daoyuan.worldbook.具体数值",
          "daoyuan.worldbook.详细人物_王林",
          "daoyuan.worldbook.详细人物_楚星绾",
          "daoyuan.worldbook.详细人物_灵玥",
          "daoyuan.worldbook.详细人物_上官玥",
          "daoyuan.worldbook.秘境详情_蓬莱仙岛",
          "daoyuan.worldbook.道心值设定",
          "daoyuan.worldbook.地点详情_幽林血沼",
          "daoyuan.worldbook.地点详情_庚金剑冢",
          "daoyuan.worldbook.地点详情_琉璃净月宫",
          "daoyuan.worldbook.灵根",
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
          "daoyuan.worldbook.详细人物_林若悠",
          "daoyuan.worldbook.黑暗森林",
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
          "daoyuan.worldbook.时间",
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
          "daoyuan.worldbook.地点详情_中央神州",
          "daoyuan.worldbook.人物详情_璃宫花火",
          "daoyuan.worldbook.人物详情_紫澪",
          "daoyuan.worldbook.npc人物修行",
          "daoyuan.worldbook.势力详情_广寒宫",
          "daoyuan.worldbook.人物详情_叶焚渊",
          "daoyuan.worldbook.人物详情_显宝",
          "daoyuan.worldbook.人物详情_海伊",
          "daoyuan.worldbook.人物详情_柳舞蝶",
          "daoyuan.worldbook.人物详情_白疏影",
          "daoyuan.worldbook.人物详情_李溯",
          "daoyuan.worldbook.人物详情_樊月汐",
          "daoyuan.worldbook.势力详情_天机阁",
          "daoyuan.worldbook.人物详情_卡斯蒂利亚_哈布斯堡",
          "daoyuan.worldbook.人物详情_君姝",
          "daoyuan.worldbook.人物详情_代安池",
          "daoyuan.worldbook.人物详情_苏慕渊",
          "daoyuan.worldbook.人物详情_姬觅弥",
          "daoyuan.worldbook.人物详情_燕重微",
          "daoyuan.worldbook.人物详情_林素铃",
          "daoyuan.worldbook.详细人物_宫银叶",
          "daoyuan.worldbook.势力详情_太阳神宫",
          "daoyuan.worldbook.人物详情_李铭",
          "daoyuan.worldbook.人物详情_苏清漪",
          "daoyuan.worldbook.人物详情_姜梦",
          "daoyuan.worldbook.人物详情_云初未来",
          "daoyuan.worldbook.人物详情_白倾颜",
          "daoyuan.worldbook.人物详情_顾清清",
          "daoyuan.worldbook.古宝",
          "daoyuan.worldbook.通天灵宝_仿制灵宝",
          "daoyuan.worldbook.详细_本命天尸_烬璃",
          "daoyuan.worldbook.势力详情_蜀山剑门",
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
          "daoyuan.worldbook.势力详情_血神宫",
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
          "daoyuan.worldbook.势力详情_万魂殿",
          "daoyuan.worldbook.特别人物",
          "daoyuan.worldbook.mvu",
          "daoyuan.worldbook.oc人物",
          "daoyuan.worldbook.世界底层法",
          "daoyuan.worldbook.妖族人物_萝敏",
          "daoyuan.worldbook.人物详情_檀虹羽",
          "daoyuan.worldbook.人物详情_尹熙雯",
          "daoyuan.worldbook.人物详情_岚清影",
          "daoyuan.worldbook.人物详情_岚德",
          "daoyuan.worldbook.势力详情_合欢宗",
          "daoyuan.worldbook.人物详情_艾瑟莉雅",
          "daoyuan.worldbook.人物详情_残无心",
          "daoyuan.worldbook.人物详情_毋忘",
          "daoyuan.worldbook.人物详情_祈",
          "daoyuan.worldbook.人物详情_龙清宛",
          "daoyuan.worldbook.人物详情_苏半夏",
          "daoyuan.worldbook.人物详情_洛挽心",
          "daoyuan.worldbook.人物详情_叶云娇",
          "daoyuan.worldbook.人物详情_夜魅魇",
          "daoyuan.worldbook.势力详情_尸魔宗",
          "daoyuan.worldbook.人物详情_古娜扎",
          "daoyuan.worldbook.人物详情_苏灵素",
          "daoyuan.worldbook.人物详情_白玖",
          "daoyuan.worldbook.妖族人物_白噗噜",
          "daoyuan.worldbook.人物详情_天铭虚",
          "daoyuan.worldbook.人物详情_文十七",
          "daoyuan.worldbook.先天灵宝",
          "daoyuan.worldbook.仙器胚子与伪仙器",
          "daoyuan.worldbook.仙器",
          "daoyuan.worldbook.法衣与护身防具",
          "daoyuan.worldbook.储物器具",
          "daoyuan.worldbook.遁行与代步器具",
          "daoyuan.worldbook.符箓与阵盘",
          "daoyuan.worldbook.玉简与日常灵器",
          "daoyuan.worldbook.炼制与御兽器具",
          "daoyuan.worldbook.物价基准锚定表",
          "daoyuan.worldbook.商铺交易与经济暗面",
          "daoyuan.worldbook.渡劫期",
          "daoyuan.worldbook.困难模式_标准",
          "daoyuan.worldbook.宗门与势力遇袭响应",
          "daoyuan.worldbook.人物详情_幽悦",
          "daoyuan.worldbook.气运主动触发与系统演出",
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
          "daoyuan.worldbook.详细人物_慕欣心",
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
          "daoyuan.worldbook.功法生成",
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
          "daoyuan.worldbook.机遇",
          "daoyuan.worldbook.妖族势力_九尾天狐族",
          "daoyuan.worldbook.妖族势力_神猿族",
          "daoyuan.worldbook.妖族势力_蛟龙一族",
          "daoyuan.worldbook.妖族人物_敖凌霜",
          "daoyuan.worldbook.妖族人物_袁琪",
          "daoyuan.worldbook.妖族势力_孔灵月",
          "daoyuan.worldbook.妖族人物_蛛心儿",
          "daoyuan.worldbook.炼气期",
          "daoyuan.worldbook.筑基期"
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
          "daoyuan.script.mvu_schema",
          "daoyuan.script.mvu_compression"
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
          "daoyuan.worldbook.防全知",
          "daoyuan.worldbook.合理性审查",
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
          "daoyuan.worldbook.玄天界灵石体系",
          "daoyuan.worldbook.玄天界介绍",
          "daoyuan.worldbook.玄天界主要势力与组织",
          "daoyuan.worldbook.玄天界核心规则",
          "daoyuan.worldbook.玄天界周期性秘境",
          "daoyuan.worldbook.玄天界宗门体系",
          "daoyuan.worldbook.玄天界关键人物",
          "daoyuan.worldbook.玄天界宗门生成",
          "daoyuan.worldbook.玄天界城市生成",
          "daoyuan.worldbook.内容控制开关_玄天界_二选一"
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
          "daoyuan.worldbook.仙界介绍",
          "daoyuan.worldbook.仙界核心区域",
          "daoyuan.worldbook.仙界特殊区域",
          "daoyuan.worldbook.仙界飞升",
          "daoyuan.worldbook.内容控制开关_仙界_二选一",
          "daoyuan.worldbook.仙界宗门生成",
          "daoyuan.worldbook.仙界关键人物",
          "daoyuan.worldbook.仙界天骄大比"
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
          "daoyuan.regex.不发送_界面占位符",
          "daoyuan.regex.隐藏_天道判定上下文过滤",
          "daoyuan.regex.不输出思考",
          "daoyuan.regex.xml状态栏",
          "daoyuan.regex.仅输出最后三条状态栏",
          "daoyuan.regex.天道战斗判定",
          "daoyuan.regex.行动选项_修复版",
          "daoyuan.regex.行动选项对ai隐藏",
          "daoyuan.regex.攻方首次判定",
          "daoyuan.regex.守方二次判定",
          "daoyuan.regex.守方首次判定",
          "daoyuan.regex.攻方二次判定"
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
          "daoyuan.regex.吃鱼_mvu状态栏_v1_9_5",
          "daoyuan.regex.绮月三景"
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
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 0,
          "sourceName": "NPC人物生成规则",
          "contentHash": "sha256:9421533cc2e7a8cc553b66927b993c00d425552934880b5d542218b8c8796b64",
          "tavernObservableHash": "sha256:d6964591d99593051f92ddf8c454b507287bd4f1db2f84c3e848658438b66c92"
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
          "contentHash": "sha256:2925376751e424ae27a7ca80b897e17d022125052989a164fe2aff37960df338",
          "tavernObservableHash": "sha256:2414fa2e407d707888f6993f2d842175eb76465dcff4c713d0c7f750dae4f286"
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
          "contentHash": "sha256:bcdb717f9fd7dba46d95ca0a36eb455b7342734062df949cdf6656defb257911",
          "tavernObservableHash": "sha256:c2e6d8cfe17ea94a9eef99d6e2b1f55c2014ddb953d9199be86752070808537d"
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
          "contentHash": "sha256:af35e0134e22f37810da674faf0e2acb1f4bc37fcf77bde04ec88758c694b5e8",
          "tavernObservableHash": "sha256:c00efea6438bdc647c7f1ce0e68defff6a431579ab3c29d4c81e336de16702fc"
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
          "contentHash": "sha256:909985c39d212c73f982ad568fa7f444a2649fc1bf4c4d95120a6b7edd05605b",
          "tavernObservableHash": "sha256:0139091c090104346ee7ebda63bbeb7f3937828b0b1003098d4d455d8b2f8fed"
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
          "contentHash": "sha256:1322e1f39e53e0b69930eb708ad5f4be84b5112241e472118a40263014283769",
          "tavernObservableHash": "sha256:15b6c44a9c914252a19b93f2c77b2b2a095f569bc9afa3f75a098543189908eb"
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
          "contentHash": "sha256:a2e8dda5dc45cdde1d6c0862e7f15aea0c1333843481e7e95ac42622ac66d260",
          "tavernObservableHash": "sha256:0cfe0c99ec3dbe1d671853fae0d9ffd8fd4b604d1c41224384a250a384d080ce"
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
          "contentHash": "sha256:ae48d54dd8d37fbbad1edc8c68be7861485bd0d0d46944805fe6816e3323d20e",
          "tavernObservableHash": "sha256:2f9bc3d2e736683eb373a01bfbfa51147caf85c28b2b989868911818cb5a5e80"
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
          "contentHash": "sha256:21cee458207c58eacc794db2f07ad0801c1132099baf6a0f9bf329cc95057f63",
          "tavernObservableHash": "sha256:149ec0d08b6dc98906890a8dac32607dc3d5cbf55d42fd1428cc3637883bd4d8"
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
          "contentHash": "sha256:49ba865c913b3c2a672cbaa0cf6ca66227981356caba95a5792b9ee4e107acfc",
          "tavernObservableHash": "sha256:b25bcafceded5a9c8ff1d290b19f9784b3f6c2fcfdd685050a0795180781b8fa"
        }
      },
      {
        "entryId": "daoyuan.worldbook.法宝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 107,
          "sourceName": "法宝",
          "contentHash": "sha256:9ad01428a9b04064350362a2f7e4d2011bf9af197d99b8eb1d7356a9ecf1aceb",
          "tavernObservableHash": "sha256:ea6679d4087d904d5d71ab83fec7a14fe3895a64cfe6692ec4e2863cc42e5038"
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
          "contentHash": "sha256:aacdcc304193ca6969d872baeab298fc80cd0d6925f64a614932bf08b2c92d06",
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
          "contentHash": "sha256:371e91726a740887ef4ebba304fdd9aed4b579fbffcd50544bb394df35a17682",
          "tavernObservableHash": "sha256:80e8ddf7dcd07f52c9e59d2efb2cbdbc3b095974cff4bcff9f6ae0a37f1d8a2a"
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
          "contentHash": "sha256:961e800cd4405126cd8b3731d9ef43de269926d72516204b6c4b42e4894fc633",
          "tavernObservableHash": "sha256:f503f5b41696f99b7199ff11ca295b7921dc733585628dc85006334dfc8a3307"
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
          "sourceName": "[mvu_plot]回忆",
          "contentHash": "sha256:711f214791c59677f10d515b2195bda426be7314a75d5b510463382d07da418a",
          "tavernObservableHash": "sha256:265d321f1c050e22f54f18d4ed8cca24ab405e893e89a9d60cf1cc31c48d7614"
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
          "contentHash": "sha256:7e7df3b7bd96292e6ffb3ea6ec7692f010ec88ea5c6a8add89886c2b56a0a24c",
          "tavernObservableHash": "sha256:f0dac8e159aafd5ea6d2f1692a5847572c8a26565ac516878ec8b6a456343521"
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
          "contentHash": "sha256:42889f8b2242580908f02b4022415049ad76828a7dfb66807be780ee2e3a3e02",
          "tavernObservableHash": "sha256:8065123726fb5df2705f85a0a4f18e3ec3ee35d8636501ff20105e85bf444fe7"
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
          "contentHash": "sha256:a7be912dba0fbeebd2c1c670ba0ee2f9d76a8c6911bc0b042819af653db07137",
          "tavernObservableHash": "sha256:a661be9aaa624df8479c346d9c2afc6ea9c8de24f797d3f06d7573209a613fcc"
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
          "contentHash": "sha256:4f041997df365c7991c4f2dcd26c5af1c9b248bf0c4e85280c5ef1dbd68d199d",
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
          "contentHash": "sha256:0bc04481927f2bfb68576093de05b3fb87f6ac6779c6afc496521fa1e870f5b5",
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
          "contentHash": "sha256:ab67f77f24c0b8833f1ffb2937aded1d252d5d2f12e5c997bf58ea80aba2a38e",
          "tavernObservableHash": "sha256:04c1df660f81fe8ae979b7cc2312d54d679247bab547ff35dc4f879b4248ec9a"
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
          "contentHash": "sha256:afe9faecbc6e7c9175ba7c61926a83dc13942f49185bc23a029521814a795e99",
          "tavernObservableHash": "sha256:96e8b0e1c30e87649fafb3c12c00f96ad0ad8762dd85bf6201b8854eb3a2e5f5"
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
          "contentHash": "sha256:10a9b836a61d10186c7dbf56ca31cfe1cd4d1b1562d13b0912118441becc0d35",
          "tavernObservableHash": "sha256:7be0e5b907c8c6323441d46849e09c45fe0862fc31ca4978b803583f021b9d73"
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
          "contentHash": "sha256:b9b95f39c809ebed67604f4c0c96e3d616593c8a37493b248a215fdc00a35915",
          "tavernObservableHash": "sha256:4922eeb2020328d25c1e242c8310c1f8b686d51309cf021f96f3889696ebf03f"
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
          "contentHash": "sha256:b6948fa4f7f9195cd4c991db2411157cf7580078e44097aa875bbb152e7de33f",
          "tavernObservableHash": "sha256:d214e2bb787a17bfb4bcf78bf6ebd60d9f59aae3cb41d9b4e387ff25d4f49bc8"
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
          "contentHash": "sha256:bc33240847ec3b0115b442c6d1cd447f466baa1af3ed7e9d71421827eb49a40b",
          "tavernObservableHash": "sha256:4cfaf810bcfa97e417cdb04fe0b4adbb3db0f1601e52960c7c91064685f7ce06"
        }
      },
      {
        "entryId": "daoyuan.worldbook.困难模式",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 121,
          "sourceName": "困难模式加强版",
          "contentHash": "sha256:40e3e48673b84b1aa182f51d8892c6699cc1196c6c7cf6e53ad5ed69e96be92e",
          "tavernObservableHash": "sha256:eaaf078f3e4cdda248d75dcdb262f84cb1bc819476f73b0e85e6153fba923436"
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
          "contentHash": "sha256:526bc4aac08e3ffa0dd14883068cef56f0b836426defc156b07b0a4033a9c82a",
          "tavernObservableHash": "sha256:4025b06f884b54566d234bac740e47516a87ceca85b3363a319ff263d3fcd579"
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
          "contentHash": "sha256:0edaa8f999c331ebd3bab522666a07c0d14db178674ecfb32b36664c8ec342a1",
          "tavernObservableHash": "sha256:90850af7117bbb2c526dd0e845fb6ecf30ef52d415126324875f0dc9d9cad2aa"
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
          "contentHash": "sha256:8d166f0c2d45304c14c150c2bccef85505e3cebf64ce27ede15ac5e7bd61f16e",
          "tavernObservableHash": "sha256:5588de112429c8b0a7e9d7b4e549c9db148939a63b8dce2d6bb27a16720cb6bf"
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
          "contentHash": "sha256:31fa7d9d5bcc5c626a1e4b1ccc7e31544c8bf802ef856e90a14081d7c98ec81e",
          "tavernObservableHash": "sha256:8ae900a5ef5c957581a634111b45ef3407a43168151b58f21011705b8af33808"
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
          "contentHash": "sha256:0ec39b4daca749538522929fd9a6dbcf74d2ee4d2cf67a8355ef6c2092e08fbd",
          "tavernObservableHash": "sha256:4c67852b357ba302028099870b2bd80b29324d8239f639127d62b6d927821d60"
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
          "contentHash": "sha256:91a7afd815e1ea3dfe9c617d462def84aac6a0cb1a571ff653b87dfde05377a6",
          "tavernObservableHash": "sha256:4c3970e7064d0347eb8c82d7709a99e23dd75a90ab3894ace53839f80d9f2b30"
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
          "contentHash": "sha256:e27304862c57b2b0fa58ef0b6d3cc5915302f1ea42bb839e2fd89f055a338034",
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
          "contentHash": "sha256:f4312f3d32773742f925e1a83cb557598e1209e395593d55c91df418fa52f8c6",
          "tavernObservableHash": "sha256:f082f7efe12719cef8867586cba5af4f785a45f5ea530b14e34f47b68f515eaf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.法器",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 13,
          "sourceName": "法器",
          "contentHash": "sha256:d72162f99e511949bd154f200907232efc14046935110f32a6fcfc5e73ed65a0",
          "tavernObservableHash": "sha256:df515f778a3d970d10262cbe9918fb38455515bceb2db13068b4dbdbae16b7c9"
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
          "contentHash": "sha256:9ada16da23d311b0322e9b1f8f3295dcb04dcb87e95b06521c287565a65ab5f7",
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
          "contentHash": "sha256:29b6b472b9aef8ad1d0aecde49339bac37504364b2ab2b9177be91a759a3bc21",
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
          "contentHash": "sha256:be4d5c57cc4c74f6bf05ca957d4457ea2f8b4baad22afd9fea2081db6caf91a8",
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
          "contentHash": "sha256:497878e78a7b992b58df7efba44806005fd2b50c47dd7bdbb89f8eda546e8346",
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
          "contentHash": "sha256:5c1ae636ed3ed54e7bd1d1d190a4425cb2c5e2c6444c5c2de11b94e06e778169",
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
          "contentHash": "sha256:200ec4edc0626e05bb6ce74a8624061022d7736cb12f539d1b9eaff081e0fd66",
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
          "contentHash": "sha256:4d6948e5fc47b6e09df625113d6af71fcaa2904a79549d4458d40d54eecf51ab",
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
          "contentHash": "sha256:1dbcf943e0f1bcb350055c3ef9d7b92db4126a785350bc1e501af3d46cfc6d15",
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
          "contentHash": "sha256:889b415e4183fb1c122f0724d9396dc74495a602108d2840abd23e3c962550ce",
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
          "contentHash": "sha256:2c3616815cc82aa200286caf1a9f6cb044e9599921c1b427332ba229cd81aa35",
          "tavernObservableHash": "sha256:d101582158d6eb72215ec3a5e0811021f0bd83d4d7fb08bca3761651981bfc78"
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
          "contentHash": "sha256:bba4ad8fd6ace51c8cb344201cf11b386d0328b43729bade7c6dcfdfe9508f20",
          "tavernObservableHash": "sha256:ed9e8bbbc2d29aec0b290a2658981eb0fa5d1e62620522b817c2446ee061b9a2"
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
          "contentHash": "sha256:a33140e8240409445c74141a50959198ca2ba1f40ba603da8c13ddf3e2b81bd3",
          "tavernObservableHash": "sha256:ccee395a822c0e4afeb7060cb97571e294aa6fdf41e18f9579a6c3b2afa987de"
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
          "contentHash": "sha256:f754f61c5dd98ea791501374c4ece32d6480f2230ffd3bd195eb401f7f6caa5e",
          "tavernObservableHash": "sha256:cd5bd6d931fa38153adae4142cf789a53119bcae1537c685a55ab027a6d33367"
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
          "contentHash": "sha256:d673dd7f65ddbdede8a6ca6fc3ba59cd105c91eff991fe361f59b72f64690fa1",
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
          "contentHash": "sha256:2f1846fd54d281163dac8e673717ca476dacd388f642392ddbbd97eb73c76bd5",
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
          "contentHash": "sha256:df08cc7cdec5d6b732cfac6bc76003d839771c77c3346b54dcb49857ea2ae624",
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
          "contentHash": "sha256:2d8e02c1ef9610180beb5bc0fb2be34647f3db4a2cad6ce225a19bc7fa659aa5",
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
          "contentHash": "sha256:4d3ede46ea7f8c69d6b70faa5fde672b9dc51572321f201e2b3103068ea0ef4a",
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
          "contentHash": "sha256:4ec0a188629dede1bcc7e91dfe3cb85970b4f5978b404cbf7cd3521a1f0331d0",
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
          "contentHash": "sha256:ab14c6d5f1a0c57afe045924cd9ac569e47dcd8dc147e1ee2d2052737cae2589",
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
          "contentHash": "sha256:e3666c0c70b5dc4548bcc475772f345e16064436b5202ebb179cea57ebb5fe07",
          "tavernObservableHash": "sha256:6bb29cac2d39e318affd9157ecf1ea23e527cac33ca02e67b0ccf30f6c23f59f"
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
          "contentHash": "sha256:840850543ff0f0ef2fd7f42179ea682a1cf2b8ee55f253fee80da5eed13bdfd0",
          "tavernObservableHash": "sha256:4ba933e80268d2deb8a0befef3050b7cd38b0de12c7ae8f7c147632d8700fc1a"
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
          "contentHash": "sha256:aa2819cbe036ce1a3075d762443251ec17afd60af4bedcdb8d1de8923008cf8b",
          "tavernObservableHash": "sha256:244a776b6de25ea0639adbfc51cb1ff06ea08bdb1509c6a158282e0ed30b24fa"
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
          "sourceName": "人物详情：侯小妹",
          "contentHash": "sha256:6d7b3f501e5cd4587f778ebd2577fd1ad3911b59afbb1c79ccd0da239dc3d247",
          "tavernObservableHash": "sha256:39aaaa056789efc98ad9a1a903fafecd13f3d1c0816f97d22219556082d361bc"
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
          "contentHash": "sha256:2254010d3386e2152091147594e473b7636b9a8fe9e5a30dfe3687c80e3465d7",
          "tavernObservableHash": "sha256:f96489968f1f2807c7b064583a7962d42a62c3c15660617fe9f77fa2e6108ef8"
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
          "contentHash": "sha256:22386c2e579a1d016a3140086a8727e871ad87b5976d237ff93a9fb39f9bbb78",
          "tavernObservableHash": "sha256:0a3e22668937ee957068183905961904f3a40bb58b153432c2ca640a68815bb3"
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
          "contentHash": "sha256:4f7ce45b45061f2e4e42b8e755a9860b7fcb2d6e6f0ce2a74371d7acb27f3721",
          "tavernObservableHash": "sha256:d6d7f9fa59915fec80b3469e88616fdcd63900176a74f38fd3089e6c210b281f"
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
          "contentHash": "sha256:75446ce0516a1c1c0e5c6b1165d78fbb6bf307121d397bcc28f4695249ec4700",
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
          "contentHash": "sha256:89c68b416639d84e4dd383ee67b5d2b5f2e795f405ec72ac35d50fffe268cb21",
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
          "contentHash": "sha256:b6f13f9d09beb80e1afd68d7a5805ce08d3762d7574117baf342d317dfa24027",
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
          "contentHash": "sha256:69d4acbe4efdded4840352fd4426a69989d4b3237e1e93e5f460585303317cdd",
          "tavernObservableHash": "sha256:4e37f969a78262532361e17627d789d9ba432e7685fe63de70195ddf2e50d532"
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
          "contentHash": "sha256:8c3a37b6371e0f6d9201936d6fd13661508b61448ae36a6702cfd43b94a5c9d5",
          "tavernObservableHash": "sha256:f3934d6ed759c5dea40cbc93e91514065c4abd60c854f28da12a387ddb6dc5c5"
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
          "contentHash": "sha256:6a6291bafa5c4d8be2f4f8166c13f66e16fc25cc7867664a078bf9dcb91add41",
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
          "contentHash": "sha256:694be62e9e616d0c6b07fbf03bf3dfad528d1fb387c5761fe250d57e333565b7",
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
          "contentHash": "sha256:e48fd9cee6d74aece7404e8dfd1c4368504ef425efcc4cf7ec4bd17f09812e28",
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
          "contentHash": "sha256:65e9ef3eed936fc15fb433ca960bc0e97fefff1fb1243051a3837d8fe357885b",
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
          "contentHash": "sha256:7c2c1cc03548346567bbec2cf203df3aaf6eb106fa5ebd983affd387e6afe3fa",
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
          "contentHash": "sha256:81fe3331a4ef4bf199fc606ed3b9dfbcfdc32e58dc68af353d5c824a4c604d44",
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
          "contentHash": "sha256:5f9c23816216c78ec8bcbf761653ffa791ca25009b6c78f9a770f0148edabbae",
          "tavernObservableHash": "sha256:3ec9810ed5fda71861becf23b7085ec45fe750cd8bc39f210d67583caab53ba5"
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
          "contentHash": "sha256:11af4d99a6f8eecd3ca0a7361f644718f6f39dd40d87613f6cbcd2bd127edc65",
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
          "contentHash": "sha256:801c2f5d740f487745c07a95d8c89619e0412c196c4ef088929036e8b34c574b",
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
          "contentHash": "sha256:cc2ace078dd7ce23e29af7f70b28f2ef72846a8f73598a295c3133842ad4257b",
          "tavernObservableHash": "sha256:b2b12bf4a5df72e476ad746492e6b2d6c4d22aaff542db6dd8b5af4f196b6389"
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
          "contentHash": "sha256:6debe1c87085dec11a94e4d3c877078f570a44fa931cebad124ddc9c2dc4befe",
          "tavernObservableHash": "sha256:1a12bf594909169cb5e598c3cc4114311b80b288f4541fd9a5439090cd15fdcb"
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
          "contentHash": "sha256:c3edf6275673225e588f2e2c97573acf8ea5a6c8b1c4cfb5ba19f1f657fff446",
          "tavernObservableHash": "sha256:6c6f8dede86edd812360b7e09df5bde68143edfeaa4eb8e7f9c1929a71e1ced7"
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
          "contentHash": "sha256:90f685246eaf9f89019c0e82639445a9cbc7c68e3aa55a8b40548c662388c87a",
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
          "contentHash": "sha256:c4c0db4ddc8c9fb140ffd375a9a111619bd088896d52c302d0043ca6c0b918eb",
          "tavernObservableHash": "sha256:d5ad94459b762a365c284615d757fa6da2eef6bf787791e05b5888789ebd734a"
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
          "contentHash": "sha256:1313011b546abc8a49d597d89a5c16784e751457f51428443cb4848dc8bfa954",
          "tavernObservableHash": "sha256:1b803e763370eb13d020542344ba014744d135744375da22d0302256761fd83e"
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
          "contentHash": "sha256:723dd0f9bf44f710b60f8e20ba5db02b2eca3dba4b42dd47115346a96a69ec12",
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
          "contentHash": "sha256:a255296ff89fbb1a6eddb40216e6f51387894149f208f3b7c5c23a33ab920bdb",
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
          "contentHash": "sha256:1966b88aec509983e69b7c7fbac917c63de1bd0f4aca5eecc95d1804f282cb9d",
          "tavernObservableHash": "sha256:03b095e6c09ac3edd1350937f4a52e51b6c4ff3d96bdb656e4db55b7cbedac37"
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
          "contentHash": "sha256:e2e960c93c1fa661a37a0d3bf2c23547aa798f51dd55e9c47ad7c7604ba4fb56",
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
          "contentHash": "sha256:59fa39b36acd3c3c6612d19aafc7fe162d9364456f8254b7ce2ec0f866d51c48",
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
          "contentHash": "sha256:a5939418c77e417637a3970ac23368906b551567fca0aa5f18da2bc614319940",
          "tavernObservableHash": "sha256:7b8d184e20ed6fb062f02ac2eed17b764419f577646e56b2b92534ba47c51f5d"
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
          "contentHash": "sha256:de710470122e3d24d16c572cc3cea96ed92987ab2c319a0328a627caea44631a",
          "tavernObservableHash": "sha256:1dee6066083029801716a35a5fa414e0ea08cce36c6e4e2c0648624aceccd441"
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
          "contentHash": "sha256:52ebc086eff37b255b5dc14c47b7a00870cbdd67237cfb34f3d7239d475ad21b",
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
          "contentHash": "sha256:0378e2dd3d458a60db0b51955bcd28246ef89934cb781e0f9cdc1f7298ab7c36",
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
          "contentHash": "sha256:8dafa8188392e14303b7aef688015a35510fc4de9664e49bb6a5e7852f7af99a",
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
          "contentHash": "sha256:6f0cf229e357565440081cf269a00529a142f3a7254da8cd577c303f855645d9",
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
          "contentHash": "sha256:58a29f13d3b1ed6f6af7e38cae43c70008c1f10a6a49a6d50aa2013f6a0773cd",
          "tavernObservableHash": "sha256:2da4aebe5cb93ef005b7a1a90bfff849fc88d0549ae60969a02bf543ba2d81c0"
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
          "contentHash": "sha256:cd15410024260a6c8815e910930b196a120be205611117508fb8cbbcba096ac3",
          "tavernObservableHash": "sha256:0a216ef99d40762b97d62e9f82e2592ab55334271910d1d9a5c55477e2e74cae"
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
          "contentHash": "sha256:7075df18c6f966c5b4b27b3f0e2b8381a13e2b3f5b0d9f7d37ab8fe7be119231",
          "tavernObservableHash": "sha256:a33ff193ff4c16bf4925ee19ccc652bbad60703adb6bd59174ecf5b2c074f6ba"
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
          "contentHash": "sha256:4e5328dd686ddbbaf7d92f5635559b009dea7a1ee2af05438e7d947c29dc448c",
          "tavernObservableHash": "sha256:062cc74c53194543b0571b5df33bab974c8e25fabbb0ed89652068a975da997e"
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
          "contentHash": "sha256:39fcb9e1f8329d142865b74c109bfa5d52cf4a0b18bbb4cdca862759b8c488c6",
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
          "contentHash": "sha256:d6bffed944e1197b77210f3eb33a2b52df9054067bd6c1a6f4651f63147d97b3",
          "tavernObservableHash": "sha256:bc98005394908a88a6944bb1fdc09152a411afe9e67552ce4bb3621bc4475e84"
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
          "contentHash": "sha256:a87ee5c450f97405cda3d893a28f21ede2a0b2ff36a93bdaf0957c18e5a9f308",
          "tavernObservableHash": "sha256:8876484671f0264d2cf51c2a3f4cf074e6c7b808cbf702c1c2443e6debf14279"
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
          "contentHash": "sha256:2c24076c7bc27e34729fdd21ee12d2c3a33e8faacc844b88916868a1a8481d02",
          "tavernObservableHash": "sha256:eb882fffc09d6363f3e7522a027dc23791e4cb5c2cd669dcd65fecf15bd4c6ff"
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
          "contentHash": "sha256:dcaeff56d725c64bd394f7c2856acc1275a4b3a22f728eeb6eb3072646d66731",
          "tavernObservableHash": "sha256:adeff4d44e7d1d31ea6b3abe96cf083127583e80e12ce19d0b3bbacf3c2125d5"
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
          "contentHash": "sha256:50b74fe075d45f12dcd4e816224b0e6d8f189fec0a137c2426847fcd12eaf477",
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
          "contentHash": "sha256:e9920438b638ceae92656ead16ea0a003188ec52cbb21902e5931fcbb113c909",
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
          "contentHash": "sha256:3b1b5f3208b16e92f39a17ba7861738827087483c89f95365858135624ed4822",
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
          "contentHash": "sha256:826f4500a598b53f1670a571e769d58376c87b3b7e14c240c4d2005fe46e86c6",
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
          "contentHash": "sha256:b6d4fb604e307292d02adfd324139e7036511aaefc0f07a0a60684a566fb380c",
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
          "contentHash": "sha256:bfc19472ccfe0e726d8089f9640c0baa56676a291d442baf266bf9312e3c01d5",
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
          "contentHash": "sha256:db3390da5f44d16d9866be3fbd3f9ba2f6d6927e62506f104bc6d76a54251d7c",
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
          "contentHash": "sha256:c67fdd74cd0018636b6efafba941ac627d6b45d6334bcae9cf8449e3ccede320",
          "tavernObservableHash": "sha256:ac5a29d88b007c9d6d531dddcfb534c68cbc5fb3d85c532e293831bc61f84e81"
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
          "contentHash": "sha256:ca715f852ef71d285138ee05015c140ed997e5d033a79411799ab9a52a06cf4c",
          "tavernObservableHash": "sha256:38bf59e755070e84f60ba6d77bea204fe57f61b09bda153c608af14336623af2"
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
          "contentHash": "sha256:bcf522fe0aed2eba6d24c0a9c3557edd86c32871288919066a866676341a32ce",
          "tavernObservableHash": "sha256:b020d92e9af679c63f93521f02762b3fdbf1999c136b269ecd0c663998dd973b"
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
          "contentHash": "sha256:42a634849da68cac388fca22cb2000ae8b503c321ebae65837bda686973af01f",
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
          "contentHash": "sha256:2b2ddef8dfd806d813207938ba46be9f6cd1523ae8ef5c5ea1e82ab27825d31d",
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
          "contentHash": "sha256:a9000432854563c9c19b1ac014baa021f78258ed9ad90fcd98b39fbcfdfe6572",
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
          "contentHash": "sha256:031b6ec4e29b1273536397c9f84cd68bbf7611b6046e3a6ea99048c95b3ba4a1",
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
          "contentHash": "sha256:0307b97849d86eabba861b9197c2ecfe2aa46716caee819f99b4b77539a4db28",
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
          "contentHash": "sha256:26a7cc2aab882bc6cee4a42426308c02071dcd93d19dafa2cde28995fd347d7e",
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
          "contentHash": "sha256:7a17453010cc65a8c05fc3e3471960149bd4c019118ac8b8780c24020a391067",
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
          "contentHash": "sha256:0c180d3cfa09cba76b6acde130e273e42680f4fd8a467f9414ce5f4c0329e4b0",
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
          "contentHash": "sha256:c7ba0213acea17facdd4a29779319b14d9309167873d6a3c0f08aec7ac665a1e",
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
          "contentHash": "sha256:63eacbe3cd3fa681c34b44b9ded2cf7e96da4d0ebcc80ff8ddd8449fb5f2cd8b",
          "tavernObservableHash": "sha256:acab2e634926b6100c69e2c70355dc1f2fec5b52bcc22522724247d9b642a86d"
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
          "contentHash": "sha256:5a8b804983b7c541f224d9bc18fd8284b198595cb5f03b11995e540afb42643f",
          "tavernObservableHash": "sha256:8fc637fe569a95b0f37b561f55ab7e7579d8ea263733ba7cc916d735338eade8"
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
          "contentHash": "sha256:0d09121b295134be757209e48ba57b3b329ba85209d3a95526d82cd943df1cb1",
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
          "contentHash": "sha256:1891a72d2e919adb732f4e4e3ac9ddc62e8cab2169a2003138004790930d11b5",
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
          "contentHash": "sha256:b824a9cbaee2111dea0d29451fec420be72e1195fd34f4d1807f6329f4056d8b",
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
          "contentHash": "sha256:8f176b8760cf047cae34ddaefef6d6345f5abed2d1d41a449012842b2aa7d632",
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
          "contentHash": "sha256:a55813210f81b86de47641500d50671c9e7f9d6352955b63f80ce92467c805f6",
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
          "contentHash": "sha256:ba7d483315c8076857aaa8e7da1e06ff059ee5203e5b0378f82e01ad3f30b8e0",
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
          "contentHash": "sha256:f4c0662193b6637b128720c6d14aa02cbaca4f22dca862a7118589538eea82f0",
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
          "contentHash": "sha256:8855855daba70809f7493beb9d096b4863cc4d367f6d15ff2b4c54a8bfe5ea07",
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
          "contentHash": "sha256:d233b82602541320f433eb01a9d1065bb571a0aa8de21f8c79b9f597de1c08d7",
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
          "contentHash": "sha256:fbc113b12201d208449ef03ed6a701c9f3f70767c8b6f4fb04cfaef5c6136548",
          "tavernObservableHash": "sha256:378481dec35b52fbaaae5d62939df23e5f6e248b4dd5be2864d5da987fa3f23c"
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
          "sourceName": "[mvu_plot]合理性审查",
          "contentHash": "sha256:56db45419b10e14e809a100ea01d9627a5f38f4f6acd074d2b4776313cfe32f0",
          "tavernObservableHash": "sha256:946cfd9a4889071de545ecf26f0233d13fecda246a642a17115508be15deb085"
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
          "contentHash": "sha256:77c51d83742f9e2009b747b42bb970e0e3539e2da776a2f5642770cec35fecf7",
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
          "contentHash": "sha256:5fd7679018e8e110cb1e963f41715fd9f13b62454cc62dc1b15c3acdecc65141",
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
          "contentHash": "sha256:8b8aa7d474df747765768dced7bf62d757f2dfb9626a2eccbe3d20db7be9cff4",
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
          "contentHash": "sha256:f1336fc938634eb179cb689fd5ceea58198a830279c0963e77766dd96bd600c8",
          "tavernObservableHash": "sha256:79985cc5988456e1b7eb1d3521d7007a33ecb3df4bd9abba5edd7c5bac1676b9"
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
          "contentHash": "sha256:2349486b5f669449d01d85e32aa0c2a473e615d76f01f3e56cb07ee54dba1f03",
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
          "contentHash": "sha256:7ca5fef54944b55c7ea6ea5a71e409d2772ed96806a79aa98549500e3801a4bc",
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
          "sourceName": "[mvu_update]变量更新规则",
          "contentHash": "sha256:a4386ac63da8b6e0b0667c900d3026451ab18f8efb5075f747360aa8ff1fb99c",
          "tavernObservableHash": "sha256:3e9111a7e12625f627aaf9e41fef44bf2eab292ae87a56949d2696c11737722d"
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
          "contentHash": "sha256:552a7d5f6f53e2cfa21cacfc06eb365cbf71586e83cff8bd13e629a210b94e88",
          "tavernObservableHash": "sha256:801117277a313fdee45d7f03c633023e3afd844560ccca551d628debeb948846"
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
          "contentHash": "sha256:4138028367bc3ba70729b1c84401f0526743c575218bf635420e7af6548a8829",
          "tavernObservableHash": "sha256:16977e73a0135ca345eaa6b7eb85fd90e73e04036d85d436e51613b6e605a791"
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
          "contentHash": "sha256:a045ac801a074d90f3448642fae77b0518245002d6ef39a6df91900d6ed91cb8",
          "tavernObservableHash": "sha256:0faf40e9e199f4bf79303f7462853c91486e8426e93a9281e61a9f2ff68ec1a5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu_update_变量输出格式强调",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 230,
          "sourceName": "[mvu_update]变量输出格式强调",
          "contentHash": "sha256:3db6df94757fd2e3352eb330891b6d43f00e2a5a4df9b63b00b1fcd409a4c0a4",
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
          "contentHash": "sha256:f760ad6ccd35004bde34c03c24b672aee4c31049b514a5010def2bb1a8bf7f44",
          "tavernObservableHash": "sha256:121dbc8cc813f6f405a77c7cd2d346a284671e0c155789771296c35fae953624"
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
          "contentHash": "sha256:166c77edd5849b148bd48963fc57888679a1bb48c7f3c344f6c543b9a79264dc",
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
          "contentHash": "sha256:023a24d6366bb485a1b2d12cbdc6196acb7a2f269d0c350969579007d1cf124a",
          "tavernObservableHash": "sha256:2e95bf2b6761fbf4931a08504e2679edba9133edd516aaecc3112aa01d01f298"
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
          "contentHash": "sha256:abf522c13c399e6f98cc0c2a0cdcfd95e3eeb934bb39ed1d4e9c8ee932f40d95",
          "tavernObservableHash": "sha256:94f6bc60d41fdf630dc6de8774b330c9bcdd8f3b8f010029b3a244d6c6ca030f"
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
          "contentHash": "sha256:f4e0f08bd1f33bf8814a8b0ba2731afaf92d5dddc4e299da7c0cfa899b9ccc86",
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
          "contentHash": "sha256:d993cf20b49f039cc5311b3810763f17b651deaa413bcdebb8e5028295553a73",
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
          "contentHash": "sha256:7e7b7ed78bd2e7f687792bf6edf05544584141f882d53598658f47dbf36ca2da",
          "tavernObservableHash": "sha256:14ce8095046ad473fdf08c85f75457b23af195eb9ded0122334ef789d0756268"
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
          "contentHash": "sha256:4fc40e2e82e9904615fa634afc0d10cc56bc699a3078e22fbfc2de69c7f1f23a",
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
          "contentHash": "sha256:7d56c3ff54feb3662fec00bbd4d827ef5cd034e3f077e0f7ceb4ba8726e426d0",
          "tavernObservableHash": "sha256:8cc267710d733845d1b3f2d4b12e988c5c89b6e7ca5adbf83640891f461d3ef8"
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
          "contentHash": "sha256:1bcaf312f3ff4a6f952ba6f894756ed9669404e6d65e51a9d28af79d3f9b0d0c",
          "tavernObservableHash": "sha256:4a085e1d1396aeda72de753e7eb77c8ab872dc429460bdfc6587e73f100f6df4"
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
          "contentHash": "sha256:20a2090c5d80ae4108ecc7671d82930f29d0c316320ee6ce63d2a065c7450e17",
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
          "contentHash": "sha256:cb2592e750c0c74fb8be994df1728efa89ffd034aa484e93157992946c897b98",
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
          "contentHash": "sha256:9b73b6f639d42c2904c93c68f23bbbcc99fbcac10c1d49a7ca43558d2efa5b30",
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
          "contentHash": "sha256:c0311c4902077e500a63e10d5786f54fc3380af3862716ea26ed13f408cd8b89",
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
          "contentHash": "sha256:777ae1d860ec1535785ef56b5f2771b7715192e931d6df702e105044215e5088",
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
          "contentHash": "sha256:4c83d3538bed34568693ba71a010cfc4f48497b9d8246f281388e2d7d74c3fc5",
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
          "contentHash": "sha256:56ffed302a041a46d0287b25fd439bb4667d70f82355971bdccdc045bc68749f",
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
          "contentHash": "sha256:2a1cdc4c0f3a89e33789e0597c0483b43bb6b168628e6449b432d29e3eabd05e",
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
          "contentHash": "sha256:15522f99b76e2795654243cd477fe2c3aa78f803efee3ddd0087ee3bc4ffbee0",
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
          "contentHash": "sha256:472c24f0cdf2f0c521e1dfc6ea745b0cfbba526a586f951a9906b874b5844131",
          "tavernObservableHash": "sha256:bcd987c29b0dc3bbace0e34fe1c77105eac2ece44f751990f64e65341aab65fa"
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
          "contentHash": "sha256:bcce2a665f946e8420532f3514a86c132a48040bfcb5476ecb3fc982de6a5898",
          "tavernObservableHash": "sha256:11cdc8bd2ef905776dc39beb88e1273c0849a5c6afa6fca0cb611fe675763709"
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
          "contentHash": "sha256:f1c304cdfd5e842aaf376d69c5db181effddd1b53d3d487e3f6fabcc6f902026",
          "tavernObservableHash": "sha256:d8968473bbe7a93db6c93125706b9f1aa86f16a9fda2835841d3e8c2916985b1"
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
          "contentHash": "sha256:c1892c746104286fda22a35c878e78bbe0e732f0b087b3506d391f9b0dea402c",
          "tavernObservableHash": "sha256:b7acd201a75aec804305e9b4bbc14a0a79135f504881f79d1c741ae067637aa6"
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
          "contentHash": "sha256:a12782c77da6d258e0b202bf4e704cd88c4411b440f6681c1423c41dfb2a85f7",
          "tavernObservableHash": "sha256:1dfeddf75b0b599cd0873b273c63719c5a6229959726d24e7a01d3eb2a6691a6"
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
          "contentHash": "sha256:84981abfd9ff17b87595c0dbefc4bef065e5060ce2344b12be25ff0be2929662",
          "tavernObservableHash": "sha256:16760c85cb20bd813533e4c888b17c6ff5e2ca722587b195e11eed3ae60469e0"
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
          "contentHash": "sha256:17f0ee2fddc03e5c1cfd5102c9e20fa5cc5bb0cbdc1df46e5518c63ee2f20e19",
          "tavernObservableHash": "sha256:35991fec8635ce183dd2bba98ebc683d3cb68ac08d370d282ff1a1d4ca6f63e7"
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
          "contentHash": "sha256:1d48452cbfce95db4b44a019450fad53de628673fc03254a2702b4e9d8fc598b",
          "tavernObservableHash": "sha256:cafefc69eab3a77d377fae5e2c6cb9c477432f77373686001d9968cf206a28e8"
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
          "contentHash": "sha256:1d928cd2f781bf14c49af6633fd043581bca30522e18f0f19ef9232d144fda2f",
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
          "contentHash": "sha256:fd9b0d7f04debf884244bc1b770d8ff240daf56029c0902e2590fdf6cc249e84",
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
          "contentHash": "sha256:fe2ce712a3de2fb294dda78f577211167e2484303f74650f0f3f92542f620abb",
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
          "contentHash": "sha256:79f3fec57d6521fb88ca7c2ed9f5bf57e0b4faee5439badaac86953f9e972146",
          "tavernObservableHash": "sha256:05fd8eda735ddf7f5b94542f8528eac6af881d475ea15a2652d3d966959516b0"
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
          "contentHash": "sha256:402938be731cd78fc7a742801bfbd1824a8bd5fcb0388851186dc14789fb21dc",
          "tavernObservableHash": "sha256:7000e9e9cbc5c0c5c69d585a30a896cf0689a2a01f0ea3c9b0262206983b0b0a"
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
          "contentHash": "sha256:e3453079d7ccb3bd5a5208f77077dd68fc360172c10b2a2f86de9b569794e3c4",
          "tavernObservableHash": "sha256:81f3f97cbd28894b12932c637549cefa5fdcf68d1e430960105916e1fad25d6a"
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
          "contentHash": "sha256:ab351765db5457fa944dcf2197f22b8144d165eb8501c856448cfaf3ce231625",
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
          "contentHash": "sha256:b3202f2975eb6d23b7689241899ceaa616d23d24f75a2591480efe7ff250b6e3",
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
          "contentHash": "sha256:cd6ae912c8184195c7fb9613e810167ec1d03a35fd6a6086d99cfb6b83fec44a",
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
          "contentHash": "sha256:aeaa1e5c4753d55aa8c312b53e475afc4ead6b7444ffd7e15569e9238a929612",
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
          "contentHash": "sha256:18a973f9ee2e2c704e196138ae523ef84dd706dd55dd3674d595705138729299",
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
          "contentHash": "sha256:5635df8d56e6008b42ff497be9eb9ef6ceeab9aa4817a2141fd0326dd1460ed0",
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
          "contentHash": "sha256:98d22619be46d0c1243e747406f85dd63d9a69a3076471eb9420317d333b6fd1",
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
          "contentHash": "sha256:c843a13699ded9d6e58d6a72fc073f0107538f375877ddc810269c6e84ee5c88",
          "tavernObservableHash": "sha256:276c4ba843242ab7a8b3f4544839cbdf8b93ae572b923eab1e51b19a29a9e6c4"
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
          "contentHash": "sha256:4f3f05ad906ba2127cd495682b6055e5078186b18a5549acc0cc5f941686fd93",
          "tavernObservableHash": "sha256:d3c5b388b126515988050b86af7ca60f7f291546c98a1afdbc2a873b598aebc9"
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
          "contentHash": "sha256:3444f69bcaf9ae26c89361eed4623c18b0a494ba2311fcda85074bbcdfaf9c82",
          "tavernObservableHash": "sha256:98e84c5b7943539f67af8d1e26b9105d4d68691d4f5cccb4ed0e4cde62284bc0"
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
          "contentHash": "sha256:94790c8d510e0fd79b6ee05e56e4a1a643d10a179d69db6b05fafc7995f658ec",
          "tavernObservableHash": "sha256:2f437d8476717952ae907a058984db596fae15e785f7a35c7481c0c903a48c2a"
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
          "contentHash": "sha256:3e70737bfc0285d303ab4d2b2af1b776a2dea35009bcd6c4b3e07d98511d375c",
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
          "contentHash": "sha256:3be81cfee499101ac9333dd74bc4f908ac24ef53cf8775f1c6f57495a7ec6733",
          "tavernObservableHash": "sha256:751d7808f41ef522f155bf64bf0a6898a761c68a2d9c95086366a7be0d9f2671"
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
          "contentHash": "sha256:62e576e39d07718ef542b74d42a98a13e497b28cb4507b8815770be31091ca04",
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
          "contentHash": "sha256:597df5e5ccd32b3fbb6988f6086932228b14fb4e4ced5beaa45d3b3366ab437e",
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
          "contentHash": "sha256:8ff22330860777de5f516b171fc28b38d199e28661124d59b60ae6349df6a704",
          "tavernObservableHash": "sha256:5a785354cc45761da9f02cf02ceac626cb3203d366853a3cc8ef849a214a2ffb"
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
          "contentHash": "sha256:65a30bdbcc9117354156b011f8dacfa2b5b72e8a5ae373a520887d0eb719ea54",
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
          "contentHash": "sha256:96b8cf0036fa11000bd322db143671bbdba816461d23948002a6c51f48a32c13",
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
          "contentHash": "sha256:0c6fa0d89db57626fd6be7b9ee06d5727c041f344b9847926a7f5254aea2fd05",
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
          "contentHash": "sha256:69a3a77c3ed417703c04c35b69bcbbae544cdaaa94c65f9e484a597fe5e4815e",
          "tavernObservableHash": "sha256:b421d3ef433fdc1e933a516bdda8bcd06cb9331488eed9ca21b68503ebd92aaf"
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
          "contentHash": "sha256:0ecc5579a4f5af0a45047649a5f14880da9452c43d6397fb77a492145349dab7",
          "tavernObservableHash": "sha256:7656c1864c74b3cfb7b64a6a59d59bf19154a5a3a879abf36a7a1a71521dfe1e"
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
          "contentHash": "sha256:ed3462970f5b227eeea6fe400b5c0259acb2dc2065891a1744085bab25a64d07",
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
          "contentHash": "sha256:6081147bba462d56e1ce9e6e65f8f4381281e471e2da7ae01726768707ca5705",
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
          "contentHash": "sha256:1bf48091cfd0125c9df156ebdf86240890c21820c6daee483d52deb951610afe",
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
          "contentHash": "sha256:cee80103197f6f9b28cf87291cc7b462ed8758ea3dc5cda76427f58fe5051432",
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
          "contentHash": "sha256:2c09934bf0ef88dbc8fc70c1544aa6644135b9502638c2646559e054d78feeaf",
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
          "sourceName": "[mvu_plot]玄天界动态人物相遇",
          "contentHash": "sha256:17be98017d08679f8c7c7dcebf02285a6a1a96587e2952eeb70e1f3e66ea1398",
          "tavernObservableHash": "sha256:7d0d5ed2819dadaa12d16ba17174c18919bfffcf4d2dc9af8b648127b6b67536"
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
          "sourceName": "[mvu_plot]仙界动态人物相遇",
          "contentHash": "sha256:ad5835a1f28b68c797bd58fdd6ee14478a5e503099afc8f835adb09e57842303",
          "tavernObservableHash": "sha256:aec823a03f0a4a25b126854e31a99342c4d818ae0bbe7ada0e12dfdfee2053fc"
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
          "contentHash": "sha256:acc74690e65cc8eeeaed67958716e5654fb7b762c8ffb8071435bee553c012bd",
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
          "contentHash": "sha256:21b7560d796b5db953017005aea48ef1baa5d2ceea3bc30bc2070f83759c68d0",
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
          "contentHash": "sha256:c9f8a2f8d4fdfb5428f3170fd9c8abc28abec2db76ad90f9d805739d9ab3dd4b",
          "tavernObservableHash": "sha256:eb7a04a6560441c8fc051484ee9a61310e0ac636b3334a37aebdcbd0916d33c4"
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
          "contentHash": "sha256:0d8867ae68b210f4541372116afc4ba8d05d1929dc2fe8925c95b4a6d3a991d4",
          "tavernObservableHash": "sha256:e289c11d9ad9e6b82fb978377e4b68d094d8b5f446c946215a682a9f112770f2"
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
          "contentHash": "sha256:552ab8b5cb9f38ef50a80c17cf98a4a5ea7b06bb518e5cd40e3262ec6279187f",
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
          "contentHash": "sha256:3659382b2c0f70feda36a7c560ef76fca5a9115ebe1b14f8acf6d1f38be0436d",
          "tavernObservableHash": "sha256:1aa82b46be95674e63196f6de0e80a38376ef846e3610101d33b1a58bb094ffb"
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
          "contentHash": "sha256:2f3720f590e7d1f38761bead9086a049ba7669db1be68f1c6b4909682ea28ad1",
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
          "contentHash": "sha256:40a679f0515152b2dfa75503be6447c02e7371827442289b42bfbfc80318aac8",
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
          "contentHash": "sha256:21a29958948d622c43371e3941ad7427756645112b10aaf632a789839b4e20fa",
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
          "contentHash": "sha256:fce45811155a49138391afd34b045d31e807b42e42382411b7c149faa6c40200",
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
          "contentHash": "sha256:758943f7e4e9444e2da42afc16861a66985b32d85e998d51e8baf061232ada39",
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
          "contentHash": "sha256:2b531d51b5ddaf4dab9d1379ba4cfe26b649d33ea5cf2c7c11c5c613fd8bfa11",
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
          "contentHash": "sha256:0d60e102d9643e43c64e659b7a16ed526310e49c181755dcd5a3fbea92b7050f",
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
          "contentHash": "sha256:38a829453924c4cd0074fbe322a3204a7e4238784af3008dc766c26c1fb0fcfc",
          "tavernObservableHash": "sha256:37113c99fd37ca3712151fa28f78828f17a1f98b22ee94f757e64105d76fb660"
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
          "contentHash": "sha256:f7a24f39d5a268cd738e548f2fcd3d58c32ec7893ed288e4c04fe69d0b9e034a",
          "tavernObservableHash": "sha256:a86defb982a218592886bbd4ab4e5e0669cd0ffb59522cc05fbe395031115dbf"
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
          "contentHash": "sha256:7609cbcf014b321f5c6398d43fc1a6da2fe76483ba1cf69f95f8233920fe1ef4",
          "tavernObservableHash": "sha256:2118a85fcfc08883fa7b582b0b560a5b042d21fca0155ba0d35887178c77e515"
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
          "contentHash": "sha256:3389ed625bf0db2960898c49e4d5d9c396fcba6164594f30c020c6e6728d9c4b",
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
          "contentHash": "sha256:60492d08ffd4be6c521076496ea3005acc444b3d0eda67f4660684c3adf33c1c",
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
          "contentHash": "sha256:96ee467ebb4fe866ee49ee6b4a5b7953161a7a91ac74af008e036c9319d6638e",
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
          "contentHash": "sha256:87efaa2c16e042a674c9d3383ce44a1b0a28dca3649a74168db0b53daf10d5ee",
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
          "contentHash": "sha256:17d29150d3c9ab641ecf9032a9710a7731e5d9464e68b43c4447252db920d819",
          "tavernObservableHash": "sha256:92a2af34992c0081a0cb008ba7334697ec1fb36d44ebffdd615516a80c970fcd"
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
          "contentHash": "sha256:9f4de36b6d02dcdbaeda6a37231779e454eb65400061c324789861b54f2e581f",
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
          "contentHash": "sha256:824a023e459150666329942a0302b2a0dc32ee2eb52dd960d86eabb2c073bc88",
          "tavernObservableHash": "sha256:3e139fb4319f6b260e78f6259c484b29646c46c4469bb2c0ca96fce9bfa3d452"
        }
      },
      {
        "entryId": "daoyuan.worldbook.古宝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 307,
          "sourceName": "古宝",
          "contentHash": "sha256:eea9aff20828fd84caec727072fb14473d53d671cc660f7cd9d522790a1e4b40",
          "tavernObservableHash": "sha256:286e2e60c9c7690b0fab144b26e0b7616140578c311396322f376c1ebc5e016f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.通天灵宝_仿制灵宝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 308,
          "sourceName": "通天灵宝/仿制灵宝",
          "contentHash": "sha256:926856fe710508edc8b9e3ddaf59f3e09a0df1b10f911564c2270614b88b87da",
          "tavernObservableHash": "sha256:bd407dc268d5f9d689d5221d687e2a2e3bdcbdcffe696326f9c1ff3f28073e08"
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
          "contentHash": "sha256:157c7d0c2821adf7be2b2b9304c56e47795d08bef667cae9257bd650f96cb463",
          "tavernObservableHash": "sha256:7be2b67bcd59aa7b999be6f41b7ff84962cec3753e42118f74220223ea04048f"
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
          "contentHash": "sha256:1b8963982f7e764a353a9b70f540f8371170be1e3e2f141cf0b0148e4e82c76c",
          "tavernObservableHash": "sha256:10c4a1c365ec554ad81f271e87043c12027f454aa3a55d6df0b087fc8484eb61"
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
          "contentHash": "sha256:1a01b9543e43b8141ebdd735f9d21014a689627bf79769a33301f6dec34ee5b8",
          "tavernObservableHash": "sha256:9047b4647acdeb642929b5150fd2caa9dc422a60925778d8680395c825b8d873"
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
          "contentHash": "sha256:35f53b1d7bf82936397d824ef23e1037e55ef81cdadae652ab7485dd1ab522d4",
          "tavernObservableHash": "sha256:55ecea6cda9ed590baf1781eaff4245e6e9e56a5eb7d250ddaf6cac9d5dedef8"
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
          "contentHash": "sha256:a118dd64145272609f2b40da6c52551db028477483154a7a8b036e9e0913a245",
          "tavernObservableHash": "sha256:9af996c586d0e995a70ab9298a2661d968e62bf189f2f4f67821cc28f7ef1c06"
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
          "contentHash": "sha256:babfb73ecc4324d39a51e01c91dfffc5cdd7f1caa629143409ef586342cf6945",
          "tavernObservableHash": "sha256:d1f403e92f1670495bad7d4fe9a981bcd24d7e25d045e4d0d1b23c6679e60004"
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
          "contentHash": "sha256:9e50313130f931a66be6b3d64022e122abd37f6da1f15c0623d0c75a4fb5566b",
          "tavernObservableHash": "sha256:912e8b6ba70fd1151331527cc6018e10c3b4151d3ae0444a34c5cae0e57f7559"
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
          "contentHash": "sha256:5ffb01c0aef67243ad4621f386e79da7797eccc3ea5f417be7b63580ea0a894a",
          "tavernObservableHash": "sha256:49cb1072e54473aa3bd3efc6d23b438a349bd32ef96dc4a24e63fd5583ba51e9"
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
          "contentHash": "sha256:656bafec68787ae5fe5b9f25ba4a5997f5014bdf498a090677db020c2e544220",
          "tavernObservableHash": "sha256:bc7f10565b53302eaff10925701fd33f02044db1c8a4c4f75ad5245cbfeed9ce"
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
          "contentHash": "sha256:fa2b41203b83e449e73c573044b633a2941d36aafed61a052cad14864e6e457a",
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
          "contentHash": "sha256:364d13fd8e454c23a092511f7b7913c96b29ae711c99877e82ade33d07bdd367",
          "tavernObservableHash": "sha256:06feb4da34f2458dfcbf99bbbdc14d24c0a96d97b0e023933f18c3cab82eb59d"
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
          "contentHash": "sha256:61940cfacce64703d45d2a26517537f60a8684569c8cca162bd0a21b27b23176",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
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
          "contentHash": "sha256:40af83fafdf82d5e9e0c1c3cc748c4e496a9355e3aba89a16938810de95df6dc",
          "tavernObservableHash": "sha256:e540d8084b0d81c9169ccff1f5eff4f01eeaaa9d0a6b580b32bfc2d6592c73ea"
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
          "contentHash": "sha256:f3c973213873523c3738ba34250c14ab70ddb7ed4ec91805fce5d1a4c9e8e575",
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
          "contentHash": "sha256:b37030f76d80f435b9101c4dd3f431ba3dca61787a695805b86725006395bd1c",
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
          "contentHash": "sha256:28319ec2e21ee0cb60857d7056987d38fd43d7d65187393f95f7bfd4c8170377",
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
          "contentHash": "sha256:a113f2b5a4a238b092c1868f9232e0d73692df1a88b64d00492e13c8a2fd9329",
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
          "contentHash": "sha256:bcc244b6b8c7aa2bd39d23e2b57da2aa94346234d5b586d5a56723efb87da690",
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
          "contentHash": "sha256:4d94b42505078a50e1cdd73e957400635d48332ad6ca97a8df6ed0cccf181411",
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
          "contentHash": "sha256:b8285c710e30bdf45cc1967dd6496f6881d8e4321bb67e2ee46bd6b1a321e164",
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
          "contentHash": "sha256:b6b71ee84ee9712bf27c732f5851388f92428fc01b69121c6a77c9d03105fc81",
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
          "contentHash": "sha256:ec2b2461b4bc5af5897f24739bfc1f0976ffc78803eae337955050cebf60fceb",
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
          "contentHash": "sha256:73cef52f6db44427cf9732b79fd959715b52d6abca06fb2a24d4986efab460a9",
          "tavernObservableHash": "sha256:93d5ffcc43e98e48c1651cb24b0064603ce16bbdb38c98c79ecee043825a33e2"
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
          "contentHash": "sha256:fd3c049aab3c44f2a22ffb74f7a6aa259cc9b03b146bef8c9646918245968025",
          "tavernObservableHash": "sha256:5a669701ea89f300ef3ea4662e088f4c753fc4522221c0e582f66971dcb230aa"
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
          "contentHash": "sha256:64ea2b4c042c86a5f3a4c303f1d10c614a2356f9b2a4031324f0afb8ed05ca72",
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
          "contentHash": "sha256:666a6736ce2d666cef6217a8d6b03cd5a80464e74534c330288961db7e5fa7b5",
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
          "contentHash": "sha256:9e4fa46b4617bf963a251b1851b135da742a33fe7be1a7bb811bb8746608aae7",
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
          "contentHash": "sha256:4bbd63ac511cf492d3c15668eaa0600073d5320a5e5461fe2ddab53ec1534487",
          "tavernObservableHash": "sha256:ed7cfd4603bf389941058720c153b629ab8699bb1e3541e8aa49269c5aa5a737"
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
          "contentHash": "sha256:e1b488cce42ec13cb2c90583425a435897a88fa3884e539453d3a734d71a62d9",
          "tavernObservableHash": "sha256:2349760d23ec79c8d3fc2d627d9c07c13dc325996397b913b993c30966f11730"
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
          "contentHash": "sha256:eda96d2fef9335b74f9a06ce2dbce699fd267b57fae62ca6aba9f26c8b7b1beb",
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
          "sourceName": "[mvu_plot]天道战斗审查",
          "contentHash": "sha256:4c030462a15896bfc9f9663ea1e7559b3f7456598c8aa991f5651511ccbce538",
          "tavernObservableHash": "sha256:65792e77b08d1481bdb3015483ab0879dcc05d6636ceee808c2a60bbc322f5c1"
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
          "contentHash": "sha256:61161538f29951c70ef84e836a079a4a8e3ab14ab4c7daaa488128d6e217eb27",
          "tavernObservableHash": "sha256:6cc030f71b781b8296c1e0714b3caf29a0ea5fb14622754b8b750d503d2addd6"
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
          "contentHash": "sha256:058373f6ff3bcf90ebe59a4999bb68d3e84143999049513e11d230ae3d4e176f",
          "tavernObservableHash": "sha256:cbb71b8540d99e8254ecf74c4d092beedbb9c3ce27d5cc47ccbeea2281c171ca"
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
          "contentHash": "sha256:c9938ca602b70f6176a7f3d6f8d63ccbb4a72a5ad5f0bf32021c21489d4b25f0",
          "tavernObservableHash": "sha256:07692f4103ff2abb8aa6a2ee2767adb2145a6e249ac3f2172bcdb59fc37ad71f"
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
          "contentHash": "sha256:37685b402a8ac7f90987312e290f8a63b25748f3c39d726677cd38baebf60c35",
          "tavernObservableHash": "sha256:3323368c1ba63f5f82ffa3075646cb5a627adc30738673c91fcf989a03d96615"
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
          "contentHash": "sha256:78c272810936f59e916702b16088c4060866672c4fbce35e7e9956ab76f2c89f",
          "tavernObservableHash": "sha256:0906708a5ee5269fb0c2bd1c69c944616e1788e228fb2194457c53a3a30efe05"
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
          "contentHash": "sha256:9837aa396730541bffd0e1f51814df968df79c774f799bb8712c417647a386ac",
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
          "contentHash": "sha256:a11684f4a325001d636a2d9118fc5633636a714cfd40f14fd1c3f9affb051e8b",
          "tavernObservableHash": "sha256:ba98823eefdf37c018eb624381c7c275d4ffce681400894ea0a2b693fe046f0e"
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
          "contentHash": "sha256:c04bf4ea8725112d810f63a02c5276ede4f988d88f41a121d09c10300f74cab8",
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
          "contentHash": "sha256:2d95f559451f20ba2dcf124f0413b80af1d32752dabb5c8be772f825287fa8d8",
          "tavernObservableHash": "sha256:6f3a94bdd53d6c06737d3f32a2337c4c6f5266f375a004878c325095d93a0690"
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
          "contentHash": "sha256:627c2e889b9863b7e28fcb6749ade9fd196f5e9984e16f0a432d70412c379565",
          "tavernObservableHash": "sha256:d0e8883e798c71253a19b180835e8f410224b462741f5edf90ac386dcf002fb3"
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
          "contentHash": "sha256:dce94678b24599d45bbd517a932c31575c213498168878c666a5a105fcba861b",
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
          "contentHash": "sha256:6288a3de4cb80871044a4eb7d78e00f81c07ce32ff6df1e67efa5bf2d7295d41",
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
          "contentHash": "sha256:ae0963a473aedb82b72cc550fe1df1c94f9bfee0dca5f2c62f0620b3c042e971",
          "tavernObservableHash": "sha256:123227c3a232841c3d7b9b0b17daf85c0a771f6fede538697b5cc4ce4dc67ad9"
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
          "contentHash": "sha256:1f013a95fc9eaa35f829695caf0b6b72f155bcaa9c9525780bf5eafe02df188e",
          "tavernObservableHash": "sha256:c68ce3677bd0011f7a1342ace8b48379fd0250531fb90bcb1060dc90e410a3f5"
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
          "contentHash": "sha256:a0259cbbf7b01e3c18561a40c4836ced02b9889309c58d737114cf68a6a7bb70",
          "tavernObservableHash": "sha256:ae2d249927f81a29003d341836ae5e5dbd4f9fa0a08f5775d7bc468f93eaef1d"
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
          "contentHash": "sha256:7721ae2ab7738420a7fa5b432c86289ed2876420d374f3667cc91a514c95bdfb",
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
          "contentHash": "sha256:1a355ea0b3e85fa73f165feee785d4c6b45d69bdee6d4772db8fdbd5dd7666ec",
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
          "contentHash": "sha256:80383c2c71b659184f7240a1cf8c6b229f1ca1537d91685f8249a1eb4428ee44",
          "tavernObservableHash": "sha256:de69b1c970f0099df515332a585e2865eb9edffda24db1c30f3b04cc2a8c070d"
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
          "contentHash": "sha256:181d4f187399e97cde99b3ea7906f96c55d3d58ab1c4cbd76add54e180d3b722",
          "tavernObservableHash": "sha256:b4a91d6bbcb286e9f910ae4a4c4767b0b684112cd0ae3dd5266d1f263a9c3a5e"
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
          "contentHash": "sha256:dc30a2767ad78a0dad943b2b12c1e003647d6660926aad0e5b8bb7568814f8c9",
          "tavernObservableHash": "sha256:46fcf3d811dac6c41c6d2b0dc0575acaf337629bbf8c0724ea11e49a5ce7b952"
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
          "contentHash": "sha256:bd952a8540b92bf437e142011f0d8259c8fa189097247028aa76c69210a1cbe6",
          "tavernObservableHash": "sha256:7a6c15e71a66ed79dfa46cc72875b707b21566c9e44ff7c90f8ec92d720541b7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.先天灵宝",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 356,
          "sourceName": "先天灵宝",
          "contentHash": "sha256:cede905e17dce25179dfda1f02928bf583021721f2c85f79d0b78f86af7b2ff6",
          "tavernObservableHash": "sha256:82170708a277f30a85e62a468ed12c602d1ca1652f8a0a09715e9d96f5649a83"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙器胚子与伪仙器",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 357,
          "sourceName": "仙器胚子与伪仙器",
          "contentHash": "sha256:39e127ea60d4e0ca26d34e39b88cddf933e4cdce7bd250603a65fc2ae2bec6e2",
          "tavernObservableHash": "sha256:a75679a70d653bbdbece04e40594cc7f14391772ee6a11eeaa4a6b951fefd69d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙器",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 358,
          "sourceName": "仙器",
          "contentHash": "sha256:2a11acad9f4a40352f33c91794bb2f5f7fa617fef78b0cc7f75c3bbc478be339",
          "tavernObservableHash": "sha256:fc28536beef1d862454e7a91469649d2b14121a5a0a58ea94498f538d10c3bac"
        }
      },
      {
        "entryId": "daoyuan.worldbook.法衣与护身防具",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 359,
          "sourceName": "法衣与护身防具",
          "contentHash": "sha256:abce1059b73cdffcb864c03a06273d84eab45d188ec41cb41ce2756ff896a39d",
          "tavernObservableHash": "sha256:099407a00c8841cebb3df2bf2e02b6a0333bfb195ad3ca8e2aa0611a9638d3b7"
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
          "contentHash": "sha256:78ef2b7f1295b4f75d6432b9fefdc90cfa69f2b7f9e3537b9c7e07c9b505e5e3",
          "tavernObservableHash": "sha256:fa7bb0597c82b7f54a0820a00dacb3a3095e1c51a01c7d389e9d0b7b5826a1d2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.储物器具",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 360,
          "sourceName": "储物器具",
          "contentHash": "sha256:e32010db2832346a5382a39da6febf06337761a42387379460cd0fd991709ef3",
          "tavernObservableHash": "sha256:d5b88c010a44d92d7c7e4bc17a81e4d2781b0a30be0702a48b5f532a600364ee"
        }
      },
      {
        "entryId": "daoyuan.worldbook.遁行与代步器具",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 361,
          "sourceName": "遁行与代步器具",
          "contentHash": "sha256:cfdc9de6fb11f5e65230842e087239d8d369835aa07165105bc9a9902ec72657",
          "tavernObservableHash": "sha256:c3e6da29e323a754c83fe2cfc179476b82c72f370798ff12b5749aad100d73f2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.符箓与阵盘",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 362,
          "sourceName": "符箓与阵盘",
          "contentHash": "sha256:2b6f15edfbe06eae7af35c4c98487667007576528291daaa9a5e508eba94e0d4",
          "tavernObservableHash": "sha256:faecae3ce804ed2ab7afff5e71a42a3a799308f7975c7e6996f45f8de19bf92e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玉简与日常灵器",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 363,
          "sourceName": "玉简与日常灵器",
          "contentHash": "sha256:fc52accca82ee7fe9d45f31d1a91dfcee62879afde5b16dc81190e31411a1bbb",
          "tavernObservableHash": "sha256:771003a4223c771d9a83f9b5863cb53b285eb1024646e7e303855375d65c1425"
        }
      },
      {
        "entryId": "daoyuan.worldbook.炼制与御兽器具",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 364,
          "sourceName": "炼制与御兽器具",
          "contentHash": "sha256:5ee7789c92f112533be34941439b11a94618ea1339ba717be0e701e2cb6e28fe",
          "tavernObservableHash": "sha256:2facb1859a165c1128780f391c429d438c4327be2cf9954e5e073e3e4f2c1233"
        }
      },
      {
        "entryId": "daoyuan.worldbook.物价基准锚定表",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 365,
          "sourceName": "物价基准锚定表",
          "contentHash": "sha256:9b735e4dac54daaddf8352cb47d69148958f62e966b963e7a93274286aa7b622",
          "tavernObservableHash": "sha256:211b0206b1b49abc215a151763c8b992419e30aaf273255a5e076c23745bc325"
        }
      },
      {
        "entryId": "daoyuan.worldbook.商铺交易与经济暗面",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 366,
          "sourceName": "商铺交易与经济暗面",
          "contentHash": "sha256:e2c50ab3d5ab0de3ee26f8214402956e052797d246bd07c7ff83b4eea268a1b4",
          "tavernObservableHash": "sha256:58cac7676e0d2b3025b43bd467652c271c86cf9c273fb771e2102c081518dbc7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.渡劫期",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 367,
          "sourceName": "渡劫期",
          "contentHash": "sha256:7f8122c82f9da3518276a4bb927d2cc1ae00856ca17f3c51b4d87f6427a0154f",
          "tavernObservableHash": "sha256:acf003dccf059cac93f1a175bd5a1390374abcab16e9c94ce53b09d67f6eed65"
        }
      },
      {
        "entryId": "daoyuan.worldbook.困难模式_标准",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 368,
          "sourceName": "困难模式",
          "contentHash": "sha256:03df7bbcc3d53d7a414d95459c7f97e6e5c5902056255d7fa85cbd865cf2a03e",
          "tavernObservableHash": "sha256:aeb557430d346206c155ed05cd15523c065ae3f904fd11ea065d10a74efb7265"
        }
      },
      {
        "entryId": "daoyuan.worldbook.宗门与势力遇袭响应",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 369,
          "sourceName": "宗门与势力遇袭响应",
          "contentHash": "sha256:9860e8b6a4cdd2f463a3fd7c3a4d125df75bbed68e4760c678281103d459d2c3",
          "tavernObservableHash": "sha256:67965063d069415d3c9f977e577be4ad2f9c1a101b7b503c7f43693c30c215c2"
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
          "contentHash": "sha256:8d773fe796c60acf7fe3bda8796bd1852e51b715d320e081672f201322aecf86",
          "tavernObservableHash": "sha256:78ce858d3b34244e0bd397d83925346e89e21cf63da33e3621a9f33f77a54230"
        }
      },
      {
        "entryId": "daoyuan.worldbook.气运主动触发与系统演出",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 370,
          "sourceName": "气运主动触发与系统演出",
          "contentHash": "sha256:5eea489728c46fd5242e93c8ef7984f46a121c80803e856afb6e2c2084669c68",
          "tavernObservableHash": "sha256:aa1e7777d555d24a549a1e3fb641030b5e2bc28de49f28771c717afd04c320eb"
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
          "contentHash": "sha256:79c0dfcad9bd6268c2e6aa6fb09f505e29a4f9b6937dd454c501cd5145b7ccf5",
          "tavernObservableHash": "sha256:a523b5c6a7878e2a413fc8d4178656c9693dc469baa01c87c2a21e09ff62c159"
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
          "contentHash": "sha256:aac5f1861b102241e66639ed33712eaff96f088284697896e1aa847f1bfe4fea",
          "tavernObservableHash": "sha256:1f5e911b9a0f095b30c39fd47faa78b3fd78ec0e5d985dd029a556960b6badda"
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
          "contentHash": "sha256:2b9e004d42d13230bacc6be22a57c0b90c05977a5839708bdffb5c0d212f7d7f",
          "tavernObservableHash": "sha256:ea364a043ec14effb9caf4f1d92e9ff97abda404b9a91590055a0e0577fae13a"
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
          "contentHash": "sha256:6a756be0b7968bfce1de4937ea83e47bf1c9fb8137cd7db3831798d39de3f7cc",
          "tavernObservableHash": "sha256:bb0045c9ab78b8cc549b89e04b030c5ba59a3973dd33bb8ba73440fec15b0b07"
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
          "contentHash": "sha256:afbf3b941b1f0604f4cf23dd4ada2159c09d9d9e0cc7873773e0e79e2434c6a8",
          "tavernObservableHash": "sha256:acf527dc895b882b492d833e0901e27c3217b15b1674ab5bac1e996de5842b86"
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
          "contentHash": "sha256:20470fe243e4c389cb54e29666220e476652aec1e17a659cf98f98ee1807bd77",
          "tavernObservableHash": "sha256:eaff3e3d03c07c91aff15fa23d8502390060067416e530e0a07a24139c6d822b"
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
          "contentHash": "sha256:cae2342cabd01f4affafcaa171e2d7becb5e3f2bc33874f9eb46c7000a7a9cf1",
          "tavernObservableHash": "sha256:8e9b1beba5fb7c6065b026db1fb4c6d99193be25083746ccd6f79a312c98ec2b"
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
          "contentHash": "sha256:a2ec0c2dc3dd026aafff95f488d2e0b7958415b440d588ae51d296310ce4edf5",
          "tavernObservableHash": "sha256:ce045c3117e59ff33e730902738436d6d4a456c8a0e6ba3beea46c0837477ee6"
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
          "contentHash": "sha256:562dc4300af0ae3851987f437d484c106200ae73e022a46028ace1f5a65e4e96",
          "tavernObservableHash": "sha256:fb60960dc7ebdbe6dcda36ae21ac13da3d1702bea28286323d57f9fc5a8b02ce"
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
          "contentHash": "sha256:91009c4f04320fb483474bbb44af5056da9d099941ee72b04e31611ef35a4e19",
          "tavernObservableHash": "sha256:214ca477f4d5d9dbfd5474c852b440f320885d1f8b422f52dd175daeb227e1dd"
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
          "contentHash": "sha256:67f535c7170b5bd2294a19ddd8f3c5caa69a3f5a7b29f8f11a5c866291622f4a",
          "tavernObservableHash": "sha256:dfca3e92ae06ef649d27060f93f1acd9f44658463186306fed3f468adf247c0b"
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
          "contentHash": "sha256:269845167bd593d9b8a92766ba1085f1dd60d3e20108f7ee143d1ca7a4a87436",
          "tavernObservableHash": "sha256:60e482b2fd731aa52f75c46efbf3ba58f64c2724577c585d20d07aeadfa85297"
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
          "contentHash": "sha256:6ce8ccd3e9fcfa3700a0a8f3a112b3f64876a66e0927893a98056c7eb1b1d0d7",
          "tavernObservableHash": "sha256:9fec30e48e992f807b73519a1c9b5cc6ed771f6729b1a59e3c60d4cbbffa7f7a"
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
          "contentHash": "sha256:c1bd8948c19c70758dbb7a772ba2c4c931923b31222e91ae40c753cdabfc3f89",
          "tavernObservableHash": "sha256:9b6bd6c404c6157f23727261a478fa0696a3eaafa83a1c6351413b9e5dfb2dce"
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
          "contentHash": "sha256:060bfe5b94cdb2d25886ee030e843c424c773111d9509a10a254b8358a2da6ce",
          "tavernObservableHash": "sha256:6ae85991fbdd291e30f882aff7c3351fc9114b5341f3f21d5d2e9fef87c37ce2"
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
          "contentHash": "sha256:41f6c49a276b5746abc13f17d0ba1cbe0fc7f4470a1e156691d9475e656db5a8",
          "tavernObservableHash": "sha256:2335298bf8c0da7ff188a805d0832cb76abd1541f1591411dd0649a5ea8d562f"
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
          "contentHash": "sha256:951282b994e44c98043391d612435d23777de76263c5a6de8f9e98bef955bdff",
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
          "contentHash": "sha256:db2be381ebf09cfa14e12a96f0b1f2abe02d0f0f7dbfb7d1b217e1d17a6e37c0",
          "tavernObservableHash": "sha256:7a0ea3c5833555ce213a3660e49915695429475576fcc2eceedaa09afb03441f"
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
          "contentHash": "sha256:9e3ef72dee1bed81b040903b9538dca92824d464b1fcd1b51ffce14c6e2d065f",
          "tavernObservableHash": "sha256:d9f5450d8af4e96c550e555e68a23ca4020e8b7148e00bf27c82d558cdc8da73"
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
          "contentHash": "sha256:3c5c3acc7f0fe8e13f05e2e3e962da499e64bdf4dd24a8060913259e2eada7ce",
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
          "contentHash": "sha256:bedb63d08f28ccd3b2c04db5ba3f3975911bbda4940a20c01a920f449eba9f26",
          "tavernObservableHash": "sha256:2490e552789f0a9c8b967f46a501796efa4aa87ba6bc9060b0fb28b16b0f9ee5"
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
          "contentHash": "sha256:cc60965c9be728a5f15d59bc71346d19930d971ec878d09ecf0739794478b62c",
          "tavernObservableHash": "sha256:513cf585d7fac9a58c20ee713e190b177cbd2ea3cd6a247c4b78f0fffdff0c0e"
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
          "contentHash": "sha256:ff070a46ee1c34c88e95a65ad3f392b76eaa9766ef2a48a78770263bd3ac1f5d",
          "tavernObservableHash": "sha256:7dfb06c307d2341abe7ddcc8a5b0bf2b03e418ed983c75077469c3386e08a156"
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
          "contentHash": "sha256:052ce80bd31a04c3f93bb9967706e81f1129ed0c61ed5f5dde4b9c5de63810fa",
          "tavernObservableHash": "sha256:7c42df91a1b6f409d1740cc1dd0fe7b1dc45ae66e16ed4a8377fbf0ca19288a1"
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
          "contentHash": "sha256:75114dc55036220cf90e039b2cb2fa6b0371c28369438605c59cbff4a67d646f",
          "tavernObservableHash": "sha256:af083ebf3746e82b1f41b94f6c2fa5f516ebbca3267559e02c5e5f5bc069b1cd"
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
          "contentHash": "sha256:391d02bc966c0ceca8f03950bcb549bde823c95436b7997227f1eb8f2c813f92",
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
          "contentHash": "sha256:2d4bfcd331471abf92826c27d90d1b279a82cba95617dbfd7267635973ae16f5",
          "tavernObservableHash": "sha256:d77b6e896f7a235789a4f73568044996e11a0340567123c6cd867c56a1e7468f"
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
          "contentHash": "sha256:ba59a5e4938f82727f1046daf862f54d6fa2a18c73e3a4edefe5e41d54eeba11",
          "tavernObservableHash": "sha256:b99504df972e734587712fafe21faaac40f6c0a2c5a72e8c8981b69f7ffe5f0b"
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
          "contentHash": "sha256:d7c9ae8adad4215eec853a9f1725b3b3d177bcc52593c3ec6100db8c2446732a",
          "tavernObservableHash": "sha256:98183264c82f057bf5550444cd9d7933c4c2db3f5e43d5d2a35b0a950b3c6dc6"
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
          "contentHash": "sha256:2040a484956665af64c72f816340793653a0fc2d4abb95b9c9dc37885cb06858",
          "tavernObservableHash": "sha256:a0595c930f2405df6b5dde2e4587860285b541d391d97e720e3ca40f860c0e19"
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
          "contentHash": "sha256:f3b938a404eff76adf5873f436045ce59c550bbc0d55f6c9d4710ee5339948c6",
          "tavernObservableHash": "sha256:97a6db82cdccec703886a33f0126bb326b02f9f3acb21938cfbea230f16932b2"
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
          "contentHash": "sha256:6ce5b9246b38466bd4b5d288a0895cad779f608c2c405587ac09958ce77b26a5",
          "tavernObservableHash": "sha256:0b4cac789be569915647cc8bd8b889510e2391e8eb34df36f91b0bed6e26beeb"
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
          "contentHash": "sha256:21b51892e2f64dfe76c858a8b659852cdbad8c71707cd7fc652975ef25ca097c",
          "tavernObservableHash": "sha256:c1fb2c5fbad98af5cc73e1870dfe2253755876c1c4edb2443537715f1e563d17"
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
          "contentHash": "sha256:c3b2586e1822e997d3a732724264caee4a551e95f2bd95d0b52521b9e2deebbc",
          "tavernObservableHash": "sha256:f0a773ed318b2c83b8401b95fa392f9c09685f9a729b5577e29eb20a65286464"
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
          "contentHash": "sha256:023b03d43fd058f7aaee74c942b71f9b1401588ae2669d444f85d4f4e90c2424",
          "tavernObservableHash": "sha256:50bd94f32ded052fd3b3317d6e3aebed7cd9ca891fb07e184c247bfed6ef5b5c"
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
          "contentHash": "sha256:d3cf5940e16fc1e53eef36ca641961dc249e69dfb4b50ed35b644e4ae8bb5024",
          "tavernObservableHash": "sha256:4589280f7f2f35f62e980f04c01a74c6757bc77562fcca42f2af5ca3990e628c"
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
          "contentHash": "sha256:7ba0c1ea4e61a022c0cb508c38cb5cf83bc20779b9fd64a46cb332bb5f3a4248",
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
          "contentHash": "sha256:6dacec9c4b35974ff5a59d58c5bc8965775532bb6bfcd41413705605dfc67d26",
          "tavernObservableHash": "sha256:fe0cf12fedf4d6b45f2f727733447fb12f646cc34bbc04f12c2ea133725c58ff"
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
          "contentHash": "sha256:eeadb41798f50f636e31d0bbbf53f461798811525e845d930f68e1ba65e72667",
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
          "contentHash": "sha256:d7f3abda700a3494b01560b98118c207ddc312b4932de9f0f826749ffdeeaefa",
          "tavernObservableHash": "sha256:fbaee75cfd78164fbb1b04614ab107d2dcfd2a86df024ab404fa093175647bf5"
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
          "contentHash": "sha256:ab7061d0ef88df6511ca43dd315fd35205eaedac5fe5f7019baa5f21cb2ff813",
          "tavernObservableHash": "sha256:8b3cc42cfc3077a2cabbe6f9fdaee2a55a279a75dbcad8ece4eb6e9bf6acb709"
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
          "contentHash": "sha256:79c095887ed3a4d0b2c17e924d285e54e7040ca582027d9675a2a84ea616c4be",
          "tavernObservableHash": "sha256:ab7bc97dcfe85d51ef007128cfd5a8ce3b60461bcf7bcc6fbbf8a24bae450924"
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
          "contentHash": "sha256:a28a521de9d18a989ab4ab0873c5dafc88a94d080188f96effbad5c22427485a",
          "tavernObservableHash": "sha256:8506a27268db2546c9781d26da5cd73135c7b6ac66c1401b95ce820e8f197ad1"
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
          "contentHash": "sha256:24ffd045ee440e715fd158214f7b096a2d8e51522d52912d361f2491cf978a87",
          "tavernObservableHash": "sha256:269dc248c7e009c3951ead0a4dc38ebf2e6450ea9229e0c05c461e0a53a5ca52"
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
          "contentHash": "sha256:6fcc95f7b058b93b2d1b5a14748f391632df880a50416650e5228cf0fcf797eb",
          "tavernObservableHash": "sha256:86c2cb90b13ef6d82eb8674a980a4eda2be0451779864764c55c83925bb9d7cc"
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
          "contentHash": "sha256:c08fedba834c63708ec1693f512d3db3f4fc8241c4a3efe07d9e32bc967f8072",
          "tavernObservableHash": "sha256:8bbe3bf37f2afa80479983b5852e2c812241bc916747ed9963a35ff681dff1e2"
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
          "contentHash": "sha256:9f98626fd5b0cbb3c679a542c75b1a12f3418aaa94581b5658b4194805ecd7d5",
          "tavernObservableHash": "sha256:426583a7d09e407858091cfa2daf16e058185ff7a2a25768f4e5414c541eadb2"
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
          "contentHash": "sha256:e92dfdd47be0efa0be80c0d0913f7a11c847223cb684884bc5926dbdecba2851",
          "tavernObservableHash": "sha256:b7b204c047fcfff7520027e4af3d7aa42011ae0491c3817ba1ca9f00097acb6c"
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
          "contentHash": "sha256:a448514d261f57b15b42bbd828d58007229f47c711ad170a69f1a20053e8c65a",
          "tavernObservableHash": "sha256:cc005135faa28afaa9d11238d6319f2025506040fb7482971a0fed310e225614"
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
          "contentHash": "sha256:721297426d1a7b375f68d2deae4a313ba32b9efdbee2d78d3aa157a87edb1976",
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
          "contentHash": "sha256:55178c5aa57ec7a49b2827c2fac7ff18cb2853789bf008acba0afb6e0681169f",
          "tavernObservableHash": "sha256:c42b299afa910f7d386305bb3631508bdf624f7b642adf92517d114b0da5d701"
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
          "contentHash": "sha256:1f642423e195254b5e4f9d273b94386ea933ca667c3d6906c437c6a4acb83f3c",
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
          "contentHash": "sha256:080cf5a1e48e5e7311abd7ca37b8c2bb647df50c8ac9f17ca582044b51af70b3",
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
          "contentHash": "sha256:43fa4480626d8fc9e6445192bc8febaaf47e6656fd6e5a55195a9c9632fa30d2",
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
          "contentHash": "sha256:fdc5d4ae0695984ae8684879646ea5e991763ca1c5db072d3f77b0bea9efe17a",
          "tavernObservableHash": "sha256:ce177e8d1e1b3f2d223ea25a6b2bda5e9cad4f0fd509fbeadb48c7264847e055"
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
          "contentHash": "sha256:a50cdc529589ef5442cb6552e592bc26136dc3496f5fa4c7ce66be62756a23b3",
          "tavernObservableHash": "sha256:f1c992e64d2f34326f963e4e559c21ff3da80f936362eee58e84ad0d1b765609"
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
          "contentHash": "sha256:e27107e6cb6df0048e6d430659b6e27ac70d43252de523dea1350d20475b94e2",
          "tavernObservableHash": "sha256:dddd267fa709bac350280d35b72332b04d01e25dd494c25e45f8c6561726e4f2"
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
          "contentHash": "sha256:3063969dcc9cf06c0fd767fb7ded01c01260dc553602a11d68c5886b3f378e72",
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
          "contentHash": "sha256:46677af177553a4190ba8a3793c95a07c1b01b1780ad4ed23bed295ff2fd5b19",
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
          "contentHash": "sha256:6efabd4c2810d6d1e626fb84d788d9f31ee29756957098889813beb6a948e575",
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
          "contentHash": "sha256:552170ceaae82fe7a80a292eb1f4c72bfaf47ea017addaf15ca1748d478cd3df",
          "tavernObservableHash": "sha256:a91ff800073f6d9857561213b536fe2d673a5490468af88e7a958abdec3466d3"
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
          "contentHash": "sha256:268bd37dd17b37b249bb1729f8c38cee7fe8e57fffcc3bb5516ff285788efcc6",
          "tavernObservableHash": "sha256:22cbd01081bda27200e25665702af6255039e1d50c4f5e813813cec057cc5671"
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
          "contentHash": "sha256:62e22111d354187289bed569b3cc140693c352eb5ae43d7a80ea90b9dac80b72",
          "tavernObservableHash": "sha256:011062550b06af1bf77d7b83359047ea45c87c99f490b36974a9990e4d104cba"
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
          "contentHash": "sha256:84ae332e7845debb42ce7391d9650288c351d3ae7986cc580991da852b84604d",
          "tavernObservableHash": "sha256:95c4537c100ac09aa7000435cb1c44632e586a5259e446fb7f2f3a1118d98722"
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
          "contentHash": "sha256:4ca8d7ecda735227e1fb75eb124f22c7a58ab75d83a138930370e8f2f2400cb3",
          "tavernObservableHash": "sha256:ff660b0b6e1e45ed2d0c6df7504e2281cece28256a19bfbf7d4ff581661200bd"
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
          "contentHash": "sha256:59f50e61f2dd3fca3efb3b8341763b5ca51859185a9f257aebabab95611252b0",
          "tavernObservableHash": "sha256:d47c34df4584bb38bf8954a3b45c749b3e13b8cee9b572bd6374d478cc8d3222"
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
          "contentHash": "sha256:cb9a17bbc573b720cc06014d47960963b559b6f36318ecb04b06ddec7fd47810",
          "tavernObservableHash": "sha256:a2011f0d8d6b442ac5c6b5ec9cf36b64ba0e18b52961d55131a91e646fb69a05"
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
        "entryId": "daoyuan.regex.不发送_界面占位符",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "7fbf9c1d-f447-4740-8a7f-176e719d9744",
          "sourceName": "[不发送]界面占位符",
          "contentHash": "sha256:1c396faad04fcd197b1eca60683a4dd669ddacbe94c83f217a681db561cdedb5",
          "tavernObservableHash": "sha256:38f50b474aac8506178215a03045cdff1aa434e67ddae960ddccef3d2d0b049a"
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
        "entryId": "daoyuan.regex.mvu_statusbar",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "7f5453a4-8467-4ef4-9caf-5ab20db5a58d",
          "sourceName": "MVU状态栏",
          "contentHash": "sha256:a0ff35cbee6b1bc9eeddb83648bf8c3aa7035285ae8235d08c9314aba9b43f0b",
          "tavernObservableHash": "sha256:70ad3ef2add12d5e16ee1ad5f6be99c9c2ad39b3e5c88db178f9ef9c0e4df22d"
        }
      },
      {
        "entryId": "daoyuan.regex.吃鱼_mvu状态栏_v1_9_5",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "c41e93e4-d211-484e-8ccc-e0df4b73a793",
          "sourceName": "【吃鱼】道渊状态栏 V2.0.1",
          "contentHash": "sha256:3b597cf3b486bd78b94648f6d43122d126cd2598067c3c57dbd6522eca911c29",
          "tavernObservableHash": "sha256:4b917ea94a7f0242e1361170c8e63525ef7ff85d106871fb1269b36162f6b96a"
        }
      },
      {
        "entryId": "daoyuan.regex.绮月三景",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "efe1b0a4-3da9-4da1-9d36-6284839514c1",
          "sourceName": "【123321】MVU状态栏 · 绮月三景 v5.6.2",
          "contentHash": "sha256:354dbab245bb3a534c9e52e9e4a518cbcf97c88c76246cfaf4e0588c0a11be2f",
          "tavernObservableHash": "sha256:55c7abda59a6fe129d4202015207069e85d881bf20d92397386a469bd02dec6f"
        }
      },
      {
        "entryId": "daoyuan.regex.天道战斗判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "059138c3-d685-429b-9328-75f360d9f782",
          "sourceName": "天道战斗判定",
          "contentHash": "sha256:8e3b8e71020f7a626150ba88707e9394e6de1040835629d5e76d0e30d5ae4ad7",
          "tavernObservableHash": "sha256:ee6600835094ec6dd64d26c102b093324253f46c8f06ef767a125ded859fa12f"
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
          "contentHash": "sha256:75bdf3fe517054aed9586239f42de127b8d2ed1c0b28c573235a91cb98722f38",
          "tavernObservableHash": "sha256:50a63eefee8c1f67543ac38e09de55823a0df3d9ce0d50c5c4cefb27316e4600"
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
          "contentHash": "sha256:521a18b59005ceda8a7d5531003adf97637b5928ccb12bebd5f4b024036aad01",
          "tavernObservableHash": "sha256:81d7b5dd556a7dac74d87b06baa417c39cb66774f6fd96e32e96c99655a16ede"
        },
        "tavernRegex": {
          "id": "50421786-fbde-475d-aa43-6ed546d1bbbc",
          "scriptName": "玄天界低阶随机NPC注入",
          "enabled": true,
          "findRegex": "/\\[RANDOM_NPC\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '灵玥','温月清','温小暖','慕清弦','苏灿灿','苏辰','龙傲飞','萧婉儿','苏媚','韩立',\n    '南宫婉','银月','白小纯','侯小妹','宋文','古月方源','石昊','商心慈','王林','红蝶',\n    '宫银叶','红莲','公孙清','长孙镜华','晏青','欧阳灵','柳舞蝶','海伊','小翠','代安池',\n    '苏慕渊','燕重微','李溯','百铃','姬觅弥','林素铃','李铭','魏喑','唐弎','苏清漪',\n    '萧衍','萝敏','尹熙雯','岚德','艾瑟莉雅','谭茜','残无心','毋忘','龙清宛','苏半夏',\n    '洛挽心','叶云娇','夜魅魇','古娜扎','苏灵素','白玖','白噗噜','天铭虚','文十七'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = `random_npc_${Date.now()}_${Math.random()}`;\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: true });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>",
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
          "contentHash": "sha256:3437f03f5f6ba2e3057cda2f3f8c5ecf9ba053f9826889e7b278c20d5b2cbaef",
          "tavernObservableHash": "sha256:2e19c5439a7e36347d4d89ae54be38226b5eed7a8867df9e1f7ee10d68c58ce7"
        },
        "tavernRegex": {
          "id": "8de4aaf2-cd8f-4f19-81ad-d793f1a4d1b1",
          "scriptName": "玄天界高阶随机NPC注入",
          "enabled": true,
          "findRegex": "/\\[RANDOM_NPC_HIGH\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '灵玥','温月清','温小暖','慕清弦','苏灿灿','苏辰','龙傲飞','萧婉儿','苏媚','韩立',\n    '南宫婉','银月','白小纯','侯小妹','宋文','古月方源','石昊','商心慈','王林','红蝶',\n    '宫银叶','红莲','公孙清','长孙镜华','晏青','欧阳灵','柳舞蝶','海伊','小翠','代安池',\n    '苏慕渊','燕重微','李溯','百铃','姬觅弥','林素铃','李铭','魏喑','唐弎','苏清漪',\n    '萧衍','萝敏','尹熙雯','岚德','艾瑟莉雅','谭茜','残无心','毋忘','龙清宛','苏半夏',\n    '洛挽心','叶云娇','夜魅魇','古娜扎','苏灵素','白玖','白噗噜','天铭虚','文十七',\n\n    '瑶汐','林雪','苏沐雪','白薇','苏清雪','玄虚','陆雪琪','慧空','般若','希夷',\n    '紫薇','炎帝','曦和','许千寻','绯月','秦心','秦浅月','幽梦','天妤','红绡',\n    '幽悦','凌月','星宿','凤灵儿','万金柝','万璇玑','乔梦玉','元容','黑姬结灯','玄璃',\n    '阳宇','林寒绾','朱离','小显示','叶焚渊','江楚楚','韩月灵','姬昊天','阴丽华','冰凤',\n    '姬紫月','苏千媚','青衣','樊月汐','卡斯蒂利亚·哈布斯堡','君姝','桃幽','颜小落','桃夭诺','姜梦',\n    '云初未来','白倾颜','小D','叶冰','云舒窈','广慧','大衍','烈阳','玄清','嫣雨烟',\n    '构军','噬魂','林欣','璃宫花火','阴罗','晚絮','金玉满','侯景','白祈昼','李牧',\n    '秦无夜','叶清','林妙音','九歌','白疏影','苏琉璃','袁琪','孔灵月','蛛心儿','敖凌霜',\n    '银黎','青练','柳青螭','辟易川','顾清清','袁战天','玄曦','岚清影','祈','檀虹羽'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = `random_npc_${Date.now()}_${Math.random()}`;\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: true });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>",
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
          "contentHash": "sha256:03d493e6c02748f09763e161368b2e3512d1ff152b12f65686a51b64d20773b5",
          "tavernObservableHash": "sha256:88d52c5998e4cc1ccf5d6d7812d102a0b7498d0c750c5cd2f2e98be496a30545"
        },
        "tavernRegex": {
          "id": "8e7cc4c4-4c14-45ad-bfef-bc47ef61dc98",
          "scriptName": "仙界低阶随机NPC注入",
          "enabled": false,
          "findRegex": "/\\[RANDOM_FAIRY_LOW\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '柳依依','上官玥','苏清禾','云糯糯','萧玉寒','桃夭夭','苏珞刹',\n    '冥霜儿','楚玉璃','璃杏','杜月菲','萌梦','秦汐雅','叶婷'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = `random_npc2_${Date.now()}_${Math.random()}`;\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: true });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>",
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
          "contentHash": "sha256:c0be0e3e6f4e0fb7186bfeeeba861b2c714246abb937f9bd60424ce6074461ff",
          "tavernObservableHash": "sha256:95f0ed451a71531f56d0e2611f6c8a95bdb501d4e39a49a32ef8c43422b2e0c2"
        },
        "tavernRegex": {
          "id": "011a1e59-caf6-4edd-83c1-ca651f2789da",
          "scriptName": "仙界高阶随机NPC注入",
          "enabled": false,
          "findRegex": "/\\[RANDOM_FAIRY_HIGH\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '柳依依','上官玥','苏清禾','云糯糯','萧玉寒','桃夭夭','苏珞刹',\n    '冥霜儿','楚玉璃','璃杏','杜月菲','萌梦','秦汐雅','叶婷',\n    '玖柒','南可熙','李未晞','舞弦琴','慕欣心','楚星绾','顾长枫',\n    '林若悠','苏绾影','凌阮阮','叶倾心','汐怡','顾幽梵','霖仙怡',\n    '白玖璃','青木璇','慕容无尘','慕容初袖','慕容落羽','钰仙儿',\n    '青渝','齐天麟','风梧音','凌天辰','凌紫嫣','檀虹羽'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = `random_npc2_high_${Date.now()}_${Math.random()}`;\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: true });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>",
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
          "contentHash": "sha256:fc46efc39f76c2060c63f0b142cc16b923d6e4e2f488007f2f2cee7385be30ba",
          "tavernObservableHash": "sha256:1f763954b207db63400e4c45a58c5eabb575e92c2cf4d238a6e78fbc81138b54"
        },
        "tavernRegex": {
          "id": "b451ab2e-dc68-4f61-a4ea-6ffac2fac39b",
          "scriptName": "玄天界绝色榜人物注入1",
          "enabled": true,
          "findRegex": "/\\[RANDOM_BEAUTY\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '瑶汐','林雪','苏沐雪','小D','白薇','苏清雪','叶冰','陆雪琪','云舒窈','般若',\n    '紫薇','大衍','曦和','许千寻','嫣雨烟','绯月','秦心','秦浅月','幽梦','天妤',\n    '红绡','林欣','璃宫花火','幽悦','凌月','晚絮','星宿','凤灵儿','公孙清','万璇玑',\n    '小翠','乔梦玉','黑姬结灯','玄璃','林寒绾','朱离','小显示','叶焚渊','江楚楚','叶清',\n    '韩月灵','林妙音','慕清弦','九歌','白疏影','欧阳灵','海伊','银月','南宫婉','红蝶',\n    '温月清','红莲','宫银叶','侯小妹','温小暖','苏灿灿','灵玥','阴丽华','冰凤','姬紫月',\n    '苏媚','萧婉儿','商心慈','苏千媚','苏琉璃','袁琪','孔灵月','蛛心儿','敖凌霜','银黎',\n    '青练','青衣','柳青螭','柳舞蝶','长孙镜华','白祈昼','金玉满','姜梦','林素铃','桃幽',\n    '颜小落','桃夭诺','百铃','卡斯蒂利亚·哈布斯堡','云初未来','苏清漪','君姝','樊月汐','李溯','姬觅弥',\n    '李铭','魏喑','白倾颜','代安池','绯萝','月珑','辛绫','幽姬','霜甄','蜃娆',\n    '烬璃','玄曦','顾清清','萝敏','檀虹羽','尹熙雯','岚清影','艾瑟莉雅','谭茜','残无心',\n    '毋忘','祈','龙清宛','苏半夏','洛挽心','叶云娇','夜魅魇','古娜扎','苏灵素','白玖',\n    '白噗噜','天铭虚','文十七'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = 'mvu_random_beauty';\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: false });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>",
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
          "contentHash": "sha256:187f83096f4c6008653d2d7b7baa2d3a8e0fa307383d1d5b533a3312c3203922",
          "tavernObservableHash": "sha256:9399e8bf0bd64581b93839451820d0aa69a68d4f9ce493e4c2a86dfe7c2c75d6"
        },
        "tavernRegex": {
          "id": "02a5a645-a664-4107-9cfb-2b5bad52dab9",
          "scriptName": "玄天界绝色榜人物注入2",
          "enabled": true,
          "findRegex": "/\\[RANDOM_JUESE\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '瑶汐','林雪','苏沐雪','小D','白薇','苏清雪','叶冰','陆雪琪','云舒窈','般若',\n    '紫薇','大衍','曦和','许千寻','嫣雨烟','绯月','秦心','秦浅月','幽梦','天妤',\n    '红绡','林欣','璃宫花火','幽悦','凌月','晚絮','星宿','凤灵儿','公孙清','万璇玑',\n    '小翠','乔梦玉','黑姬结灯','玄璃','林寒绾','朱离','小显示','叶焚渊','江楚楚','叶清',\n    '韩月灵','林妙音','慕清弦','九歌','白疏影','欧阳灵','海伊','银月','南宫婉','红蝶',\n    '温月清','红莲','宫银叶','侯小妹','温小暖','苏灿灿','灵玥','阴丽华','冰凤','姬紫月',\n    '苏媚','萧婉儿','商心慈','苏千媚','苏琉璃','袁琪','孔灵月','蛛心儿','敖凌霜','银黎',\n    '青练','青衣','柳青螭','柳舞蝶','长孙镜华','白祈昼','金玉满','姜梦','林素铃','桃幽',\n    '颜小落','桃夭诺','百铃','卡斯蒂利亚·哈布斯堡','云初未来','苏清漪','君姝','樊月汐','李溯','姬觅弥',\n    '李铭','魏喑','白倾颜','代安池','绯萝','月珑','辛绫','幽姬','霜甄','蜃娆',\n    '烬璃','玄曦','顾清清','萝敏','檀虹羽','尹熙雯','岚清影','艾瑟莉雅','谭茜','残无心',\n    '毋忘','祈','龙清宛','苏半夏','洛挽心','叶云娇','夜魅魇','古娜扎','苏灵素','白玖',\n    '白噗噜','天铭虚','文十七'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = 'mvu_random_juese';\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: false });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>",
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
          "contentHash": "sha256:ee0cb161e240dc16c34ea0f87ccd5ed4ed9f6d3e591b08b968c7fd2f68c5932a",
          "tavernObservableHash": "sha256:c5badc1d73f272edc47767f7f66705593221bf1d78117914f5f395c83be5cbda"
        },
        "tavernRegex": {
          "id": "adacad05-93c7-4cfa-b54e-33d384825a54",
          "scriptName": "仙界绝色榜人物注入1",
          "enabled": false,
          "findRegex": "/\\[RANDOM_XUAN\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '玖柒','南可熙','李未晞','舞弦琴','慕欣心','楚星绾','上官玥','柳依依','林若悠','萧玉寒',\n    '苏清禾','云糯糯','苏绾影','凌阮阮','叶倾心','汐怡','桃夭夭','苏珞刹','霖仙怡','冥霜儿',\n    '楚玉璃','白玖璃','青木璇','璃杏','杜月菲','慕容初袖','慕容落羽','萌梦','钰仙儿','青渝',\n    '风梧音','秦汐雅','凌紫嫣','叶婷','檀虹羽'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = 'mvu_random_beauty_2';\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: false });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>",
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
          "contentHash": "sha256:7caa8f7945a91f3eddbe1338fbcd16a2e717ee1be85d0ae8cd60d8069964fbd9",
          "tavernObservableHash": "sha256:af81743c023538a83f9cdf1c5bf5dbd396b5d2c741cd184c778379116348e735"
        },
        "tavernRegex": {
          "id": "c4a0fb64-9a1d-414e-b856-d8e09cae7385",
          "scriptName": "仙界绝色榜人物注入2",
          "enabled": false,
          "findRegex": "/\\[RANDOM_XIAN\\]/g",
          "replaceString": "<%= (() => {\n  const names = [\n    '玖柒','南可熙','李未晞','舞弦琴','慕欣心','楚星绾','上官玥','柳依依','林若悠','萧玉寒',\n    '苏清禾','云糯糯','苏绾影','凌阮阮','叶倾心','汐怡','桃夭夭','苏珞刹','霖仙怡','冥霜儿',\n    '楚玉璃','白玖璃','青木璇','璃杏','杜月菲','慕容初袖','慕容落羽','萌梦','钰仙儿','青渝',\n    '风梧音','秦汐雅','凌紫嫣','叶婷','檀虹羽'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = 'mvu_random_juese_2';\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: false });\n\n  return name;\n})() %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.7.0', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>",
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
        "entryId": "daoyuan.regex.攻方首次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "2942f9e8-c1d3-4b99-9e8b-87f6cddec011",
          "sourceName": "攻方首次判定",
          "contentHash": "sha256:19959b7758079162f303025e3e1abb216df86b3d87dfd770ae58a4dfe46235cc",
          "tavernObservableHash": "sha256:73229a275b54dfb1e2a128330a06398e8f82c4ecffaea7801a496401d69bd21b"
        }
      },
      {
        "entryId": "daoyuan.regex.守方二次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "3278c303-e2d3-4a63-8e39-dc004d971c15",
          "sourceName": "守方二次判定",
          "contentHash": "sha256:c800ec52252c1177f856f2061e9882b28d585a3b09d0d037f3a2f9a9e84025e1",
          "tavernObservableHash": "sha256:01b57b687e12c7e4af1ddbfc2aeea12dc896d0a34e6a0309f0fe93b673871599"
        }
      },
      {
        "entryId": "daoyuan.regex.守方首次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "8ea4b56c-a4bf-41fa-b833-786afe6570d6",
          "sourceName": "守方首次判定",
          "contentHash": "sha256:f74f88679d65cc89bc0624bba13226c5d749e3a68de502a881202b4eb3e46871",
          "tavernObservableHash": "sha256:f00c721bb157c2c4026485843d576a896c919031ce076b87725f2392ab6e4665"
        }
      },
      {
        "entryId": "daoyuan.regex.攻方二次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "62e435c8-9b98-443c-91a6-c68cceddc17f",
          "sourceName": "攻方二次判定",
          "contentHash": "sha256:5e0ccf29b082e7623b0faae8d3d1573d659595b7f261fb7db189c84f717a94b3",
          "tavernObservableHash": "sha256:300e58a7d10e401b10a083db65ff39646adb924f5e83b3ef15a85b880defc639"
        }
      },
      {
        "entryId": "daoyuan.regex.开局创造人物2",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "9344ac04-5764-4141-9f5e-395d39182dfe",
          "sourceName": "开局创造人物2",
          "contentHash": "sha256:4de5889dafc367f9e0606e5c07887a8c2c6eb0c650fcf6d15f814fe0480351e4",
          "tavernObservableHash": "sha256:08ade96b91638f43138e5c669c524aa0b5200f9187c84ee9ce424e4fd6bc4ff8"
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
          "contentHash": "sha256:6b5ec06a8700c2d45c545855638b08c6c7b477e05de764b45e68c69f332828c3"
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
          "contentHash": "sha256:b26ecb06ee2dcc185081285071fe4cf4d896f49b06151b38e7e91d169899b0b1"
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
        "entryId": "daoyuan.script.mvu_compression",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "526fcb99-f259-477b-a13a-545ba85d2197",
          "sourceName": "变量压缩黑科技",
          "contentHash": "sha256:bca3f8052eaa469c7b4d9c8d38705fceb4d89a881f23158e37189f93c555c917"
        }
      },
      {
        "entryId": "daoyuan.script.phone",
        "kind": "script",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "script",
          "sourceId": "1703ab5a-f922-4f05-a692-02a1e6bd521e",
          "sourceName": "道渊小手机",
          "contentHash": "sha256:9c81412ea2dc68ac113ab08d0703b1888a768908b47b2613ddeea479ea484354"
        }
      }
    ]
  }
};

export default manifest;

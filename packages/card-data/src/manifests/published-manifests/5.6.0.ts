/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
const manifest: unknown = {
  "schemaVersion": 1,
  "data": {
    "coreVersion": "5.6.0",
    "source": {
      "catalogVersion": "v56",
      "formalName": "《道渊》v5.6",
      "aliases": [],
      "contentHash": "sha256:d76325465e2ac73e600ece66458e817c599c9a5b0259097885cb78d31df501ac"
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
          "contentHash": "sha256:6c4378fe9b62ceb04707bb0924f9c0283faef77e16f8cd825ebf522cf47648a6",
          "tavernObservableHash": "sha256:590ef37a79ee72d31b3f5759b4d46e724feb2cdc763d982696964e9cd3272cda"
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
          "contentHash": "sha256:033ce9cb1196ef915f632a0ad02c40fe174fd8e77c177a8d2467c0dddcdee38f",
          "tavernObservableHash": "sha256:464dbd45589b61e88d381401febad345ff7760c1df328b009d9a18a497d3dbf8"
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
          "contentHash": "sha256:f9c9defbf6a42777d6d7ae42d4446e56ad68c47c0fd054ff4e6535ba2bd17ad9",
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
          "contentHash": "sha256:2821bf98055c9bec101ff0059b8d105693258bbbccc2574c1dd81001136959e4",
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
          "contentHash": "sha256:9aafd227ffc4b93bddfb1e17e2d202e093ced7d28a2455c5191b88b04c9d52db",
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
          "contentHash": "sha256:914fc65ea3e01a9e7cdabde5ee79959409aea0930d9e69e03235f42fc719c9c6",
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
          "contentHash": "sha256:deaa22811e1e65130925a7133031fc9b7c86946f597a930c1cb24eddaf1e0073",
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
          "contentHash": "sha256:d8b5a64a81a5bbd9f6e9e4da9336bf8c5844e4df52d0103d893c71caa4d074ed",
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
          "contentHash": "sha256:bc7c73290a8d778e798b673ce8816332c27ee8a6e18ed504d724c57305601246",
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
          "contentHash": "sha256:df417c11c482bf0bcac64b3e1cab3238fe01999cd963d8f6fccb9cf80e437720",
          "tavernObservableHash": "sha256:f25326f06150a029bd5d390d5479b02d8942e3c76560ba93ba148aa34c82c568"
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
          "contentHash": "sha256:b4b119dabf32db086331a43b58b5c25e3a02c8812d839e1fd04151dfa8d3b13f",
          "tavernObservableHash": "sha256:f1e0e25e0633c4af0d8b3c736cda757b1403ea35ed3f36ea22d08110df4c0357"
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
          "contentHash": "sha256:eb54a30a059130a811bb9524642d3c425ac9d9aaad4d54857fb75e871c6e3e0d",
          "tavernObservableHash": "sha256:91ff56188f5c8ba4656ee7ce837d83f16503d4978f1e8c353fd5766effe8d905"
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
          "contentHash": "sha256:a4365b6acca36fd51c66c281b94aa7e974a306687a19230bc3f64f0e17ce7a54",
          "tavernObservableHash": "sha256:21dc20b74ae27a987379fb7606c1e8c6eb2771d021da88a6c4b83469cc79a26a"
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
          "contentHash": "sha256:16fd8b466253521b693904c308addcbaf8c0e8763534e40a50ed8f957baef846",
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
          "contentHash": "sha256:035c4fa5bcfaf6f5421ebd6b48c2c7ded73d92c86d2ca550ddf048f49cc8fe4f",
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
          "contentHash": "sha256:c2f2ac6a8f2f1b386d7fbf7457764803419dae2a584527686f6bf561b0d3a8f9",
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
          "contentHash": "sha256:fc19fcf3a37fcab5816625386c50bfb8247731c2956f97101ce9f3644a703419",
          "tavernObservableHash": "sha256:c63c603c67a99f6fc8f6ba6c566ae8ad150aec4342efc4cbbf30e9fa5379b756"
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
          "contentHash": "sha256:3f04f81d8ebf444d71e9c3b41d31788b54900de3dfa6faebd2d5b90686511de9",
          "tavernObservableHash": "sha256:17125b454cae52acf7c79aa08bc1ce44f3551350a537d831994ef012e21bf3cd"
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
          "contentHash": "sha256:781e692cbb787126ab6dc5bf782e759a2581aaf7873dd6c981ae6edac009b6fc",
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
          "contentHash": "sha256:d48223022bb177f5e0c2b61ec6c04d84567b671f5405382d3d62a85cd2d05978",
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
          "contentHash": "sha256:787471966d928b139f0a30fb7857c3c28831ee1b60e69b8fd3a028e891dc34e4",
          "tavernObservableHash": "sha256:713560cf80052c53f006e35aa4614da4fd0a3c70d3069ade7bc17e0f27810fb3"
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
          "contentHash": "sha256:52b2ee277264a1585ec56a8a34d69f62d777a46e7eae8d4464508736b669b279",
          "tavernObservableHash": "sha256:830f092ccbf376fcec085906c1e83c1b650282c6b4021a746febe36a9902f606"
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
          "contentHash": "sha256:138406f205b1c7887cdc7e43e6e2196b7e63fb87bda21af5d75f0f85b199916c",
          "tavernObservableHash": "sha256:790671e5587241cb70b75a11ffda6dca034cdcc5df29e31f2e1f023d69dacce7"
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
          "contentHash": "sha256:5683bdae2a8928b71771932950e58dd1535852d67300870c9bc1bb8083b041aa",
          "tavernObservableHash": "sha256:8e55b6df77bce9c8214a910a88137494091d00975f0428df763ed4916c2c6e35"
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
          "contentHash": "sha256:c8c5b4b5230412af5fe07346868109c89acdefcb4e0f8def21734c3bb298d494",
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
          "contentHash": "sha256:7c6771fcf3048306634b1a221b3c286de7b1aac50c46e6d39ad12287caeb8839",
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
          "contentHash": "sha256:37eada4a9edadc406b9f82996496200461c1083d749bc5caf6f7d0a39c4ab54c",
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
          "contentHash": "sha256:befe16fdaa03f37889fce70fb61799a42e96b228bd64c480aa0945f386e93e5e",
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
          "contentHash": "sha256:0a4e3cb0ec600bc02b3fa25f83796b8c689ddbfe3114769541c8f5514c228744",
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
          "contentHash": "sha256:1224193a217b553a698fc13636db97d0b6969cb43dc0bd2f456750e165bc5dcc",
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
          "contentHash": "sha256:5a5402c45064ff804db80fee0d9c2d4fecb4b0c00a7f2b5f997e1759ff795ef4",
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
          "contentHash": "sha256:21987a3806143d3e1a950ceacffe9a7b7f659013da6e370242696813a7c6c129",
          "tavernObservableHash": "sha256:03fa63f16e2e16e1a9eba8747239f775cb7dd1573bef96e9dca0436796667dee"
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
          "contentHash": "sha256:a90f87e5198f4db58e74b181ec94fc28c31a65311d3239254da53a777d3e3693",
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
          "contentHash": "sha256:484a41db5244e8ac4ce4542b0e24d57049258f62c77ce8d09c57904535a0b5c3",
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
          "contentHash": "sha256:0d7d1368e4892f5139fe38c40378fa7dba2d21d45e95687d60683cf03677b12a",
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
          "contentHash": "sha256:ec56c2edd2545e468b45d50174ca2525ee0043111ea0296d6dad8f60365418c4",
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
          "contentHash": "sha256:56dd3b2c8e39179bbb6e809481bd7a8abfa98b2baf4dc92f9b96f2167fc52e1d",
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
          "contentHash": "sha256:60078f5d781b2e76e75feef7c8028dc62236ce842aee2caf10463e415d99ecbb",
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
          "contentHash": "sha256:070de3d0f967e55b58f0b7ef4206182fd280d9ce1a34f9f4495535f07298062f",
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
          "contentHash": "sha256:370500cb38b27ea85c0fe94fe477caa1a30221a096493a8d6d77d499d7b9e499",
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
          "contentHash": "sha256:b02048a9de23845624d3166bc48209c45c165b4afeb57714c15a4751ea4dedfd",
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
          "contentHash": "sha256:6f8db27478ff5e0f6f734054e0f3132ecc4074b3b5c4a928486a8cbc65a688a8",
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
          "contentHash": "sha256:2737f2b05072f177ef25130843d517ea35d89aec216646026d9b3802053a7817",
          "tavernObservableHash": "sha256:d766b93f9b2ea5e598697f2a9e0b0e251caf0432859390bc6b77035eb5157b20"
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
          "contentHash": "sha256:9972de08d0776cf65c71eb91d475377ccae4f95b4ac1ecde917d8012679e4dce",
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
          "contentHash": "sha256:17a8fa97480a730ee6eb940d370fd8578c68cb88d49ddc68dc3c824868fb5f4e",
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
          "contentHash": "sha256:ce16806743313ff878c4479ba7e9997c9b09474af2001b1c91352902981baae1",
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
          "contentHash": "sha256:4c5f1588720276d04986accb22fcf29e514aa1e862e69534a60585098a4c5990",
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
          "contentHash": "sha256:ffc201ec3b3b3444e960464b314b6859cd36c56d0b0efb962647be294b35fc47",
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
          "contentHash": "sha256:90309d840c079455e3565227af816580d4fe2c0917cb395953e47694ed268200",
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
          "contentHash": "sha256:9cf347f93f9c80df2892b1d3c944d2a7de6b8fc2331fb33f4021a502fe4d0bec",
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
          "contentHash": "sha256:497f8e91fca5cf001490e802d48acaae562543d9cb71ebf5396503a8b1353465",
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
          "contentHash": "sha256:29463d18ba94dd6dc4c0768d63ad8feeb6d233f622ba67e03e6f4d537ac7c7ad",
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
          "contentHash": "sha256:1becaca5046babfb8a27e4c44d84ade5d00b5c3ac1d75ec005ba85b2685699b9",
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
          "contentHash": "sha256:423eb9e1803d2b9673348b988bc333b19c864c2e0be43c70577a88507293bd21",
          "tavernObservableHash": "sha256:6621289958d99e4e373457bbe44ef459911b328bedd436b967d9cb222d4b250c"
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
          "contentHash": "sha256:021242e198a8f8632f3cda65ae234be971d22a4e075a9cdc7aede60420b7c65f",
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
          "contentHash": "sha256:80edc6f091396e28636c220d3e4a2c5354ce22d7e0bcfbfbae10f35ab59ec2bf",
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
          "contentHash": "sha256:261ecc87514514f31139a352f845006ff2c9d70d268b48f3369c643a660823eb",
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
          "contentHash": "sha256:b7edefdb89d4dd305e2c04defe7d8ef528b91b5400cc12c843bf42ce6a1c3ae9",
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
          "contentHash": "sha256:c7d00a5f89e6be7e5c948e3df0a62753ea3c4d2cc62e4d9651ddd4fcad8e604d",
          "tavernObservableHash": "sha256:7e15436803879971df8a7e9d08fc82ed82e15ba3c58e0cba9f2a0d1dee510bef"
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
          "contentHash": "sha256:37b9ebe58b3fd888d2a085faa5e47d0ec1792798d7e99d07eca594c5273bfb9c",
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
          "contentHash": "sha256:4aa74f2cd52a3c47de340a4ef812dc08cc2b9384dc701ba5f6f13fe94c86b89d",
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
          "contentHash": "sha256:eb7cda01b262edcb1fe8cfa9508d4aaad22c4679af1cd333dbb21df44bf484e2",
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
          "contentHash": "sha256:4038b84220e28d348d1d62703d4981d0a32badf577896c7ea9f4c55d0bc2eb24",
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
          "contentHash": "sha256:fc6e6feab6ff1afe84351dad4903c456362b8b9ccb24213c264395e79ecde763",
          "tavernObservableHash": "sha256:e7f2fa8547a753c15a7385a0b6d904fd9f5f76b3cf26ba3b32052ba22293e9c3"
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
          "contentHash": "sha256:231f7cd8573c9a17e602a638ad0a9f7ec171fd651b6a8b97121205ccd172523f",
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
          "contentHash": "sha256:ecd49e2eedb36c856ab670b758684b4cb6a5b4e5299fe1cdcc79d221845bddad",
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
          "contentHash": "sha256:5837abac6695868ae77c7e4c821a2455c39dad3f86fd7d31bf8d59c8c0e7412a",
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
          "contentHash": "sha256:df911fa955b7a5b749d21400f6016124eb1b9e4f8cadbf73a747f7e993f9307a",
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
          "contentHash": "sha256:147e1e572b079513030ba61bd31f0cb25da3e0269ec6045c97a76f6ace8fdd2a",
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
          "contentHash": "sha256:f33f4b2511920135a30d66b83d5b28a91a279a41a06309e1b6309e13cae3dfee",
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
          "contentHash": "sha256:f5668a4207ad105ffb5264f1f59e2565daf23d06747476c19b48dc6d5d03b642",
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
          "contentHash": "sha256:49d5a0f5ee2e5fdbcb0f5c45352c6badab3a11d348e1b29c9eb57eace1bd52f5",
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
          "contentHash": "sha256:73147ab0efe4d93bba59831ff6b298cf7b2c019de3deaa6862afec987fb4fe0a",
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
          "contentHash": "sha256:a99deb080c095cc7f092084b3b349194418be4bf426ee3ac162b75f7a7aa2062",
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
          "contentHash": "sha256:f6be8880ab25671b367234f50240127713782a816e8c37bbc6f1cdf41cf51372",
          "tavernObservableHash": "sha256:7c186f2678c3e8b85ff52f475ed6b91ec8ecbf8f2cbf4891984b80e09032d8b3"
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
          "contentHash": "sha256:9a22b45e8ef47bfc3e226e8595ae16315cef386527006810cd586e5522b5595d",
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
          "contentHash": "sha256:ab0830080703bad026832eb0147a9fbc30566bc792d841eab89f5702445adec5",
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
          "contentHash": "sha256:17cf242a416aa54408c446b09eb1ed473a0fdf1f5a39e917ff0cfa5287d930da",
          "tavernObservableHash": "sha256:8b9257051e387c751367f38501bc9f9e91fc3e709dc1ebdbd38e489caf7c2f32"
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
          "contentHash": "sha256:8045363d65c93773881132eb8da407d618ed63721faf9c820f5a99bfb6a009c0",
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
          "contentHash": "sha256:4817b148e10d769828da5a27adcfd56900a41a9070592bce73e957b54e78aa8c",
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
          "contentHash": "sha256:f3a3feee46cd0a9a80269ef5f35caf459c65d9e344704778feb844481c2c4786",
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
          "contentHash": "sha256:a56e29f2d6e02196e9baf60e930e42ff61f80cab697451837ac03feb350d3f12",
          "tavernObservableHash": "sha256:f81b996784506cf7c701db47a394a2d78fd77ca8ee78ba0fc954bbf376c78bbe"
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
          "contentHash": "sha256:6a597469376e05515d3d6c2738e9f7e43c48792fff23f005b6b1643c36645705",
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
          "contentHash": "sha256:ca37e15fba8f098cc56b7ebbe9bd38b65372feaded05280435a40d81a2bed486",
          "tavernObservableHash": "sha256:d410d090f56a50c8156f25db380145fce25cbc7d9ef30769a1f11484e0190f2c"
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
          "contentHash": "sha256:25af58e98e892fecc0268b753e9ec91e8e11fcc7e121f00628ec9c54cd7de079",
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
          "contentHash": "sha256:ca5cc0cd36453f4e4919fc442666c6e9a8cc52c920a5b289bbcd5dbca7578e38",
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
          "contentHash": "sha256:b393306b7084d835af039343e0f41926025e9ce1b6c039b84441be26c17c9e40",
          "tavernObservableHash": "sha256:bd8f19139b8eb22caf58b365c07a0cb5f029f45abf39ac305d3376260ae11648"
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
          "contentHash": "sha256:ff946420415976c7569f11f37d3e56a4e9893b7d414c80bedba26ca134bd5085",
          "tavernObservableHash": "sha256:2ff65b6c1dc1119ccf7bc198ff8bb5f52f69a5d9d07111d66f0cf7708126dbd0"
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
          "contentHash": "sha256:d1c7440103fb81cacb65cdc7e3cf7f4153121c9aa2cfc188c50f79901ec0e1fd",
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
          "contentHash": "sha256:b1b7445969ab10ce73b9f243c306a263921571af623e617c49ff10bba4fd582e",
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
          "contentHash": "sha256:c10ed35934c5b55dd2b73b654e76ff205b86fbb17663370e77658042ce0e6122",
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
          "contentHash": "sha256:6fca93b5ea43170248d7b1f4768ab326470483701b3eb6a7944ba845e15d5250",
          "tavernObservableHash": "sha256:c32248a812b7a870615d162817a4c5a768161dfd411e1fe9757bb05f2442bc1f"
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
          "contentHash": "sha256:d6f654858e91eeed374fde9a04fe4cd09d8e00a1451b8516dfc2cc6006e4d02d",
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
          "contentHash": "sha256:909a0e8b70456f271a6506833907583d3559ce96123e57a6b24287ff4718c2ab",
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
          "contentHash": "sha256:6616d9880d1e961d45d0e3d4cb56657a83743a33bba9dd1d0046bce74e39dbca",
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
          "contentHash": "sha256:85bb45581695d6eed730369816003aeeb89e383e46cd16017efce785d8c9fadf",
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
          "contentHash": "sha256:a148bc9c5d091d8da7221755bce3edabc957624de0d078df4880834b10c932e6",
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
          "contentHash": "sha256:efac06f41ed2198b984edf408f75409599cefb27f69c16b809c582a84292c727",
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
          "contentHash": "sha256:3882a809954389b17dd9d48b197e10bf1e43e4056284d805fe105f2e4a09aaad",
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
          "contentHash": "sha256:2aeb6c5ff2a6dabe79cf1b415a9099bf181e151284a9f2641b901e1c49ae69c4",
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
          "contentHash": "sha256:0d0e0a50f32fa0508843c16bf2c50f2ac6e3121a9d6923b151eb56d8cd13a50c",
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
          "contentHash": "sha256:ef3ea3a3bc3d8844e044fc4dbfca983359deb9f0c6a39b1ace731d4c85a5aa7c",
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
          "contentHash": "sha256:b83055118057bee258f04308348a3fabe6d2e849ecc3d49c9777f3ffa9219cc0",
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
          "contentHash": "sha256:d0f51decfea8fd1e1d69301b86877793013dbe78070f39a00b1f4d37e0041b3c",
          "tavernObservableHash": "sha256:0723f20f4faf6755dcddb4f2b4452cad4f97fd703a3dc068c1dd9c5ed2e6ea4e"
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
          "contentHash": "sha256:984bd39105f63f77ce8b9f7c5afd16eb3ee8b480eb7063bd6957d926e51b7908",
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
          "contentHash": "sha256:1b75d1a376a86dbdb78d73e75e026cb79b97161400765774e331a0282b5ecd0d",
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
          "contentHash": "sha256:55789087b0e880958aa4efd953107bdcd902e6b44cccdec07cfaaccc66e8541d",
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
          "contentHash": "sha256:2966b48c85f19689f756fe50a21d9535247d084a9c5b12a02b086d544d1cc51d",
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
          "contentHash": "sha256:d3ef63b0cd058ebafa427a09952b98d8c2c3319881cfc4ee8a8688be2ab51ce5",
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
          "contentHash": "sha256:bff9678d87a5ab1eb2ddc35bf41cc04f7b1df7350f7fcfa82fb60614981da341",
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
          "contentHash": "sha256:1acb59b70d463e488639c9bee4e0580ba42c6e9288487b74bf9707746e72d27c",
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
          "contentHash": "sha256:06772f64f237c97e71066597b7d02e021f27a7d356fa9d04c047c33f20215842",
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
          "contentHash": "sha256:0b834261fa43e49d1d43793bd9b230d56cbebc39d6cb5c1bf5322633ed89ca10",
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
          "contentHash": "sha256:9b9219af861bdf2c21138ffc0f1c933c5374fa43b80bfa148ee38d76df6cc2e8",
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
          "contentHash": "sha256:6fcb87710728dabbe0d616139f3e71d4d69aa1db0b9303a5c6c3face18cdfb52",
          "tavernObservableHash": "sha256:7afeea62caa8e56796bb80e1c84f9cbd67f1208e9a7a01ef279ec7e4be5d91e2"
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
          "contentHash": "sha256:dd1503e177168285c01e82197a8865631debe9749e2676d32278da99c7c9773e",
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
          "contentHash": "sha256:a587f35c89121a93a076ed5d97842826e556befb97a640ea51710acef1f89f8e",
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
          "contentHash": "sha256:6a15770857266a2b8d5f67b99117f58148f48d38c517de23c9fb9af8473af58e",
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
          "contentHash": "sha256:9a46c0941be4ca01f166526cea11f923ceaaf5661330d62e5a3f29e3a3b3d47e",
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
          "contentHash": "sha256:4693e51ff53498d9fcb50d82ef4477cd58deef892e86978e406a709afb1d1f73",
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
          "contentHash": "sha256:aed5bc7a1df95846e87815f5ce7e7643ab3ac40211240f2aa356f574939ee5d8",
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
          "contentHash": "sha256:f3cda5f96ed655ad127bce461cc47c44e7f5bc223794bdf289e2ffcc32566f04",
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
          "contentHash": "sha256:960131ac34a7f41794fd4b75d07967034569d69225d69ae7f4126d98941f6154",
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
          "contentHash": "sha256:4e301a2cd708b9ead1cd4776ec15bb1002cc3e8261a2a4f6f44206cf9b73bca8",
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
          "contentHash": "sha256:1555a08fa5cdb99abd27b11279463dbfa3b75dd805fc68b094af9e61a96a3ccf",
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
          "contentHash": "sha256:e2f8edf90219b0ee6319584800355fa5cc782dee01e435c60078696cc9640beb",
          "tavernObservableHash": "sha256:342b824c7fcec495a25f6c9c491e3d30f29939b906d5938402f7f4ff467dd19f"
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
          "contentHash": "sha256:e2a1772cce3a8a8868537e2fb858c082525a8ef41c0009cdd2d8756db8f5957e",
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
          "contentHash": "sha256:37606c35e2daaf22c14534aa850151580179bab1549365140b78c06faab23d81",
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
          "contentHash": "sha256:bd6fee97fdc927253a392337f0fc2420fce9d2a096510dafc79a5cdc8fcb41af",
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
          "contentHash": "sha256:df2aeea9ca968c869b552e3ba02b647324540e79ee47db66221a8ee541864790",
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
          "contentHash": "sha256:1313c10c31761861f6949ca11ecc411bafea54c9472697ca837ec48dc006287a",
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
          "contentHash": "sha256:4a6abaa385d9ccd21fc74ef3d7e59c0da09a126c7d30c0ae361d23fd2e64a7e7",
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
          "contentHash": "sha256:677429833a44119cb1ad719df3dfb39a02986695c39f7fd0d4f51724c73ee74f",
          "tavernObservableHash": "sha256:a28c880cb573baa019551f27fe10401b05f3f1a4870abd02e50ff5833444fe37"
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
          "contentHash": "sha256:d42ee556b7795584578277f8920f5294ad95e6e4a3f549132424ccb0edceebca",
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
          "contentHash": "sha256:abb45c9297f92c54328dce8157ef7c9f9356720b0175df2dd19a106f3fe3d3a5",
          "tavernObservableHash": "sha256:bf57fd6b593094ab5d1c340c7b384508ff078085e872ecab266ae5e2d3efeedc"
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
          "contentHash": "sha256:c55a458ebb964bc0f20905dbe950964dff349c14a0765dbb5835953c8efc2647",
          "tavernObservableHash": "sha256:cef48150c6a49db757abd98220c57c0bb3a0e746092f1d6397f2be65afd00d63"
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
          "contentHash": "sha256:7f804d215997679d2c73a275e2189a06b0188ee95e5e5376e275de8021950646",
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
          "contentHash": "sha256:7a96ff6df1978aa4a32586203968d97b61279585574d60212425ea2d628f086e",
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
          "contentHash": "sha256:abfd6d1db30cdf4335c4a43a819b1b53e67591ebde2340b962a1bb419db0e637",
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
          "contentHash": "sha256:43f2773dc0859c748fe7a93c8d217de353f954a44d6f8cd374a8ed9669ec3d39",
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
          "contentHash": "sha256:cf5519f2756ea0d544f156867bb12e7652da7da2da69035cb57b3239e381e81d",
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
          "contentHash": "sha256:846c43720bf92dd4df14231261caa225877f76167f88d9ee2a57d3545a3bf09a",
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
          "contentHash": "sha256:c0058a99757b43ef58733ee3ac3185cabfe4d4dd4e6c2e506ded31f1580cb9ab",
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
          "contentHash": "sha256:95a9fbcced117d60b0a63fc4c3ec959ee13701117ecd68bbf784bf7822118f45",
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
          "contentHash": "sha256:aca366cf347b2496b934295711ddba5354d5c7633d4bf0f31102301a82540109",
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
          "contentHash": "sha256:e0e7ca47cab3fa672dd1d6b655ef050693ff185ce58b4ef25ff61f17aa832fb0",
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
          "contentHash": "sha256:a25a40f6ee13c7064d6d247d0e4e1196571cdc8aa6f93380a321bdbd7ab16e48",
          "tavernObservableHash": "sha256:f81fb155971fac1c86b2b3393de1cc6b7d0a8e91bc522b025df08ea906332e57"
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
          "contentHash": "sha256:63fa05d1a06653cd098de6d183b707f374459508efba6d53e2ad371a6f4dd3f1",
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
          "contentHash": "sha256:94b787870fd831afafbf30db9e396cc24b9a0eab30c4370d198058ea510f228f",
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
          "contentHash": "sha256:28f54d8e8dbaaa434b8c2996c7c3687471f654e1f8e60fa0f0268112a54d12b7",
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
          "contentHash": "sha256:c1fa12157cd7b63119ad01bf472176567ff3c96eb90ca66036931560271fe446",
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
          "contentHash": "sha256:db02891d7e6fc3073f5963e1235c588780b046a588cc682c21996920a8b3367b",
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
          "contentHash": "sha256:46a8511638a6b516e343501fe100c438b982be8ea4e6102e4e78e1359bb80225",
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
          "contentHash": "sha256:87a63a10da777490a3e495d48da3e590f096e525546fb294eeb0d84017de8b47",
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
          "contentHash": "sha256:5e98da46a18db9e64d300f1c93cc9af3554417aea78948999b162f1b1f5b35cb",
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
          "contentHash": "sha256:1734572b08bf6ee8a4302ecf228d98e77a5f0fde83f53a85112c5637a67a6415",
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
          "contentHash": "sha256:8e4fe90361c24a2f4244677afe8fab22e6d289a8a537e13ac3e58d361e83b950",
          "tavernObservableHash": "sha256:845edd30dd792a9259a2662e05412cec720b18ab024d5bb166c7df512c1185e2"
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
          "contentHash": "sha256:07aa4049dc832be2a636aab62c3318632701402e011fc1a6b410235c0949ce7e",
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
          "contentHash": "sha256:a41d5bc6797cfa6d7296f1ca78d7a12e59da5dba5646fd93e5961a4d513098ec",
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
          "contentHash": "sha256:1c91e968c75f032f803c7548de36f0d8b0fb749784fe25eadf8d66af61d541d7",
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
          "contentHash": "sha256:7350170e3a9f93f033b4f1fd4b1775505f2e175976d6bea9570075ca7049e013",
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
          "contentHash": "sha256:e821dbe1888723d616e7b576f09043bbe9f74ae39f083146112b6b42430f677f",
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
          "contentHash": "sha256:14e7628ace32b6c8a5b79146840a48e209aa9b4731c2560ce00572d2afaaf945",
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
          "contentHash": "sha256:e6437fb5dafdc0012ff54a05a0f5bdc9ec46d2da52f10f5b0d701435d76319e7",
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
          "contentHash": "sha256:223069a73466b78f4ae121984eb04ee1442d2595695759b473581c742b20a722",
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
          "contentHash": "sha256:b9f7b8bc88bef8ed388cc11380bc1bb0a72c517239f3314c6a6d353b80a7c5f5",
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
          "contentHash": "sha256:ecc71f3e7eccda79dab2950f7bdc7be124ce4acd8d33b79a34ceb8fa046f43ca",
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
          "contentHash": "sha256:21471b91384fea18d04789a1459a1f1c810960d3488dc566050ef67b1ab655dc",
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
          "contentHash": "sha256:8063657c2b5362980c8449fb8d61390a513d8447d4db9e297c4114b3bbf9067f",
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
          "contentHash": "sha256:d118f5babafea20e947b8dd1d6c82ba8b877c9edea1a0ea741f0295aa823a396",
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
          "contentHash": "sha256:a60d274e345c5e8e3474ff32dd6b4947a0144afed4212b13b3635a29322129bc",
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
          "contentHash": "sha256:03c74f96ee61f1817ad34f0d732ec5ca724acd9a192ac37755f0e4ca05a4b463",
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
          "contentHash": "sha256:fcd25c041f1a2f95cd6295c7671a884580133de65823e47570144a1072adc89b",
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
          "contentHash": "sha256:a67e4a3fa791a29202174be9a9f3357975c70d9f24798f8c3fd6e99728a815e2",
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
          "contentHash": "sha256:339e9d2592dcf4406d3c71b7c2a4531a8921829d5b15a7bb8ae5b73185947caf",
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
          "contentHash": "sha256:3c7076014a160243b3041405d5ac2eafbc7c7d4cd8dcc7467797a2c9531ef29f",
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
          "contentHash": "sha256:5837462990fd4105474adb450a6d24c5e22f60245654a69430659d0c7aa73862",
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
          "contentHash": "sha256:6942b6427aca989a2385dd5716584c8b2bfdca9880e40e1cb5b3edec85817147",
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
          "contentHash": "sha256:28dfc938f86d8a03c59c9a87793ac296d6428e3622d1dcfa52cfadf43f2e9cec",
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
          "contentHash": "sha256:60d02545557048ae6ddb212677e56795dc8929d9561ba9440c304beffcb47723",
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
          "contentHash": "sha256:ab99f8d17a3a3038cfa59513226900cedfc315cb2b521d1545b05fd42096f3b1",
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
          "contentHash": "sha256:40a3a4a0f91bd6eb139588cdf5de135c5780a7293c78916083139e9472c3e753",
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
          "contentHash": "sha256:8dc2c4c0bd768ae8253e68ad695d4bb23fac32d72d51ad095538d637c339efb3",
          "tavernObservableHash": "sha256:30ed07df9be2c6a9ad82665d91d9fea8a2cb17fb5a31dea96ffe7c65779497af"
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
          "contentHash": "sha256:beff9f9e8e8e65d25a9102798fa05800ebe58c82367ef7de82e9b03830d82951",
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
          "contentHash": "sha256:b2ecd04e020cc6d53ae10094f74b17c00bdb5bf269d7a670efb95bcce977336a",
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
          "contentHash": "sha256:69f180b419e382583c6bb025d54b6a076c4bbe46da74d772aa8fa4e2065b79e6",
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
          "contentHash": "sha256:63e79e9c7822873f57e0cfa6e305bff04147c958d61cdf816c39466013b82e19",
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
          "contentHash": "sha256:86b4770ba9e93580ca50ab8e5832e71878ff41d4694d0271710321ee35987f1e",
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
          "contentHash": "sha256:f27d34d8dffb93110d352bc9178f6c3f188d21e0b26f039932f8174005683782",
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
          "contentHash": "sha256:91e60ffb7c4c394caca4af660e5e38ac9e6768ec793b313ecd4f02ca08176f0b",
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
          "contentHash": "sha256:83632c9b35e9c1457f676acb081650b13d3abcfd98ded8de9c2007a129294213",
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
          "contentHash": "sha256:28d02fc426c0f5d85ab462e8271312f2cbbc14bdb4ed1fd3abcbc0e50a00125c",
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
          "contentHash": "sha256:9d6778cbda89735089d09d69ee25ff64aa7a97a9d9c0f8a0de42d60ce82791ad",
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
          "contentHash": "sha256:84ec475fdaa3480632e571a8b7995d24bfc194cb028cccc11921b38953417a5d",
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
          "contentHash": "sha256:84d54ba3752102b95c38d2d8b2cc06b7c421110df44b876ee65c82bdc194a5b6",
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
          "contentHash": "sha256:0970fbd7c6d94f1f8c7060e03bf014c9fc498749fc8bcafd1b14fd0cbec4a971",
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
          "contentHash": "sha256:895e180e7f8aa8753821406124653be0fa05a1d2e5b722484848f1a364b6a1ad",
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
          "contentHash": "sha256:de3bb85c3c79846b14bf0902a970dd7a68abfe6318032d0a36410034d1982b8e",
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
          "contentHash": "sha256:829626f7414fc888a0c40acac45a65bd399224635720a7bc6ef1e4e20dafb429",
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
          "contentHash": "sha256:752fb392b16190fc1669f9e9065e8f3b249da0e4bee48f80a0b48e3acb8c76c6",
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
          "contentHash": "sha256:af1ce05eec6c522117b4018bc0b45bf6593342fdd85e8dabb01381bbd89ea4bd",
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
          "contentHash": "sha256:2dab02b1632da16dc8553cce7805d90b151e4455266b8f6990190c930fa3f88c",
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
          "contentHash": "sha256:e08f823aaa51bd4cd2991d7878c58719e16cb45c326892ef70ec3bc89209c308",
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
          "contentHash": "sha256:60750ae26a10aa4fa584ab8510569baff2c4faae300854e0e19e9f6b7b99dda2",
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
          "contentHash": "sha256:244c589b8c3ea7626ab5aa065e9163d299bc812afe4569a2394fbb899db3ab8e",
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
          "contentHash": "sha256:6b4f32360e733d26a827009be82e4bd010111d880f62ca180155da5fd654528a",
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
          "contentHash": "sha256:9c867c852d699e968696cb879c1ee2fa7207f1ef7534a55875c1758e1a5cc23b",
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
          "contentHash": "sha256:9afdd1e0043f9b8f8932d52281be5c447d0131242b4d4edcf67b1387b928c6ac",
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
          "contentHash": "sha256:dfc3a97de4d43aedf177e2e72b4c2fcbe5eb34997fd295c2ba8cac61db4447ce",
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
          "contentHash": "sha256:0c0bd286867c9869f869e020d963568ada01742362557a685bac85d8837569f9",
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
          "contentHash": "sha256:b59ebf8103876d1189e8a89e7d14d52a0751b4b33a362601f31f504b13dddb3f",
          "tavernObservableHash": "sha256:ca1a298efb1bfb8ef5201ef1d62a744ef399672ac6c89c974ce8071247187ef9"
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
          "contentHash": "sha256:cd6020facf21558d874e3558385bf84c7e55a738eecb24c7204dd3d3f517266c",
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
          "contentHash": "sha256:005eb6d0727fad46070676dcad038d62722e279f2900d9aadfd6b23167e6bc00",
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
          "contentHash": "sha256:d3dca8dbe3a90b41db8ce4c16af02f17c1beafc7bccb34d12c0e2fc53accaf39",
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
          "contentHash": "sha256:a60393ed92f4ca141d69e6ffbc64f808dc3b5fd0f41d120a713e52e32fc26b9e",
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
          "contentHash": "sha256:f4de1e949a046db75ae343569c658b34d3ee76af631c9a2a3e8b08e0d62f82a4",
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
          "contentHash": "sha256:2c562fb3df4b919410e252c6e09ce2a41cc2ad10bf99bc2871672640f58e37b5",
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
          "contentHash": "sha256:396f2c24dcfcea87664d9131a0a10ee0e77a13810fcee9377533f81aadc51286",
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
          "contentHash": "sha256:e675fc87b2bc4a764914868db11cc2fa06f0710429dba676b738bd2af805b749",
          "tavernObservableHash": "sha256:479c9ce60d320122eaf9b1dffb8e60fa4869ec2461a0b339170908020c1d6620"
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
          "contentHash": "sha256:0f60825bc0644d93a452d7df8681513993a956d47ee3d56f934805a7ed3b28b1",
          "tavernObservableHash": "sha256:3fe5e28bee190d2025a7f26b0301a12219bbeb0bc782caa3c185c2fa71a52dda"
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
          "contentHash": "sha256:ac62d9b49eb7b61d47056aef36bf659223d58f429a43d5a7ec7ba6d28acd11a9",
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
          "contentHash": "sha256:60bf6cdb65358a3d28236f2b484bda8e5cc24b02e0ef79a62ecb755de38b170a",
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
          "contentHash": "sha256:5a7cf5fb2a942d7c19fc5f181e5656f3992b83bf6bb3e6d871cad4fb64130e50",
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
          "contentHash": "sha256:77a3041c6c8cf6862ee9bd64e123250c342a7f6e65489f619b278b82a60616cb",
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
          "contentHash": "sha256:22beb4a797fed72254605e3da2de09b498d44e8ac1627cc8dd01513991c29a32",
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
          "contentHash": "sha256:7fb27812253dc56095ba9a2a9a22eb3c9defd7f54424dffaff066b1a9ec5c429",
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
          "contentHash": "sha256:5f0ac0d9e6ba7c5d697b852412c147ea04ca02b71d585e15b0a082d005d18d45",
          "tavernObservableHash": "sha256:5167f9973483fc0edea3aeb82436e78c9deba5aad207aede7d59c9f06d1a12ba"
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
          "contentHash": "sha256:1ecf69d947943a03dd41f9155ffc42bbfdcccf03b4b1d4d4c39572fa5f7983d0",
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
          "contentHash": "sha256:26b68ae32eb2be889b57acc42508f102d218f9770d3af25c7587e5bdc1ea9fda",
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
          "contentHash": "sha256:4b77fb65f8125a3fe138c66a4fb272683948a309b6c4c62fab2c47758cfd7307",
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
          "contentHash": "sha256:f13febf0594899d57b2d8a7010fe260ab73d623e411853995ab455d78a91d493",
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
          "contentHash": "sha256:cea89b18f750f85cd57f89ef4f27d65b60a72f4c1d373d0858e1348b29fa7d0f",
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
          "contentHash": "sha256:dcf1e24f9b1015317cc2edfa2ee8390ee577bcabeffd9b1ff3888c22527a1163",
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
          "contentHash": "sha256:1a8c139e6ec663603fd83b8dfce0449905fbf97e0313a3c32a5ca83958461775",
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
          "contentHash": "sha256:43d3f43a7696e4489771893999a1191a40fc4bfeb4fdf7d1530e3357775a2644",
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
          "contentHash": "sha256:9624b4399ead6a18bdbb09506bcb3ffc71df58a60694c8c58737875cb36e01b2",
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
          "contentHash": "sha256:34671ef781688d44a6b5dc54830f3c8b14e462e0fbe8541d17558497fb3668e2",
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
          "contentHash": "sha256:a39c5033fc3d3c641e956559346f8c4ddd48264cd37a326faadc77fc4828b981",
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
          "contentHash": "sha256:95ae307191d58c424560e1858403bf86bc4050efc656a79d085ef493503321ef",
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
          "contentHash": "sha256:57ad87164f02136b66d3c8b9d3d811620952ff1faf4c456ca9032f303493f6ba",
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
          "contentHash": "sha256:499118b16851b5a3be920aa34bddb6c78c447959cdc551037b355a205f4a9c78",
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
          "contentHash": "sha256:62414f70d7654874bbbd5198220f8f800d75460ec45759738c55aae157e2449b",
          "tavernObservableHash": "sha256:003d7c1a3ea3c897edda68630b724a35c832500bb248b64115e5733702bf56e4"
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
          "contentHash": "sha256:f45707677b6f73243b1f56fc8cea90276e7682b29748408f6cbdc93db1cddacb",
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
          "contentHash": "sha256:1b6e1476b837a4c2a3faffd7211e4ca3dc549e5410263fc8f99b1d02a251a08d",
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
          "contentHash": "sha256:027994dc4cf9c2be0d8600a7a023a920fedfd670a77e435f0b38f4869bd9320b",
          "tavernObservableHash": "sha256:89c927beb8e07775992e3270a7138643adb4b247285fd71e782ae1794c34f631"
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
          "contentHash": "sha256:973bd267882b115fffd98790184a7fa61e765ca0c2107eba36b17fd91438d324",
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
          "contentHash": "sha256:f2a87cb7d45beb75303598546c74a3e26f57f07762dc9c23520b0ee333764a3c",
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
          "contentHash": "sha256:a8308e5ac6670772af897581cb8ad88029a0f7df07ed56b0c7c1f61128c6cdee",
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
          "contentHash": "sha256:ecbe3b4155b6a1999adabb15aaa2d75470ff58e5c6388d4904015669453a96d9",
          "tavernObservableHash": "sha256:41856cb3f5dcb8ccf9a9e49e694a581430e847e253701f0db3c06536a94a33e3"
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
          "contentHash": "sha256:d70b22c109d27406f50acf8bddbdcc4083eb23553039fd103053e8707b7469db",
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
          "contentHash": "sha256:55593bcc97dc07ed8c0b42afa4cd1fc47d8aaa44d7c04c41caddc3c994901d8a",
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
          "contentHash": "sha256:cf68ff3afeda310fb3eab1bb8cf858b064d7860c7a62496d816e9de136aafa69",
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
          "contentHash": "sha256:64feec0a2db974948c932251146938136af6843249e4ecc9c48d2cb7f383ac09",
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
          "contentHash": "sha256:a7edf157860555275c26b02b1c62c6e85e3b65220fc2138574871da9b4dfc14d",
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
          "contentHash": "sha256:ac43e0a41e8404e689d1a6d7fb515e2f6c85cbc583b6494dcd1c40ac3999afaf",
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
          "contentHash": "sha256:0d1f2392217e8fa6f1789a8aff552edece8812c89a24103c18e9de695a9a0775",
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
          "contentHash": "sha256:1abc646ae68fcff1960e419bc830727419f3438d49da8692b307dbeb5d1d4bb5",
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
          "contentHash": "sha256:ffca3d4170e3414456b3750903ccb81a10be2d237625137a8729f144209ae1ea",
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
          "contentHash": "sha256:95b6368bdd0aa34f4250d53eb72524126dc52bec772c7cff79cd71fe0537125a",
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
          "contentHash": "sha256:a8e6d3b720165698be0df74e13d366df4e9325bdb2a846574f1c841be2239cec",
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
          "contentHash": "sha256:57f7d6c4271efb9c131da6672e1b139b02d7192b07f24985383d560c1925a174",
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
          "contentHash": "sha256:81e8e48226133b6a961fb17e7472cd7c83f2e680ee2b2a18ba9baffa2c227be9",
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
          "contentHash": "sha256:db4e8c7cef6ed986f40ccde42e125a50b05d7b82d55a076ccf5f429d352ae7db",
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
          "contentHash": "sha256:852cd0f691f4887357b67eaceec4742c06cf8ff126d6874416c7a8e47d29ba7e",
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
          "contentHash": "sha256:456bb7fd888c8d9e23d3c7a33ddba554d4ddf149fa6f1c0ae7f45ca48a349b1b",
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
          "contentHash": "sha256:236afc68b290a1df0989a814779323b5fbbe9199998d03f43b2ae8ecda0abf7c",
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
          "contentHash": "sha256:8d8081b034262aedc62014a4f30163b75ddaf17b8f2703da71e79a9de3f978f9",
          "tavernObservableHash": "sha256:ef604b40669eca38826101a5f6becaeb7dc5204c473b2c98eedff72c763e61ec"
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
          "contentHash": "sha256:5c38d7236a76c4496a5d8aac6b7b6b54d905131431c314e392dbec8d9373ad0c",
          "tavernObservableHash": "sha256:aef521b21514e06b2ead8165fc5164543710298ce2d3392cb5e208c38165d217"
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
          "contentHash": "sha256:c97161da3835fc6170dfbba3cdca60ae2ef6e26b276728cdb4b000c6ea315f83",
          "tavernObservableHash": "sha256:1b41684b9116ce9711cce92e341d70e1c11a01e0840231e7f025a63fcc7c2b8b"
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
          "contentHash": "sha256:2b0b3bffa5083f033860bb5e80a210f97f724e23bdf5e45a722f387135d0bed4",
          "tavernObservableHash": "sha256:4627dca7bd3017a26cf97316e5614396bde046a9e691ff464723c61dee5e7c50"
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
          "contentHash": "sha256:7be6d61b6b30c17053bb0dac763ac23091af94d30dda1006ddc82036f6519e06",
          "tavernObservableHash": "sha256:2d1db90190314d313bbb281560f48eb0ea6539c3bd61f48bc76df9f089cb8c8e"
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
          "contentHash": "sha256:a30bb15a2734010ba69c501e916aeb86c2c497aa87e1ab1bfb845fdf90fa44dd",
          "tavernObservableHash": "sha256:265c39f25e81379b06005d5f870fc7645d752661ae3619e67738c57c79c53a7f"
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
          "contentHash": "sha256:800b16e142544351f978dd1abadd8a24d65ee44abac95b182e44ddf4dea49812",
          "tavernObservableHash": "sha256:6f2dcf6fffe9b9d30ee70133958f35e68f6efe9ce6fe8b32f1733364fdcca604"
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
          "contentHash": "sha256:5d6bd7400809997e8789bcdefa39b80b36f0933b05de2a4301c45c5e4f1c5c3e",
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
          "contentHash": "sha256:2f33a0791d1643c5271eecf57f62cfb2f1a41c63a3fb2f61289f11be8853107d",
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
          "contentHash": "sha256:4ef7c2c4f572e149bb77f890a3c64959e8417ced1205eb8a9860df4fa32a3bca",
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
          "contentHash": "sha256:42052f0c0ffa049af2b2eb4d93e81549fa6d9c70a8b85ffdf626a6c1fa8710dc",
          "tavernObservableHash": "sha256:4e37a95649ef3d29c5c50cb8192b6de72418d004349b154c0388cbdf4d86b275"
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
          "contentHash": "sha256:bdfef6c0b2a9e28ba2ff070bb3612885f9dc77eb91f0716abafc140fa4557d8b",
          "tavernObservableHash": "sha256:0560a861fb346fd8e093665a8a6cdd59012e4082a8c626776f707bcc16f536e7"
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
          "contentHash": "sha256:11cf5ccc84ea3fab78a9487d1079a183088c799b3764a8296071d8592b26d8f3",
          "tavernObservableHash": "sha256:8e69fc4131796f8b673ada893db7b2cbd1a9610d66c04f06163f690117a99e05"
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
          "contentHash": "sha256:a8107b738a8cdccdc60f8391f3b760c15585cc946968dc1d5557ea011838d6cb",
          "tavernObservableHash": "sha256:78ce858d3b34244e0bd397d83925346e89e21cf63da33e3621a9f33f77a54230"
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
          "contentHash": "sha256:43d7c5663a02c2eaca0ef134e202a6b675f859ccc903523a5894714b435dfc34",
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
          "contentHash": "sha256:7ee0baaec9a3c845903381cedb45231934a41a47d931ac9140b14b9e119301c6",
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
          "contentHash": "sha256:c619db07904956170ec3e0da146cd787febb3178b15706f45ad1341ab06769df",
          "tavernObservableHash": "sha256:2fc467c3be6d704cf2c0ce002629e37f658384a26a382168232278002cb12beb"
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
          "contentHash": "sha256:1389cc535f9135962fc94dd1f464b539ed5e89a77032d3a834e3cc65fbc59533",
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
          "contentHash": "sha256:938d0a4bbf1d5a499b187642bade2ef1243d6d747308bbc0af33c8c79143c4e4",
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
          "contentHash": "sha256:1168c65989e34ef7aeaaa655c04416d98463f71330e65cb0bd8661ee3918ed61",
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
          "contentHash": "sha256:06e3b6464672a50aeb094bb11d3328c060e52f895f47de8ea6fc4485929a7f03",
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
          "contentHash": "sha256:8c1ae681cbf050ee6d54ff85a75b850061a630a241f8b8c3a7a0136d76722e83",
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
          "contentHash": "sha256:6cd034791bead35732ddb521cd215a97b83d813f2e3f9551a0322af59fe5b3ba",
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
          "contentHash": "sha256:4e6964e193c287952e2dc5bc839e06e0d9f687555cb5c17c376a129a2518aa34",
          "tavernObservableHash": "sha256:da048c30f21185c5f09182df7ce454fde378c835806e3a5c7ec860fefb811058"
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
          "contentHash": "sha256:04babf9c50f2f224e833aa873227771d6a4ad0c0c20ce8f9a2f29c271baddaf2",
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
          "contentHash": "sha256:4651635509122609e84bcb8db0144121ea655ee6f49b5fe69a135d0d9ea7a6ac",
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
          "contentHash": "sha256:ffb0d00a7fb588f6b13ce7bff35309d5d738eb2a398f59cb56d1e7a888c11294",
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
          "contentHash": "sha256:fd759ecb51349b32bb94e6936f7cf1ec2ef6405832b2938097ba1d918a340c08",
          "tavernObservableHash": "sha256:e63f8a4a30b093b99fb731e8af4c9923c125fc1bb3c726093f62f480cf439206"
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
          "contentHash": "sha256:31c9817b8add8511bda2569e51058fbf6fd709e958596b9789423ea660249527",
          "tavernObservableHash": "sha256:af8291b4c9cdb5835cf3a98c666d40563b1700429246530be748223a0a4c8f37"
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
          "contentHash": "sha256:37bcfffe59cbd97992a251298b5cbbcced36f92e6e7013ecc054f85898768252",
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
          "contentHash": "sha256:9eed3de329b27a54b0726a85e20b980a9d91d5cc87c9937cc18a409f9c6ff45a",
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
          "contentHash": "sha256:bcd9eb6a01526feb8ed619a6e2670955d591b3d88c1836952d03702d674af415",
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
          "contentHash": "sha256:3a0c4a867ea952eda093b4d7547a5a45addfd9616e0be741e00a917277b65d79",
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
          "contentHash": "sha256:3d6f45833d65eedceb91d2211b21e5538ac0c7e20ec0688e6027283b132a81f5",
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
          "contentHash": "sha256:f962b9a8fd339eb1f078ddd496de21f35b229cb651e38bfb90804b0e800d90e4",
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
          "contentHash": "sha256:3eb2c69fa1cdb0a8e1a88cc68188a2b8a8d8cd6a3325cbb5d50ce2e42cb84f14",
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
          "contentHash": "sha256:c5a9d92c2e3a908a95dab92f68221d690799f10949dec66ef90f5f6e5972f86f",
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
          "contentHash": "sha256:3d43dd9d1e7fc24d0b904debdf6a2b0ee94d1cc33713961d22b18f20f5ed9587",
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
          "contentHash": "sha256:eaef1d205b9540529ed5fb661611c3de19838c5da02ac05f87f18271287ee8c3",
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
          "contentHash": "sha256:25cb3ea5d42430b257ea1adfc7a349345144494ec61c77bad468d5fdf4ca0b8f",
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
          "contentHash": "sha256:9f121fdab46bdec6a253caa09d83d5d6319160c25db357c4998674c7be739dfc",
          "tavernObservableHash": "sha256:757be99b3fec7d33f249336757d6609aade657b13f47316e50ca16fee4499399"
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
          "contentHash": "sha256:f54936f90288b8de12f987d5476facea308ceb6ff8d2239003f3e2df6adfabbb",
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
          "contentHash": "sha256:5227c09e47ea72b8a9e30623a45012f9cc43beeb5e1198c969f829e98bc0c8a6",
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
          "contentHash": "sha256:b560b9ae0d927215ec49b42b610a9e9f5822a57464490a16aa8248d2c74192db",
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
          "contentHash": "sha256:503f22d31bdcd840ce9c9fb431593860f842cd3808897558006b7394a8309140",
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
          "contentHash": "sha256:01e27f76a2486882556f857831a3afb281f83fa2ce3938eedb4d4b9a66fabf38",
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
          "contentHash": "sha256:c2104df11acae51a6a4396a84036f636cc3b777a56dd60f8b51460ec9c7a8d38",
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
          "contentHash": "sha256:c90cc5cb242dd51d340fe43455aa39cd984eb33133376d06aac43e2247a687d0",
          "tavernObservableHash": "sha256:8780352a45ed6fe5ba5d31ad7edd16682171f7ff621b3cd138b0f89851308ecc"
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
          "contentHash": "sha256:246cdec175ba0eb012778d8387a1a57067fd2bee045aa2b8b69c40d295064684",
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
          "contentHash": "sha256:78f51e813bdd66e48888dec2de387c8f46ee6e66833c390ea1d939d3e083f0bf",
          "tavernObservableHash": "sha256:defee0813883bfba3d2ae2826395e507dc660b098e0a9d580e631f08c7634c6e"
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
          "contentHash": "sha256:2815aa0414f5dd20cdf796a6d5fe3d799ff3bbf552e94e05ccad3630c783f7bb",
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
          "contentHash": "sha256:ea84b0cebbe91d21a8e83c0fed20a62657fc0413775666c263c22bcaf396821a",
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
          "contentHash": "sha256:65a1f7668f10cd3d534254c5ddd084674cce85cdf9b94736b218c35b4a78b8fb",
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
          "contentHash": "sha256:177226f5358dde33ad49b969249b3f01ff601a3e718c1f54cc3c0d43aec26071",
          "tavernObservableHash": "sha256:32ff953420d61325235ca0b61495349458fa56beb23e7f100e98da90110f111c"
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
          "contentHash": "sha256:0f14a5ac11a859836673df54f347865681faa3fd624746ae047e70cb4d6ea55d",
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
          "contentHash": "sha256:17f64b020cf09b91f775bc5bbcc593788381a8ac4f46df97a20c3a5059b1b4fb",
          "tavernObservableHash": "sha256:10bfec8d12bf72f25e0835b95e717d489a75e4076f18bde2db2f17cdaa18d23d"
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
          "contentHash": "sha256:f49c71f728f3eee62735284df0967fdc92be56db49166986ad730269e76085a8",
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
          "contentHash": "sha256:2717636ece8caffe82f8dac17e4b7513e688af4113ea0de3dcaf0044185f3241",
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
          "contentHash": "sha256:da695218c0c969b9dec7369058be20dd441f477f9090f8797acea33486590299",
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
          "contentHash": "sha256:25cd44d7466853af77939276198ed051b4c911abcbfe611935e5af2b7c23ea1a",
          "tavernObservableHash": "sha256:7b25606e1d67075549ddee6f0e0472cafed8e370dd6b67f09f5e229369693495"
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
          "contentHash": "sha256:268b9fb46b78c96187bbddc026903ddc69870ad4c91bcc0c42c31c13b94e348b",
          "tavernObservableHash": "sha256:36263c7429cba00a304e152e874e91d4da8a46b2d61526192d737a70acd129b7"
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
          "contentHash": "sha256:76ee68c969f830b9b6a30f3b71f273b627db8e2e8ae99187c214844ba1ac8685",
          "tavernObservableHash": "sha256:fd260d28be45f2bdc9f65e67f7bbd8f1fb3f17b6ad3cad00bf5cfff6ce356610"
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
          "contentHash": "sha256:f5a14b49e8360064aadd202a1acb047185d8ee3805108cde6eacc6d56fe1c8d8",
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
          "contentHash": "sha256:1accd37d9a4886598bd32adb41418700ec00cd968432293f982cb95945e3044f",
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
          "contentHash": "sha256:b2810a28f49ce939bdb97aa38b51b7ad513ae38ae9b3a2246943eabd14b89833",
          "tavernObservableHash": "sha256:7f89679e230b94eb8212aa37c22c20d55203614694775efd44410034029b27f7"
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
          "contentHash": "sha256:93815a6f1f5470cea743b2d9cb7f4607d0f9f8bcbfd8f3b4d58eca882ab8ca5a",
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
          "contentHash": "sha256:46606a1ba461700700a634c2b3856f8055b3600167ff7f38466713f2be01f3d9",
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
          "contentHash": "sha256:3566e419b70f49ca69a3104e2cb3c66ce574a29c4565ef234084787302b1af89",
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
          "contentHash": "sha256:67fb68a4c496aac79c4b7c5b46e9a11bf0f50fae23cfd148b0d9ff005023efe7",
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
          "contentHash": "sha256:f2a02cbf155e223dfbdc2546b5442a42605ab05be5e69c61deb3490766317463",
          "tavernObservableHash": "sha256:0a28283b2e8ae121729905b57a231a7629efe5c546c9c9474219737ca3cbdf2f"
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
          "contentHash": "sha256:207cbbd55e362ea563cf9d8d1cea91182a34b64e613b9765d3ecd4f5afc59d0b",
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
          "contentHash": "sha256:8aa26c258dcf298ae33dcd15a5a4d92e9a19d65aba48f8c3661f9613adb16043",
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
          "contentHash": "sha256:189511d4fb326ead8c457792fa6793bcfe9a19ec0e54bb3c34a7b50c9401f46d",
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
          "contentHash": "sha256:78e3866f5509a263cb9aef6e8841cc379d7255d8293935e9132d61bff607cef2",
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
          "contentHash": "sha256:2509f0e04f95aed71f24ea43d89f443eec63907c2e1608188d4e30706171e3e1",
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
          "contentHash": "sha256:e3e868e843b5e2f64cfa02d5e2c15468ac6339e8aaea11233a17ef980e009cff",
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
          "contentHash": "sha256:bb5edbd6661edc7093358e73254bde09952980a0e960391935edc105787160a4",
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
          "contentHash": "sha256:b42ee807d78a969a58d4e10582ee68b458a9528e9f9c1a15ed1c5e3055433735",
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
          "contentHash": "sha256:01f8b917805c76d3757b2edf524bf31ca7bf4a9b8f15a23bd051bf6202a5f0c4",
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
          "sourceId": "6c600101-21fe-4bb5-a8df-e78bb0930688",
          "sourceName": "MVU状态栏",
          "contentHash": "sha256:cdce1018f8b972eca66ec3538884c66d8c73fe98e137c7844e812894dbb699ae",
          "tavernObservableHash": "sha256:207669e84443394c29f36fc830dc8215a17fb029dcbb12935b037eade6a88486"
        }
      },
      {
        "entryId": "daoyuan.regex.吃鱼_mvu状态栏_v1_9_5",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "003721a0-476b-47b6-bc87-0967f596bdcf",
          "sourceName": "【吃鱼】道渊状态栏 V1.9.6",
          "contentHash": "sha256:f7c7efc4775f9012b5bd8c7f35977bf753bb2742d5b9ecdd2d495eac856881a0",
          "tavernObservableHash": "sha256:dd8191c915ebccc42c6113b070afb020941355b777fe0b660f008ff906a11ff8"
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.6.0', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>",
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
          "contentHash": "sha256:407243a42b558f2a7b3e0a438e22dc97c074a4c832f682f3ea11d110b3d6ea61",
          "tavernObservableHash": "sha256:254a0368b4479dbdf919081316600b2bdadcfad37f78808e9717c0084924fae9"
        }
      },
      {
        "entryId": "daoyuan.regex.攻方首次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "2942f9e8-c1d3-4b99-9e8b-87f6cddec011",
          "sourceName": "攻方首次判定",
          "contentHash": "sha256:2b8b90386130f109b436629b5204df3bf71634868053637fa4fcfda42a57ed3c",
          "tavernObservableHash": "sha256:73229a275b54dfb1e2a128330a06398e8f82c4ecffaea7801a496401d69bd21b"
        }
      },
      {
        "entryId": "daoyuan.regex.守方二次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "3278c303-e2d3-4a63-8e39-dc004d971c15",
          "sourceName": "守方二次判定",
          "contentHash": "sha256:519c2fd8d9fb7f24a123995d6441f5e92b4bf432ec8b325a4374064ebecb6c63",
          "tavernObservableHash": "sha256:01b57b687e12c7e4af1ddbfc2aeea12dc896d0a34e6a0309f0fe93b673871599"
        }
      },
      {
        "entryId": "daoyuan.regex.守方首次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "8ea4b56c-a4bf-41fa-b833-786afe6570d6",
          "sourceName": "守方首次判定",
          "contentHash": "sha256:de3682adf6bdba388766ea41bce50dd40802e81004957dd00e3dfcb076ca2027",
          "tavernObservableHash": "sha256:f00c721bb157c2c4026485843d576a896c919031ce076b87725f2392ab6e4665"
        }
      },
      {
        "entryId": "daoyuan.regex.攻方二次判定",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "62e435c8-9b98-443c-91a6-c68cceddc17f",
          "sourceName": "攻方二次判定",
          "contentHash": "sha256:9219d9daf8f1d4f55a22c65aa5c3e65e5e7fbc9fbac813d70ee4ebe9a7c74d42",
          "tavernObservableHash": "sha256:300e58a7d10e401b10a083db65ff39646adb924f5e83b3ef15a85b880defc639"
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

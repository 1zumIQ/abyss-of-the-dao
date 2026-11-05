/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
const manifest: unknown = {
  "schemaVersion": 1,
  "data": {
    "coreVersion": "5.5.0",
    "source": {
      "catalogVersion": "v55",
      "formalName": "《道渊》v5.5",
      "aliases": [],
      "contentHash": "sha256:518e9cd4ca108b343be126299847d434f16acdb05645cf6a0a6fea3ce967cf89"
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
          "daoyuan.regex.仅输出最后三条状态栏",
          "daoyuan.regex.不输出思考",
          "daoyuan.regex.隐藏_天道判定上下文过滤",
          "daoyuan.regex.xml状态栏",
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
          "contentHash": "sha256:9d4caa47611f3c3e521167b4d5a19a0cbc6931e3cf5f9b27cab54aa654251060",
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
          "contentHash": "sha256:f73e51d25aececc6371c4afe3f4e83a249d79bf214b344def8ad852d2fd84f46",
          "tavernObservableHash": "sha256:b72297af402bd2174c7bd1f4a0e4827e95024a923c173a366f47f65719353548"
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
          "contentHash": "sha256:6c9b20b1f48376b07384bc6adb7de22f07bd11ae5680548e53ead2f3312ea50b",
          "tavernObservableHash": "sha256:a7cac453ec81107d0033f983e9ccb4eaceb8a400719547c343d94f01ef077add"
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
          "contentHash": "sha256:8c4c82c949927473b22b95ff673675d2c8bca3dcc7dfba4c8533172a7f204e2c",
          "tavernObservableHash": "sha256:a1137f71966e578045fb71e7f9588f6f7d568b99ea749f0b2269ca6b5f6d5b44"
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
          "contentHash": "sha256:cef14575505584a1e090d01a07c57f25a3074cbbab865b5eac22af147099d017",
          "tavernObservableHash": "sha256:4efb589de0f4c5e8caed43b0fcc3bb2e5cb72871d909cc22290302ee8532801b"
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
          "contentHash": "sha256:5cd1b155ec2712d6298c161adb7853fa1835fc77a279edc62100c19a61790c74",
          "tavernObservableHash": "sha256:059aa04acfebc7508abc71916472eaf64d29af4689571b2b704e35650b87cc73"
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
          "contentHash": "sha256:39541da032ff77d9ae6e0adfe8277412b6f3aee2e8eb60d676cb1b479733b9a2",
          "tavernObservableHash": "sha256:652079f48ed45820e1893c4aa58590b4e59e3895704e53eab6eeb053198b7af6"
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
          "contentHash": "sha256:b82f2b89443fceb5fcb2e39e1f10a48a44660becf15ae64d1b2c0bd0b2d47fb8",
          "tavernObservableHash": "sha256:344293eb3d2cbc2d7cfefebb20e0833cd61f42b240096847c116983fadcb626a"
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
          "contentHash": "sha256:4b2f421cc053343d106cc1e3f7f37a104ef8471e70141a1b976a29f80585ed98",
          "tavernObservableHash": "sha256:b25bcafceded5a9c8ff1d290b19f9784b3f6c2fcfdd685050a0795180781b8fa"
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
          "contentHash": "sha256:95d54ad94240c1ec791ad167014d75007cdf0d1d7476039625218c98a14803e7",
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
          "contentHash": "sha256:15b9617af89d0a29bb20462ea9759b4fee086f44c23d06970801509fdaf45c62",
          "tavernObservableHash": "sha256:9030bf9fe8cef140bdb572327e2060a001fe84aff320800401aa01c78bde096c"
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
          "contentHash": "sha256:f6d517886b40297150a453cc56da8cc012cad19270caeaae9c49f5257c768a88",
          "tavernObservableHash": "sha256:f16dac9206c85bcd3ba9572a2900fa35e7f783a37b3678ab266834f3e6d9c8ec"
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
          "contentHash": "sha256:b9577acec54ad18f80b71085b60905ecd27a454d9837ed588d8d4e365731b4c3",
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
          "contentHash": "sha256:98370e1268c5e56d8b8a62b797861c8dca525b74caaf3cb75d34c0c9f93264c6",
          "tavernObservableHash": "sha256:3d0d3ad8512b373120140bcf2d44c36b4433cecbb3def7e0a82bf1116c8d7e2b"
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
          "contentHash": "sha256:d860cf1f6fa705a6f8bb1ab2a3c7ff8f5bc61aff62ac6c757906ecfe89572cd6",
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
          "contentHash": "sha256:dea3e1435d1add638bc4513c2a145b161e4fd8a755bad31cc95b81b58017b64e",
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
          "contentHash": "sha256:f19e9e66bcdf4fe7fa698b5e722e08968d1c1c45d503627b384962f1735745df",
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
          "contentHash": "sha256:c8b40271550afa8b35b5457a3c46a328b1f266e68ba16666bc8186b2ad4b6833",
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
          "contentHash": "sha256:4cb73b0e0d5c2cb838a79bfd16209a60f01876243ba911efa70699ced58a6c26",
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
          "contentHash": "sha256:acdc69e726a0ba4d65b02fc1b514800c44bf7dda5f73a45c0fbf77803eb87b2f",
          "tavernObservableHash": "sha256:990516b4caeed0114c34301b3a2bd549fc343c1c7f03549e00f3a647e0b0b6db"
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
          "contentHash": "sha256:1c363ea959da5d51df4461dc8a5fda18dd5ddade991527c89b8f390935b4c970",
          "tavernObservableHash": "sha256:e15ed4bf30e825354158d9967bb944b3ea2c1e0e0542986dea6639b88f1c5de4"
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
          "contentHash": "sha256:69ae35e00b03f9eef7e04ba0b0c960f9712a79ffb825e2d8a8f96f7b2c3145b9",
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
          "contentHash": "sha256:dfc96dafd315635f01de3fd8988e2437e61ef384b35af455706179d0ffad069b",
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
          "contentHash": "sha256:2481b6dedfc419be3758b18a83a5cd27c4f5fd1d5249deb62bc9b5cc91d458de",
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
          "contentHash": "sha256:bde2f26d63a3ef0cb7007513b5e4342fb50e16654ecd30978c2665045c3d7425",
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
          "contentHash": "sha256:0ae7d08c7372d3031654166eaf9a3cee96cd3040ca619d8b13242b175a312786",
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
          "contentHash": "sha256:a36189df88a3de8f34bd78ba1151be7e70e5ddef65c20c4e786d6aa36d8043b5",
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
          "contentHash": "sha256:e44af2c521933fbaf346e275086ddd8380ac509666a49c8992894a417daadcaf",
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
          "contentHash": "sha256:00d633f20e8e42f86e26970974866a83876463eb10798e02fc71c092d64bd3ef",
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
          "contentHash": "sha256:1fac9e3aae219460e77bf5eff1f14aee05bd7ff184e3d03c318847a4b78a8ae3",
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
          "contentHash": "sha256:a89d1e4a70648254f2630a1d5e2d14e342061937e76023eb4b7aafc4c07a59d5",
          "tavernObservableHash": "sha256:5a72a13029743374d465be4618ef58226a076fa97896c923ec7885d2fbe4d94f"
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
          "contentHash": "sha256:aed4e7b251e203c2a0e8961e16d510b4225be27b5cc3a364388b6b9d341289e9",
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
          "contentHash": "sha256:4f8e94c00448e540acef96bfe7c8e068d433865adb252efb1eff8c299aada157",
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
          "contentHash": "sha256:c0ca31df1aad8ac344aca3d12fd494bd95e715b7de034c5a49f43ed7758e6cd6",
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
          "contentHash": "sha256:632d972de2b740c94d3d33d26a883f0eaef0c7782f72e155cf2b94c9eb4d29b9",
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
          "contentHash": "sha256:999a756faef67f66c3abc9e38566d2ad5768c3a4deaf9260d33339d19581514c",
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
          "contentHash": "sha256:fa4af8cd2dba28c6f3bb046b020479b5d240348c6d7233e292f0199701506ea4",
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
          "contentHash": "sha256:43b07104cbe0c65e3c354abafaa639d6c6a66af3627f12751dcf9d20bffe3004",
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
          "contentHash": "sha256:43c1a3db0704346bf7031cf4f7e31833a56fe5d3d2e05dff4f496af3f0d418b5",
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
          "contentHash": "sha256:d34ae4892fea20e4d9ef5d29f36560515ecb106102c63ed45f2afbad1e8f32eb",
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
          "contentHash": "sha256:d8fdb8bc9be6a3f51e610c9369b324973a3d80e5e3fc061598562065b9e96fd6",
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
          "contentHash": "sha256:83bf8d58185cf41087716210e0c13920dd1c4976118489855a03e0bff3b00eac",
          "tavernObservableHash": "sha256:63c00e955ee732ec32485eb19aa93e2b73016ff3e5b85ac83ca679fe76fb8ad4"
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
          "contentHash": "sha256:601472ad3c81ffc1bcdb8b63a2e092b78d8bfa314df290fcbbf2be5954d3c050",
          "tavernObservableHash": "sha256:7145f25e09596a11e73acc186d49796a0fc4642ec6fa8e8673c04468e46f5b6f"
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
          "contentHash": "sha256:82d465a694c53381305857021a903f0d950dfa4c15af1cb0bf68e7e6c2421a43",
          "tavernObservableHash": "sha256:9282f647521385fe7f841301874b0d8ca6e6a6c416e8fd319d2ef0e3ef62ff29"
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
          "contentHash": "sha256:a1ee96b5783b50ca7b34c608d97f237229d00806a38d763047dc0be3aee581d5",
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
          "contentHash": "sha256:f84b4a53c9697dab62293e809f7904719682e7e0459e383ff95b5095450f18aa",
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
          "contentHash": "sha256:b6f72488d73cd9e05514943a0c22026abfa0934f8e6fa8b64ecf60b99ef71861",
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
          "contentHash": "sha256:dc331b0f39066b626ed114dd36ed8df893459f69e912b136f864d94a06d34d01",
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
          "contentHash": "sha256:6dd9f450a469fa335dba7ca140627808b8651cf85472111a3b3417af0c97e996",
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
          "contentHash": "sha256:4fb5e9d325ca9e5b0552d35ccf688c8c3245cbffdd0eb6b94527c14a8b57b7cd",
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
          "contentHash": "sha256:93b703eaa786206149ec49d58e107ae7d5e56f76d53e3dfac76458d2975c1de2",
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
          "contentHash": "sha256:d3fe2bada79da8b30dfd35d006f660db7913b7eeee212cde308007c03dd61d79",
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
          "contentHash": "sha256:573d3c99935cd351e20af697d5af3dc5394146febc23163c8ad39f6ed0519113",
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
          "contentHash": "sha256:f69c69785f110e77bd318ba7d3cf09bfa85ed6346f2a57aa2642eb6db3816b03",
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
          "contentHash": "sha256:0c932989e766cde3e1ba96d3293cc467381a2c9129deb0d69f8f3cde4d48dbc4",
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
          "contentHash": "sha256:d198d0ec93b4dec3179b3ecd7cfc4b98613dba9e96fdaa539627437781c48880",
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
          "contentHash": "sha256:944fe6bf58decb1fbccc7a92c6185cddccdb01690d281ccab1e826eb9d2bef58",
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
          "contentHash": "sha256:22eb6ae49f57a02b05fa7f333567332c844f338eb9462917b820e660d6736392",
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
          "contentHash": "sha256:4fc988784830e7fd9414ed6c849466aa2aaf912233b29d96f3c11eef98b0ba68",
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
          "contentHash": "sha256:fc454e76b40a0cd0ca0891791a331e3c7881b2832968d96a09b479669d8f5aa4",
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
          "contentHash": "sha256:5432fbe0347a34fa9e464221620ea09d4e69e704b05db47da26297680ab2223d",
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
          "contentHash": "sha256:05f62171c4226a5b205f68ca299d75cfc747b0c705f7133c60029ef78d1cdfd7",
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
          "contentHash": "sha256:06395c8bb4e892a80ace48456f7e688e98e85b9bdc9efb0da69835871dc7e9d0",
          "tavernObservableHash": "sha256:416ffa41f2fcb173efeb68e90828a7e403b123f8200f6b5b832e662ed97bec11"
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
          "contentHash": "sha256:cebeee3269fafe10f2a3930aa2eb1d99cf49b9464bc9138a5aa6797d7c060e4e",
          "tavernObservableHash": "sha256:1da8ea6c61c9cb2054a30059dd73481c3dfc524c85503bc2b16c58f9d4c2ac4e"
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
          "contentHash": "sha256:b8c1ea2f35b6ddff0c17d672ae0bd11b34e0939b7fdda56f4ef3969e03f10da0",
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
          "contentHash": "sha256:03f140126321ebd61afb309db7fae277632c7b93dbf48c30025d7929c66dcf0b",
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
          "contentHash": "sha256:2781da070169c4419e8a87a6702845b7dd1108d181455177a5e8e1534711a7e4",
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
          "contentHash": "sha256:222689e35a0d54cb166b647d684e12f4e396e0bfd2de9fbd07a13340e6bdd7bb",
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
          "contentHash": "sha256:64ba60a300b36ccd41745da77f83d4c7e068fd320a4bfd92d615866ee5d9b427",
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
          "contentHash": "sha256:ea05f67ae47040a5606cdcf9fc03721967b8d903fc1a8179b5bf8e740471fadc",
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
          "contentHash": "sha256:dce25a304abfcac585d5dda4bce37383af910ff9ceea19937d6226f9d0125ded",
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
          "contentHash": "sha256:16769e2ef9fe5c71f05867e5c26dde07a9a169f8c2414116fc5dbdd6dc2ce6ea",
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
          "contentHash": "sha256:081f4a6319c23bc2e7ce66349a3388eec6848a75465250a5154087efa67833f5",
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
          "contentHash": "sha256:a034dafa77455fcbedf64068ffa169967a0d1644d60aa89897b1d817c8e195db",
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
          "contentHash": "sha256:2d24f6c149a730b57f6105b07fb3d44833798ba2e036e198483d9f1bf50b35c3",
          "tavernObservableHash": "sha256:69c667409e08531dcf94e6e3913c4b0fca4ce6cb025ea48c3723f00e5f60fa6f"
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
          "contentHash": "sha256:62274e7d5a9b94c2232245d763cabbde29414a3ca6a143dfcca3c00a2e409900",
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
          "contentHash": "sha256:75f82f7d528fead7d8ddc34dbb4981fda83842ca28382be10f27aa20c9729180",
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
          "contentHash": "sha256:ae1f61c0b4d405571f41aeadba8e75c1e425f2f454a220e91a8e89eb58b13c9a",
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
          "contentHash": "sha256:d5774ad49e4d525820235f0332b5ca9de0b8465bef48f58708edc95a38b3830e",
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
          "contentHash": "sha256:6a4d58db415ad704d73d6e1b0db789540d92dbee3aee14564da65db15c0a78c9",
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
          "contentHash": "sha256:2004d20219fab05fe03bc6bd60f5da414c8c14f8cf08384977b3faab81d98aa8",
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
          "contentHash": "sha256:295c0ef58440ad0925a1e88b53b35d51750d789188ce4e273af59df605eaab96",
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
          "contentHash": "sha256:f25c4c1eb2e4d7f476b5b5f2eb622bdf6e430e952259d0edde8adc3666c9d92f",
          "tavernObservableHash": "sha256:0a466fc33ed11ea944cd1e76549ef5443e57884b5583d0593c5746e88c7e5e43"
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
          "contentHash": "sha256:5a5cafb5ba5d4e9cb961a07b9ed0c27a2b007d361f5903b69ee7793309dc7c80",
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
          "contentHash": "sha256:13a4e9512420bfc378b83029981e00427f58de8b224c5c42c2f1e180b908bbcb",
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
          "contentHash": "sha256:4ce90fa92ce59358ebffef0e9a43ff8a122c17e786cd80829996d1f8b369eba4",
          "tavernObservableHash": "sha256:6d2e2a8f29e1d80563bae9ca6595dd74aa1be7ccfcaee1c1ab4eb12a8a148af0"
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
          "contentHash": "sha256:5a2a067c53954e18491486506507f9019000f0e8aafef13c237440c76fb77f46",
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
          "contentHash": "sha256:934c16c2d69419945dd9ae269caea8933f830e69fbe3d766a6aa19219fe4e446",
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
          "contentHash": "sha256:b19b43cfdfc20d3a54f1e77ef2865dc9a067539d27e92ea10af0acb4028d31ff",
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
          "contentHash": "sha256:80ebb4721702dc85c9b371323d775cd9eadc1fe55e0c409d349ceaa3520e3ffc",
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
          "contentHash": "sha256:4fc67dbabaa43c61dda24bee7b5d6cf5ea61c38bc26d5b00e6e9c97195efc9a5",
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
          "contentHash": "sha256:eaacf4019508ea0fe4c3b44c971cfcf9065e148b260f05fdce05bce8ef20dfc7",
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
          "contentHash": "sha256:d71110c8f7188098a1b6aeacd8844ec88ff373b9433caa7487cd51f1a408d160",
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
          "contentHash": "sha256:132eeace0d1b561b614b52bc1354f9f78598177d7966644541adc581f68fc372",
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
          "contentHash": "sha256:cdb83adce7468b94560c222152a7c8c1b77291dab7fdaabd5dc3aa96ae729c09",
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
          "contentHash": "sha256:d6f6e625802782a35a37f021141cf635074a20f5a5ad4dc53daf19892454b03f",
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
          "contentHash": "sha256:c3e078a752ac53a694dbb4866a37ad0e3996cb8064dbdd6624ee9fd7bb92e04b",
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
          "contentHash": "sha256:23cbbe2d15a489a7ea705698e899312a1b3a55e021e30d699abb85dac4b178f4",
          "tavernObservableHash": "sha256:e511b463449244c5be3303de61fd17c912bd0b7e8c1d4506ac3eec435e22c702"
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
          "contentHash": "sha256:10a914befe3639cc8a3c2e461e75bcb1fa19d867185fefde9422a0e820e0e0f0",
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
          "contentHash": "sha256:57e60f940ba180e4d04a7129e4024c8cc81fd9ccfe8acca582a3f4349b9c4123",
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
          "contentHash": "sha256:c1e5bee8ccc943ac1e765d8222bcd75549ec2876e8c083bf5ce8e1a72810f31f",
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
          "contentHash": "sha256:fcdaa450c24ecb5edf7070aa28c0277732737b57567654bf6fa86360f5c6bf7c",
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
          "contentHash": "sha256:ac2e734e46e1bf59cb5315fe8c25214462158e74ff1faa117804c6118edf4904",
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
          "contentHash": "sha256:1450b816a7c853c82b9c6d91280c696cb73d6d5b5f1632a4cd2686e3b7f08ac7",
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
          "contentHash": "sha256:0e8a05f687b99375aa4695d1e2688589cebd86a4130a41b6fca685f8a58d72f9",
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
          "contentHash": "sha256:7ef6ef470a599e2dec900096b9c8d8be992d882c56ff2bd855afb6fc608fdbb3",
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
          "contentHash": "sha256:c7caefb14b5cc612659902c2a1730874998d4c6fad264d785086072b01fce0f5",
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
          "contentHash": "sha256:0310108c2ee322d4a0f30577cb445f046da7c427001343d73ffe2646d0fe9c01",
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
          "contentHash": "sha256:b5f65708b33db76d4f69b7335e4831e7053892559f7bcf3e02d6e6438ae652d4",
          "tavernObservableHash": "sha256:6cbf350cd4b752b1f64486801db413004f545737d9efbab8a76dcaf818df5505"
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
          "contentHash": "sha256:09f56bef506876306ee20f4319729d8a4be4383371712b37531035fec8f920bf",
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
          "contentHash": "sha256:2f54adada0233dc42364608df4348490bf51d90cad499b61db93da85994ff6f6",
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
          "contentHash": "sha256:f7f1817da39be866543f506c651fc0ea6380ce9f99109de2c1d0fc0b0feb7379",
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
          "contentHash": "sha256:49e407d4e09cd9f21d5e663ddc70fdbe8526ecf6c8aa1c29f0ce3a543d4f8ed5",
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
          "contentHash": "sha256:51d72a756151f413bab7c71a997eb3e9504ea50f3f0eac52cc08888fb7f0de27",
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
          "contentHash": "sha256:ed508cb9ae0deb6145868cd619433c7201e347a11e56436624aff636c3d3e6a5",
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
          "contentHash": "sha256:97d5b5febf7f27dfc8089eb44bcdd61fa8211ef04c0095c14145f11504f77f11",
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
          "contentHash": "sha256:e34d88b223d1b54fd8e41573cd17d2edebbefb9aaeaf566d1c7cebbccd35830f",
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
          "contentHash": "sha256:4f90b76860f42b039dbbddb8f3e20e7bd16b02e299a44bbbaf4a1d4cd0717d1a",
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
          "contentHash": "sha256:e97e73181e15d30aa3cd047652283d88abeccc6b1b07f74a3fb1f52f8f0a4c26",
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
          "contentHash": "sha256:9cf68a554f91e59eb4cf4bd08d2272ebb299ec94598734c060963cc5008b3d0e",
          "tavernObservableHash": "sha256:19d9763ac14ca20b95861129c799ef275e0933f46305d35282b169e95d9d7207"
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
          "contentHash": "sha256:cd14c7f33d65f152e2afadb0f774d0af71a560f48f219e2822b591538d221de3",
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
          "contentHash": "sha256:ac4b32297f57a8bf95424c8014a1b66dcba67ff756a2473a29d81fe12d9f910e",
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
          "contentHash": "sha256:e918e75565e6ed21f32e8fee58d1a247a3d6ebab146730835b14768b8e03fc5b",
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
          "contentHash": "sha256:a15d8e223e0eb160b62a258c4cf712170c189cae827ab5bc911765590396731e",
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
          "contentHash": "sha256:d2c6ee6f460fca7b602d64c3c943b15cb6f712a2725f5c5ecedace9f4647002f",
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
          "contentHash": "sha256:b6a1fdf4fc85f32ae835a25dbf4301f0196af84c493b06b226d59f83a99dfcf5",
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
          "contentHash": "sha256:007420c99db3bed634f4743684f3c280cfaaaedb7849ca6565e85db36c626266",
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
          "contentHash": "sha256:5e2cc7f365e0abbfd98638e62a657bd41496cdb8c2c701db2dfa56e679461204",
          "tavernObservableHash": "sha256:f1809cc28bf7870f125932cd82e2940bbab7eff5194d6c858450d7b897690cf7"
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
          "contentHash": "sha256:188a3fec1f5f3cbc28ee825687e266041b5e3ff4cdaad8d6adf9d3b0a33d3174",
          "tavernObservableHash": "sha256:d731ba4d04e7f754839b3805b8a33020255900b284e2c0853f58b63eded1aabc"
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
          "contentHash": "sha256:9cecad7b9f964f2875ed9c53405de0c7db0650e8e912cfe154e188f6fbe58165",
          "tavernObservableHash": "sha256:76c0f4a10dec61bea1a2ef83189abce6d192dc5b529e4f038d18a6688765de8c"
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
          "contentHash": "sha256:5e02b76ee57d84b0175c519576f7db945252114fccca041bedfad1977ffa3035",
          "tavernObservableHash": "sha256:b0e8c7af1e27fa0b02202e6ee68a55594564c003021cc9096d997374ee2fcc27"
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
          "contentHash": "sha256:d4a90e97c800eb868ecf2a6fea950eb8e988f0e97cdeb0aa82646098fb14e5ef",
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
          "contentHash": "sha256:d2990446e029f12c2c35d5e4ffa6ff3bd99fa0ddb3ede5ded090ee2768f0b18f",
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
          "contentHash": "sha256:cbac24195fe99d0dbd277906b608df83d0453701ee8e6fc9f374d06a291fc0fc",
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
          "contentHash": "sha256:5f295348dcbf06444ce483459958a5f7b2e732285bf25cd8d0405668060f3cef",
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
          "contentHash": "sha256:05a4a256692bf54e6812310385df641c75a0730988d1e34677253e1b459c5f7b",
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
          "contentHash": "sha256:c602338918c96d79cc5aac42def17bc93b4843647d4b3adc0e8799801d4054a8",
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
          "contentHash": "sha256:d8b8d27b174ef2b26e847df8bd349fc285975da6063d1aafacefaa06f12602be",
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
          "contentHash": "sha256:f65eb410b2141f34e57b2c35c8ad6a73b0268f4f817fc640041fe2ef410967bb",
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
          "contentHash": "sha256:c3ba382c75801c16f7cbbf58216f0ff316e6898f037ed0736820dc7f73ce7309",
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
          "contentHash": "sha256:3edde3871cedd3aebafe72768bc258ee6e0277eeed748a5b20f78d4640a2f75b",
          "tavernObservableHash": "sha256:30fa0630584d70520a295952f2a02fa0a6e96b36a17b3b884de1ccaa32989712"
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
          "contentHash": "sha256:fdef2721154ffae7d4727540a3df2fdc04bcebe0218b0513b8ee88796152691f",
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
          "contentHash": "sha256:a54d353730415eed5b1236f3cd430da2c12988f871b26f4c7f25a424047a56c2",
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
          "contentHash": "sha256:3a4f6551193bc778505aeb2dbcbc8e93820071694eb2bec73925b3a73cbb60ac",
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
          "contentHash": "sha256:87efd25ced1a6b5774591cb38038b9feb58bbd0602774dea363f875d27c62e63",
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
          "contentHash": "sha256:49962ce12ce6659c5230d68f7f79990c8967e430fec48e7e416f6584e44e0759",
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
          "contentHash": "sha256:e1a9318fa93e5febd96b50b5ebed8096eb6e4f23ba9753b77e256f87b3a7e9fb",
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
          "contentHash": "sha256:7c4c101c9a8faf37256069c238c14dc7de740c177a6065a56a6ac4a73e4e5e4c",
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
          "contentHash": "sha256:cc3aeb77e33fad641fd06440919a6ccaeabf27e572351f866a1598c6170f0660",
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
          "contentHash": "sha256:98784d45423fe00d98a9b2d7f4643e44269802f64ff1e14937fdc0ff506e88f1",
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
          "contentHash": "sha256:80f0c8619f5af65272362127f9927e67eb64acc84266b629f6abd6a2d36ff027",
          "tavernObservableHash": "sha256:aa7de506da2d8ba4d0d5f1bc94a4b79ac4188d3c406369aabb90dad7b61b57be"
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
          "contentHash": "sha256:f22e59c440a952ce438505856a506f3507068c8e300cf77eaf0b6ff8000a980d",
          "tavernObservableHash": "sha256:c0ecaf6c9d1ea9739d1a37bde4f641968c3695739d77291bb8291b61206f6653"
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
          "contentHash": "sha256:c9d1ffae0f5d3ddc129f39e49a8a7689f572965f3a52b03671144c7db5fcc0ed",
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
          "contentHash": "sha256:01cb59cc2d20a153f9de77b3a67cde24b90e7031c444246402eb2d5d2f6ab3da",
          "tavernObservableHash": "sha256:1c253cc2bc6b2ba04f4f7b6c7fb04d3f26e1e2e1c92e4a2ad33fb6af337c6bea"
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
          "contentHash": "sha256:6a5b72d3d10616f16fb8fe9fd0e36ed452845083fe71a1b48542c19d0fabb4e7",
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
          "contentHash": "sha256:a0bd4def2e78695e813f7ea9d5980b11612d7789357592c10dce023a5e2bc7ad",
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
          "contentHash": "sha256:65fe8c0ae74abb1bbfcd6f8dd1786429657ff8b7573ff11d1f3530d2d923b402",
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
          "contentHash": "sha256:623eaed95cd42d0c9826624f13821f82bba9b87147a5a32bc50df3deb77df175",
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
          "contentHash": "sha256:adef18d386203fbd9e74181d0320801121d3df7f63a6d88bb59fd678a7c116d1",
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
          "contentHash": "sha256:07db4268b20e20ec06c1993404c9741552fafa93186224768e1066383cf6be47",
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
          "contentHash": "sha256:9620980147cc7acf5e423c65d7385a2b2a0ace80c5dda340064faa17a2af3bc3",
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
          "contentHash": "sha256:4869a66b99245b885adb0e36664a1c441533c55662defca381bdd219fd27ffb7",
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
          "contentHash": "sha256:6f5000b5f736d29a17685425075625c1d130fef1fac6aa9370e4bcb7e3fe5251",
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
          "contentHash": "sha256:c099bccffdaff5eb76463c25b4f412e7f8027bf5a4c7a46ae240042976a40737",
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
          "contentHash": "sha256:c18ce257bdaed26d642ac9853c4554e482349f37bb6863052d9b7972a25d0283",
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
          "contentHash": "sha256:35bf25b91f61319885cfaa21f1a9da8be4602a13babe9edc6ca2e0e0bb26d82c",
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
          "contentHash": "sha256:d5123065290e94ddf37fc5ab9f15f26a82404b0c68eb2fde03920eddd7b2f078",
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
          "contentHash": "sha256:651ba280bdda97dd51a75d3bc256eb931c32f81c3603e8adc570e916c3c7f123",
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
          "contentHash": "sha256:74c4776e80a80425a55df1e9590dd98dd49f5828fbcf1cc208230cc1d1ac1c2d",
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
          "contentHash": "sha256:18ae383eff5956d36688a1583d534ea64708f13fa18beb5a0d82c4766f6f1955",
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
          "contentHash": "sha256:117d789b0c96d4f572d90269ca69e4ac0ea92c45a3d6679787be14f3f78a8414",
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
          "contentHash": "sha256:a46cd1d7c6df59d1c4b378fa259675bbaabf88ec218c54a619ad500dd8bd4c4e",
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
          "contentHash": "sha256:9104c9eed406446a8ab3aebde5711fa5bcc025a68994148781498417004a4b91",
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
          "contentHash": "sha256:3949a106a902773f4abf353d18873361b46698e6b3d6b3703f6ba5bb1440874f",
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
          "contentHash": "sha256:53e3120641be965646237541b2fc4d043e3ed67d9ee66e6d6ed864127ebac558",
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
          "contentHash": "sha256:08e8ee198cfd6858ca091d2ea4d03984bdaf1b60d1bf3250e2a26683ec0c927d",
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
          "contentHash": "sha256:ef887aaa9d5a574ead748d9e07e260b2cbe87ccaf4add0c9c2b74046223e17c6",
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
          "contentHash": "sha256:4a413798ffe24d36eecfd09a848c3949e5954ab52a193cce216caa3e94fe43dc",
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
          "contentHash": "sha256:0e16042c7f25e532d7a6027c4301929a211a48b89458987008b53a680edf1cf6",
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
          "contentHash": "sha256:c92dfd4becd8f7e9741b5f5bb7575834bac4df1f9aac084df528f038ca576047",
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
          "contentHash": "sha256:725be1acb3bef7786fb179300168efeae06e4ee3198a47b110ffa42c7af4a8d2",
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
          "contentHash": "sha256:7026fdf9e257063b6e3696c0859361af3055c9cd64e2e4d7a3441a27b2a5038f",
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
          "contentHash": "sha256:0cec12b51814060a6c612055af6fedb2b302ee4a7fcf4396adcfffc5da085d91",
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
          "contentHash": "sha256:2f93a3e440d9df993052fdf53cf7400ec12f1e703c62c3bf2e63f785e576e3f3",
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
          "contentHash": "sha256:720befc19bbb137666466718fc36d85c1ff3a24e43047ae1e5d44d347c3c78f0",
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
          "contentHash": "sha256:156908b3f8ada8ea49c1d2ba046187263796bd406b6c3f2aa5c5e8788f2fd64f",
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
          "contentHash": "sha256:b5af963047d6d28f843d63c7e3542bc86408e7ae38e81e8d22ba423825e8968e",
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
          "contentHash": "sha256:30e3ee63b662e408320e0e1125e78351f3bc9176d0138f318be34f536391d3f8",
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
          "contentHash": "sha256:d612594c9654c1582b6e1547bc1567f7960fe66f1f863144c2904a5fa15e866b",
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
          "sourceName": "[mvu_plot]仙界动态人物相遇",
          "contentHash": "sha256:e7779b4afb636e6fd1a23c8fc9ca85e7eb7d8c6479b3657d3900726ee485ef8d",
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
          "contentHash": "sha256:29333ff7b5369c97363c99c8f3a109997520ad22a79018325fa432956f37c305",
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
          "contentHash": "sha256:26aeff4d6ee3ff3923c37c24df1eb141dcb5f153ad2df6ff08aa4900440e982a",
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
          "contentHash": "sha256:2cf6a615826951566622f36882ec7aeada0344947307d43f892b0c63d8acb2a9",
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
          "contentHash": "sha256:b6cb1a0022b41deb4cf5a2a341c533d7299f578a4893c9235fefe3893dda0e61",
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
          "contentHash": "sha256:0c4efbcd0e7bee024c9692cad3ca8048a48510414b0d5479a56843ccbdf62738",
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
          "contentHash": "sha256:74a6ce5292fb5d599203d1cac3d6c8dfb7e74c285847bb95a76a425b9538695e",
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
          "contentHash": "sha256:2ba0f3df4f9d8ceeadc37d41d4a590528847a2710739a179cf7af89b23b89205",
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
          "contentHash": "sha256:da259cbe6d6a0664e98f648c7b9cd0a9e22ebde1f7ae8ad2e41c3275c39ceee8",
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
          "contentHash": "sha256:509bcd27bc93aa445e80e1916ff77468694146675765f3740385c9ab33fa9a2f",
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
          "contentHash": "sha256:9d1ca7756fe49169541b5ff94b368b8f2bae0229c98d282d3bd491aabbe1ef7d",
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
          "contentHash": "sha256:ff0797af98d231a4186cfd021058ce45546f98a18f2b0df13e8967dad20dc2d6",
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
          "contentHash": "sha256:fc90a060317b7df082d639c8a3b176ec913da3442119ab6f127a30073b79a1c0",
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
          "contentHash": "sha256:a33639ed2c7acf3af42fc9e042ba1d92e0ba00c2b2993ca71eea96525b07d3cb",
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
          "contentHash": "sha256:f53e8c41d526d379032c0b79a434ca3c704eb48588d59426e786eaed65f8c844",
          "tavernObservableHash": "sha256:31e01cbac75ec908179d567334252feb3032a34c7698bc1f770b65121c03c37e"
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
          "contentHash": "sha256:d118fec38e95b7fe061e5243de8bdd587a0542e2ff9776021ff1c427ae12da49",
          "tavernObservableHash": "sha256:ae3e91bbdfac7d47933227153da1e7073371b0bb4958cde07156b33d54a95bf8"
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
          "contentHash": "sha256:6a81eb47d6361494f22145cd5df04d25b321a1d12b4bb89be86bfe9d6e2b7d34",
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
          "contentHash": "sha256:f45c1eae7e093fc1478ee1fa3a3177f0925a1011974739cc53667112a4cabf99",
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
          "contentHash": "sha256:3ad8252f51befe6cf04b6428fb02ed8464a54237dc9dd01618d637450edcc113",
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
          "contentHash": "sha256:3c3cf632721b1a6bd83219df6e01e3631c9c7e4bb15d9579f646631afa388ed4",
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
          "contentHash": "sha256:a312249c197f39253979c79570bcd8d8f6e3337885bfc500917dc0ee9604f463",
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
          "contentHash": "sha256:9f0c35c40879bc9311217411bc47ed189164178048e718d8fbc8fa166c492438",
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
          "contentHash": "sha256:e6a53a34383db9f757cef59f01ed92c0701d3910671338f26de17d481b602f2a",
          "tavernObservableHash": "sha256:0fc69ced0ce9d06353f9fdb004d6b60e897315dffd0241f81d6ae6b9e0aea7af"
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
          "contentHash": "sha256:4b6fabfb1e532e29ba57a65b19bf60c8abca23ff01903d6c0bcc491c026807ae",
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
          "contentHash": "sha256:8d3bb662895f6853f4c642c9f043c5e002cab0e3d32d5cc623d685198022612c",
          "tavernObservableHash": "sha256:32fe5d8bbdd065c8c07f4129eecb14aa2940216f9be6abc26f5b8bd6464441fd"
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
          "contentHash": "sha256:959612a258b13c97126f2e45752e78705d6f1b039d849c9f9aa6e349609b4e9e",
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
          "contentHash": "sha256:564d2329229265a2d4080b38f07aae2c0af787ac7dbd8dfb93a8cfa5d444e53b",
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
          "contentHash": "sha256:2d9f7de58b1f2b77a8b40010459621b82d8a134370c8d199b9bc9cc987bda98f",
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
          "contentHash": "sha256:f70418789b62ea2c3b786c07ed74553e04ee894d778a15ff49d92102faa801ee",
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
          "contentHash": "sha256:9966f4119c3fcd13a5fcbc61d904769306b1470f1ab341a2afe9a8936b071014",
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
          "contentHash": "sha256:56260595348ac1090f377d1f9224c300492b2327a308936dcd91c220fc23d3ed",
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
          "contentHash": "sha256:fda103b64ced237870e6882c93b8936c6f91884aae10486fb39b3b7d1cfc74b5",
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
          "contentHash": "sha256:92edb6e0871a8cd76564be30d4eb656d023bef7b4da914d6ed0f018863f1de8a",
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
          "contentHash": "sha256:cd1f19a6eb2536450e865d7ce91c9e79ce51930d56f900127cac2926f0db65a3",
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
          "contentHash": "sha256:73c0fa71b2fc75d08a0163205e2d21f2806ae0ad7f287d176485f0d0a3348fec",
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
          "contentHash": "sha256:4d0d1916be79eaaa945b7a77c6763bf6dfe80087f974b77e0126137c900b1490",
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
          "contentHash": "sha256:85bc824fbb1c66b6d26bbab97233a587354040118f72fb4c3caf2715a19262b5",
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
          "contentHash": "sha256:453bbda088f73cc150976c202030fc2a2e54898f6a82119976a8abe8dbe6b3f2",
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
          "contentHash": "sha256:9e1269831d2e7b1b514e82049b1ffd6280b36f55e5b303542b59d99f876aaecb",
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
          "contentHash": "sha256:80b2f9d08239a97021d280dc1483b7b76bd8713886e58df2ce22fb3c9c228420",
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
          "contentHash": "sha256:dad6a6caed69c636821ae5851405468db760fa87d308941372134fb1306cda89",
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
          "contentHash": "sha256:34685679a1e65291aaf331233590691a87c88037fa9bbb792d52540a6fd0bf82",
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
          "contentHash": "sha256:dd444a681bd040e8cbff09b5bf7f210ed0ad8789f3ace9851de7810d44bc7b21",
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
          "contentHash": "sha256:d806ee12b076ed94a24f6c139c9e241d20a233e27e1ea29c74b4ccbc7bc68bff",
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
          "contentHash": "sha256:6de7f4833b18b846b68a3f85878f9b3d1753feab4374f3cb1515a37363e5624a",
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
          "contentHash": "sha256:4e42f4178e370f62ecab8ff7a9db67f1e1313795522c0eaa4c0642ee4573ed90",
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
          "contentHash": "sha256:15a78b28d9f73db1c006c459c93bebf812b68805b8c1fad6684e5ae4a6892a36",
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
          "contentHash": "sha256:be67304a34fd1fb252eb8361f98bdb842337b807dedba000c90cfaf5aac26481",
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
          "contentHash": "sha256:def6dcdd79954921272394e8099a5590ef6f7442e0c3c7c1d08aed2e8732e38f",
          "tavernObservableHash": "sha256:ab3924e6d3e5b5c924f9cf142446517a191db6838ec7ef5c6c0e16e375483a65"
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
          "contentHash": "sha256:e37b9a579321b00bfad54c64a4fcab47b90c2118ce8e415fe8732e237db5fbe5",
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
          "contentHash": "sha256:bca8746296044cdf9d728a6f858fcfbce9c8f321a9ea26cc47314b835a0d22bf",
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
          "contentHash": "sha256:766d0bc584ae2430d287464ac17b942d34d3d9dce31cedd13002cd4299ab5493",
          "tavernObservableHash": "sha256:907621ed5c02b47f1aa93a2ced9f2d78a42e66891db1b4a3d2ce9509d6ce343e"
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
          "contentHash": "sha256:cc90e18c5ee0ddb29eadba932c3aa23e5cc814703a305bb967493e04e307ac69",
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
          "contentHash": "sha256:817cd1851ca60df7eb474dbd6a6602965ba6b5823178338e35fa7183139c3f63",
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
          "contentHash": "sha256:42f66c377b9e258958808d2c9d1cb85bf2a5db1c7fcc96a3dd4897a97223cb87",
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
          "contentHash": "sha256:c3ba4f8ecf4134efd4d4304ded4e50ae26808304a3785eb9b99a16b8926bde0f",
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
          "contentHash": "sha256:f1f83951c94a435cd915a96d737efe24f66676681f52e64d62882ec2673d244f",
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
          "contentHash": "sha256:b4ef9ae388817ff65fe79bb77625d114afa837825997087f54506ea396d21309",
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
          "contentHash": "sha256:a2df2262fea4ee46379b341576956d097333f36cad2727ea233779543c5a0013",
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
          "contentHash": "sha256:08c672460b31e8162e2e40f802e71f93bb9a852613903fdad121f4c0ae2b8de0",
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
          "contentHash": "sha256:ba89fb744cc597604617f3728ae8704e1195e066cb33b1d82072452b540288d6",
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
          "contentHash": "sha256:531f1bbbb2930a7ded971c5ce3924bafd37557e5b3fe52c7604f81d80b8bf441",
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
          "contentHash": "sha256:d307bb43ef879cd3abf01fd56c508a7441a7907d50504169df5288b9beb5df98",
          "tavernObservableHash": "sha256:29ca56986f56181cf00486c615c9303219f214e20e69f4121f4c9c54069777f5"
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
          "contentHash": "sha256:85be38e100b9bf4ce7907af7c769bcf0683a9de345f7ff6443f37b7bdb8e16d9",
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
          "contentHash": "sha256:7513b32b250682d177f049bd1a00a35844538c04de53c52128bcd6b837d8017b",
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
          "contentHash": "sha256:42134d625813d8e3845df718b4e2d4ac59ebe11e2094552765883601236117cc",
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
          "contentHash": "sha256:50f39c2219fffe2e621a806771cb0ae7ddbb7026eb2da228078b74cd4363e0fc",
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
          "contentHash": "sha256:03b07d73f82d34d5582d8e917b817b0fb59fde61933f3c8773b3b26bcbddeefa",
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
          "contentHash": "sha256:4819907631e945b01a772616341228aa06b3d2843eef2831bc42c083ce8614e9",
          "tavernObservableHash": "sha256:4fe922582c79e04b16a164208de116ee6f2b0b9605f431bea44f943c7bacbc0f"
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
          "contentHash": "sha256:bf405b0f42708a53bab49c57a54ff4002dafe16c26379ba9f51cfc500fb7f932",
          "tavernObservableHash": "sha256:4ec2f0fa63ced080ee196088c397538c80d0304bd016236f5923673c3853978d"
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
          "contentHash": "sha256:acc6d5b82ec6a75ba14e23eac1afd93ae4fe38a2b159e68590f5856351fbbecc",
          "tavernObservableHash": "sha256:f510a410dd988b4f346ea3416dd529e95a845eeffcb7bfdc70dc8f55c2551ad5"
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
          "contentHash": "sha256:09d2852b2c0a28f60258c06ac6870dee6437db9fbfc1f01ac5c54b97e9be47d6",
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
          "contentHash": "sha256:d6437c00934b62fa3e01a108d64ee4a044fab4752660b4b015eaa3989316efb1",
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
          "contentHash": "sha256:98cfc897b548c1688993fca6949437d1cb7765f7d74404ab0ec8c5ae0421f426",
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
          "contentHash": "sha256:819d8697953510cbd58d94a2e92adfd830c971b0bf762c4a9004f008bd6785f4",
          "tavernObservableHash": "sha256:a81740baaa4da79d274592294f9c9cc6f5660afeca189075e07d1ece9bc76265"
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
          "contentHash": "sha256:abf3dc5f6d86d8176a03988b3e2a76d4964972d72804f2ef1b174e3b09e45a78",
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
          "contentHash": "sha256:7e82d4c6df5f33128798917cebaa191c76ff18747097202086d85c6abf65001b",
          "tavernObservableHash": "sha256:c29a5e9e37f3360de7008a1c3710b5c1b17f53ac2b6637cf2cf39233a85a9c47"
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
          "contentHash": "sha256:d5d6f5ef0b87d2e09ca9ac2d5712ffc05891f58d7970c0118bdf65f1c6eb5c9f",
          "tavernObservableHash": "sha256:07a9bfdff80d08e59a3210d19de0eac62c1c1b9a3eb38e1d3bd50227ccb2e97a"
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
          "contentHash": "sha256:b18e2726c5e42018b2886e7ebef8d92de5cdec71d093dadf3f3393d9a7450d78",
          "tavernObservableHash": "sha256:d487dfbd1d91a8895a56145525337cb82c3ee8d8a1f884d7b286786b08d9f336"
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
          "contentHash": "sha256:10326d77007b14fc0325d8ec76fde6c1cac0c917407ff0935b73a8394a16d9b6",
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
          "contentHash": "sha256:8b755a4c153381337474277d7e1ef69d45a25de7260998ddd9995dfdf95f997b",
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
          "contentHash": "sha256:ec56eba5c8011c468686ddf705e7d8eacb920a23dc4db5adf6d2f60c44153cb0",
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
          "contentHash": "sha256:37df18252bc2414466a80d64d5e6687168f0a7787881951117365da7140c14f4",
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
          "contentHash": "sha256:ae33e63a856a5fe1e29a9a4613f430c63d72b69ef3f323e245c7914f4bc4fc4b",
          "tavernObservableHash": "sha256:5f9ce5a3cc59a05e2aae69485f83911ed1eed8f65453fe72b7d91daa5da98d58"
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
          "contentHash": "sha256:22bdd8d93c963ed76903e1908edfd3b16a235b6697defb9b5fb34206eab8c0f7",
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
          "contentHash": "sha256:b7956095b44e31f0bda8b01c8a2226401885fe7710d7397fe27fe4862318d491",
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
          "contentHash": "sha256:c4f6cc36c15d31b36a81e29aa99c68509fd9914bbf11e4bd5f7febb6114c1548",
          "tavernObservableHash": "sha256:edcb78df2a6f410fdf37a721810fe3e9907489012d4953780549bad970f5e0b0"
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
          "contentHash": "sha256:c09d25db4595076c3991721a2148e356f1664533ef5d31406490450ab7ece705",
          "tavernObservableHash": "sha256:b23e6b02903e2bd2386aa66eb919b5fb219f792a1330469cf3b477e5b16dcad6"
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
          "contentHash": "sha256:58f2420790b193f630336161a65e55fbe34f748ec61ca9f58d77940258a0460d",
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
          "contentHash": "sha256:373b2a02c0bae8ce1e05eb7c08e1d976bdb68514556d396b433f792131d6f888",
          "tavernObservableHash": "sha256:79d60a72376eaa5c83198580ea5a72cae5a2432c820dc38cf2fa893b8e5bdbc8"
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
          "contentHash": "sha256:359c662be40905df9f97b1e138abdd1a7ee5ec54f8f08390ec1aa0e415915ead",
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
          "contentHash": "sha256:8728858ac706d64427c62c3034539fb43f7fb559058194b167efb4cf036a4c68",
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
          "contentHash": "sha256:210fde7eb13c16a580c7e6340ad1aab0a2c194ee1ea021611fc2cacc35eb1ba3",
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
          "contentHash": "sha256:2f5a0526f6a020ac202308a38ff0bec38ea4b140476940147a31013ae7fa6766",
          "tavernObservableHash": "sha256:69e16660aa2beaa1952eaf0d0bcaaf13176e7b7c9d896e2820c60ce19dea50c8"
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
          "contentHash": "sha256:650e5bdfa5332e45dda8fec6cea0c8d99296cccea745810626a6ed0e664044ff",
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
          "contentHash": "sha256:c5bd35c71a2b2151db4ea227648d3871cf8db3331a95973b4d755df8538d1271",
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
          "contentHash": "sha256:87fbb9e301bd868e937fd224beb1c32ddc53d40fdacc2cb39febd936d5e72046",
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
          "contentHash": "sha256:590089731d04883337493ca603463a4f39f32c307c901e465eda0bb5e1240d72",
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
          "contentHash": "sha256:b5144a6643d82bbea57aa809a037df7b637d11ef835c5631037f513825ef5eda",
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
          "contentHash": "sha256:7487aa6a41cc2fdd69db8f5c6727db2d41ad2e0a5d900db7dc23f2b765cb0abe",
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
          "contentHash": "sha256:fa4d32f3b143479fcfd34605b3a40418290c06d7c36ba968d49e56b454ab438c",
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
          "contentHash": "sha256:1956b071c1fd2276cd2239206803310a21176c9db354f76579548f5833cdf9f5",
          "tavernObservableHash": "sha256:c755a31a4bd60161d72acebb37ea39abd56fcd3ee7e031fc2705e65ec3d0ee1c"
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
          "contentHash": "sha256:608426519626eb192cd3d404b9ca93a44aa4d71a2df36db2118540f27852939f",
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
          "contentHash": "sha256:7421fb047eea9692de45dbbc2e5aa3cd99dadcdeda3e956b6b111be0eb893c7e",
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
          "contentHash": "sha256:79bb4885ae0ae83079dec8b6ebff569c2512253fb1e3857672361ddc14d135f2",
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
          "contentHash": "sha256:06b04bdf3916145d725939f6182eb5167a1df013ef9ee0e43e6dba044fa2419f",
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
          "contentHash": "sha256:f26c73ae3e2901297eaf888b988a8c90c82a244d0fac492717bf866cf7324cec",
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
          "contentHash": "sha256:5937b1b6524fba8ccad41b1cc931145553d8834742fa67f7331f5cbeea420e56",
          "tavernObservableHash": "sha256:18dd8cf67820aec5149796746370a7e8146b1764a83ffd929b751e7757ea0edc"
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
          "contentHash": "sha256:ec1959b5cd81981e6fc933bef16ca3466ec738dbe0840d85e2f2f740ae615dad",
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
          "contentHash": "sha256:0e08631ddde7f7acb8d01bb461139915106e7c4d6d4c3fe16cf1a6a1415b187e",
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
          "contentHash": "sha256:40467e4c71844cfea1c421740a7194bd8ca08f6ee01e0373520182ac44222da7",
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
          "contentHash": "sha256:a5b61b259b18926522d7cd01941bc794ff9700ea6eb3f9d91c0429327d7de3d6",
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
          "contentHash": "sha256:3eb63920550a9c398b8051c96026a73b87491911a10834f1ece4e10573b6aee4",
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
          "contentHash": "sha256:16a967e57dcf4ac559d410326ba39bbc22658eb22bfbf2642f23df0866682c2f",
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
          "contentHash": "sha256:990d1480cd0521379e69a6cc4290a7db1fdc07bc5296d9fc5d25fc4e82111e7c",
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
          "contentHash": "sha256:99160bd685e4b089d54ab54646e9d85aa8a3774e8ca2ea39ce9cc12b1f385e30",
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
          "contentHash": "sha256:40f58baa8583d0d89875afeea5e3595cc418279c5082657dd6f0aafecc8ff0a3",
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
          "contentHash": "sha256:0cc6cf810f97a7d54593a6e5c50a433f2f7c9a20da197f59ea0bade5dd13bd69",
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
          "contentHash": "sha256:e81f55fbe4cec4069d635bc1ebd9527eac93adbbd46feee71adbcf1abfe21ecc",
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
          "contentHash": "sha256:05b161d843b78e5a0b78be13e46e0cc67083ad1d7d21bf3fa49ccefe33a3b270",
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
          "contentHash": "sha256:344efbab41a9a0498db9e056b04a28d0544cc66ca5022a05e9c3e7c4505c7953",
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
          "contentHash": "sha256:f4de18ac2dc466d89f725eac58f83b70f577f0c5ab678d2a9537bd7de5d88cb8",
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
          "contentHash": "sha256:03c594f967bb830073585b9e8dee72992e14e99fe99e887be69e796ca247aad6",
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
          "contentHash": "sha256:f8df8f876233907b2b5ffa491e3d82918213371530727e390368c1e134113b5a",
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
          "contentHash": "sha256:18a3cada790e344c650ae716e89e24aafd6a27c650b6c0242dbf61d009f869f3",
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
          "contentHash": "sha256:21bac83e9e5f00f7b12d30e7a9f49bf6997a791160ec32b7215ce7f63bf4f979",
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
          "contentHash": "sha256:066bdc5d4261310d2167046b3591d448575a5c2af6b3dd14cb7d1d33cb635032",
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
          "contentHash": "sha256:ea38551e47d59d2a2dbf4b86371c1ddd0b77a74519ddd166ff3dd46eb2e7e1c4",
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
          "contentHash": "sha256:2e0d31a7f75951fed4cf1abacae8080d4476667f2eafece536376a4de6098299",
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
          "contentHash": "sha256:bdb76732abffd91fc9ad07ee7c13822b34b6f09a3b850fce5b023078fd5d2990",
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
          "contentHash": "sha256:a5fa2298391f0bf2004ea768080ecb6f9c70a9034011be5c8bf71f1412f4f168",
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
          "contentHash": "sha256:dc5c7d5875c8baa6fac86cb1f8a18c68e37ef1648ad66a52740035c16aa18ad1",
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
          "contentHash": "sha256:c26202342fe38a56679cbb0a0052548dacdb2c88fc75c317dd1b312c66bab9af",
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
          "contentHash": "sha256:361d3aa851b656c14b20d0f06bcf3470ab7efb41bfb8ded3d892a3efe2a55cc1",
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
          "contentHash": "sha256:66f197d7e61c604ac4a0dd63848699cad98277f9f80c962ad922b515d967cf02",
          "tavernObservableHash": "sha256:3364241f28349883816495270e1dc380bcbbe62448b233740d7e70429a6a87fc"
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
          "contentHash": "sha256:0b3a59f31c42bc22084959bb160e82058bde514f5f5e69f947e8df0f4c9f98fc",
          "tavernObservableHash": "sha256:8aba318a74b01f49efbad850425b60fbb36531e8d52639ad7c9cb8fcd1f2f9c8"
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
          "sourceId": "305b0d01-d747-4d50-8410-375ec9a73385",
          "sourceName": "MVU状态栏",
          "contentHash": "sha256:3ce3bc91cce740c03f9aa12148127ea67959477d55c8f93b1061d2e65e5cab9d",
          "tavernObservableHash": "sha256:1405eebd8e95af08b314001ea0f6277b8a5a3f388d77ccebe48c63e7968d09db"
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
          "sourceId": "11a50feb-6291-4928-a0d7-c839ee19c89f",
          "sourceName": "天道战斗判定",
          "contentHash": "sha256:8dc1d07e06712729a048ff4ea57271a3d773e8934bdbe3218fb25bc1bbca8149",
          "tavernObservableHash": "sha256:3ca9c4d2a9fffa06301cb1d614d0ce98b7c75a9cff5a37a4bc383aa539812c1d"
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>",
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
          "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.0', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>",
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
          "contentHash": "sha256:473fc57caf4b27344ec4f39914349588928d02a3d0aef65dc1ab1a274c9f3803"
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
          "sourceId": "a1cfc26d-6a2b-479c-b341-e7c220c936a0",
          "sourceName": "道渊小手机V1.3",
          "contentHash": "sha256:da133114c262c934596ec5f0ebc86b49e8573b6d2d908e3447b55d1d4630c608"
        }
      }
    ]
  }
};

export default manifest;

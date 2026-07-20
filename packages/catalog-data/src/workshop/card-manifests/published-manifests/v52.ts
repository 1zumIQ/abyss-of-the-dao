/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the catalog-data CardManifest generator; do not edit this projection. */
const manifest: unknown = {
  "schemaVersion": 2,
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
          "daoyuan.worldbook.玄天界宗门生成",
          "daoyuan.worldbook.仙界关键人物",
          "daoyuan.worldbook.详细人物_慕欣心",
          "daoyuan.worldbook.玄天界城市生成",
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
          "daoyuan.worldbook.玄天界灵石体系",
          "daoyuan.worldbook.黑暗森林",
          "daoyuan.worldbook.时间",
          "daoyuan.worldbook.合理性审查",
          "daoyuan.worldbook.玄天界介绍",
          "daoyuan.worldbook.玄天界主要势力与组织",
          "daoyuan.worldbook.玄天界核心规则",
          "daoyuan.worldbook.玄天界周期性秘境",
          "daoyuan.worldbook.地点详情_中央神州",
          "daoyuan.worldbook.势力详情_广寒宫",
          "daoyuan.worldbook.势力详情_天机阁",
          "daoyuan.worldbook.势力详情_太阳神宫",
          "daoyuan.worldbook.势力详情_蜀山剑门",
          "daoyuan.worldbook.势力详情_血神宫",
          "daoyuan.worldbook.势力详情_万魂殿",
          "daoyuan.worldbook.势力详情_合欢宗",
          "daoyuan.worldbook.势力详情_尸魔宗",
          "daoyuan.worldbook.玄天界关键人物",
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
          "daoyuan.worldbook.仙界天骄大比",
          "daoyuan.worldbook.人物详情_韩月灵",
          "daoyuan.worldbook.人物详情_林妙音",
          "daoyuan.worldbook.人物详情_广慧",
          "daoyuan.worldbook.人物详情_幽梦",
          "daoyuan.worldbook.人物详情_噬魂长老",
          "daoyuan.worldbook.遁术",
          "daoyuan.worldbook.突破丹药",
          "daoyuan.worldbook.识海_神魂_精血",
          "daoyuan.worldbook.玄天界前期保护机制",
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
          "daoyuan.worldbook.内容控制开关_玄天界_二选一",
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
          "daoyuan.worldbook.仙界介绍",
          "daoyuan.worldbook.仙界核心区域",
          "daoyuan.worldbook.仙界地点详情_钧天仙域",
          "daoyuan.worldbook.仙界地点详情_青华仙域",
          "daoyuan.worldbook.仙界地点详情_炎极仙域",
          "daoyuan.worldbook.仙界地点详情_太白仙域",
          "daoyuan.worldbook.仙界地点详情_玄冥仙域",
          "daoyuan.worldbook.仙界人物详情_玖柒",
          "daoyuan.worldbook.仙界势力详情_云上瑶池",
          "daoyuan.worldbook.仙界特殊区域",
          "daoyuan.worldbook.仙界飞升",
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
          "daoyuan.worldbook.内容控制开关_仙界_二选一",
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
          "daoyuan.worldbook.防全知",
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
          "daoyuan.worldbook.仙界宗门生成",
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
          "daoyuan.worldbook.玄天界宗门体系",
          "daoyuan.worldbook.人物详情_璃宫花火",
          "daoyuan.worldbook.人物详情_紫澪",
          "daoyuan.worldbook.npc人物修行",
          "daoyuan.worldbook.人物详情_叶焚渊",
          "daoyuan.worldbook.人物详情_显宝",
          "daoyuan.worldbook.人物详情_海伊",
          "daoyuan.worldbook.人物详情_柳舞蝶",
          "daoyuan.worldbook.人物详情_白疏影",
          "daoyuan.worldbook.玄天界动态人物相遇",
          "daoyuan.worldbook.仙界动态人物相遇",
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
          "daoyuan.worldbook.core": ">=4.9.0 <6.0.0"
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
          "daoyuan.regex.开局创造人物2",
          "daoyuan.regex.开局创造角色",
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
          "daoyuan.worldbook.core": ">=5.0.0 <6.0.0"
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
          "daoyuan.worldbook.core": ">=5.2.0 <6.0.0"
        },
        "conflicts": {}
      }
    ],
    "entries": [
      {
        "entryId": "daoyuan.worldbook.npc人物生成规则",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 0,
          "sourceName": "NPC人物生成规则",
          "contentHash": "sha256:531b2723148e2818eed1798eb566ffa2ad10ea8f388b6c9aa181e66797f767f1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.秘境_遗迹生成",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 1,
          "sourceName": "秘境/遗迹生成",
          "contentHash": "sha256:d18c24c9392b24c8d7793ac418af0338c72d213128ad784442fb4616c6282879"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_林若悠",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 2,
          "sourceName": "详细人物:林若悠",
          "contentHash": "sha256:68d44931cfd08b51712a1096cf8b98826944b2bf6de8b631d160fb2cd5df8ca5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_宫银叶",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 3,
          "sourceName": "详细人物：宫银叶",
          "contentHash": "sha256:1b42d91b876dce695f6a9098eb4ac09854431b36a99dbd47bcad0364fc4354c6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界宗门生成",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 4,
          "sourceName": "玄天界宗门生成",
          "contentHash": "sha256:740f693e382d3f9702e78d0399784cb8ac8079a70c9586b62dce5ee2b13ed7ce"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界关键人物",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 5,
          "sourceName": "仙界关键人物",
          "contentHash": "sha256:85b76b0c0d723ed1020453c5c8f90de9a97111ce20ed913f9d45aab6697e0ebf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕欣心",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 6,
          "sourceName": "详细人物:慕欣心",
          "contentHash": "sha256:61b1391a6088d1877bcbeef8cc7f5590d02ba56912a4b6c9eed86cb7f3382ff4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界城市生成",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 7,
          "sourceName": "玄天界城市生成",
          "contentHash": "sha256:7f63964e6fb9a84077cff00ca1244ff187525df379a144b5e1783fe9fa1261fc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.功法生成",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 8,
          "sourceName": "功法生成",
          "contentHash": "sha256:40f58baa8583d0d89875afeea5e3595cc418279c5082657dd6f0aafecc8ff0a3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.机遇",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 9,
          "sourceName": "机遇",
          "contentHash": "sha256:261cb24de6bb8ff6026cde804cd1ed63d788dc13ee59034b25e51aaab6e1faee"
        }
      },
      {
        "entryId": "daoyuan.worldbook.境界",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 10,
          "sourceName": "境界",
          "contentHash": "sha256:506af6e0015d1c9dbbe31d174b82e7ae39eb894bea3105faf834fa9072f1472f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_青衣",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 11,
          "sourceName": "人物详情：青衣",
          "contentHash": "sha256:95d759943ca069f51a111985064b4a4d4034cd82f533bbdec263284f3d8dbac1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.礼仪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 12,
          "sourceName": "礼仪",
          "contentHash": "sha256:50e98ba1b28086eb8aba6c44a5ea93e0b82139b128bf0e05b1586947728f5f4a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.战斗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 13,
          "sourceName": "战斗",
          "contentHash": "sha256:bb103a7b31f524db75dbe1841dc7035d3b51dd1fbb1dec3ab3f21377115edd85"
        }
      },
      {
        "entryId": "daoyuan.worldbook.神识",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 14,
          "sourceName": "神识",
          "contentHash": "sha256:e1f3c9b0337364f7affc3344cac2cf9f18552f5f31f57f7863f316b8fb611b5f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.器物",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 15,
          "sourceName": "器物",
          "contentHash": "sha256:c222c47e66b4bf4da7160196eeb4419df78f9eb6e467f2a034f9700a49db6823"
        }
      },
      {
        "entryId": "daoyuan.worldbook.状态栏",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 16,
          "sourceName": "状态栏",
          "contentHash": "sha256:800e4b0f3f4d206ff2c6ca89e8fdf48d1e94b4b4c6aea798c6b3f8595590ffe3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.具体数值",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 17,
          "sourceName": "具体数值",
          "contentHash": "sha256:b6dfdafa8c227593b4a6692cd8b063cfe64d5c44d655af5c41ca79f938aaf2ca"
        }
      },
      {
        "entryId": "daoyuan.worldbook.灵根",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 18,
          "sourceName": "灵根",
          "contentHash": "sha256:d0892a7227462b170305faf16579c3030726ca4440cac0e485f53b37a94535fa"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界灵石体系",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 19,
          "sourceName": "玄天界灵石体系",
          "contentHash": "sha256:1c39ad57ea0e2a1682b990c094f82724ff591cc5cc7d9524aaea9b0afc21fd3c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.黑暗森林",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 20,
          "sourceName": "黑暗森林",
          "contentHash": "sha256:29472839a25939b538751dabb08143f19fd3375276b53c39cee24a8ab3c8d60b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.时间",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 21,
          "sourceName": "时间",
          "contentHash": "sha256:51b0596e3bd7c22b39006ad502254352d3ccb8a4df7fba891b8913a7fbccd5ec"
        }
      },
      {
        "entryId": "daoyuan.worldbook.合理性审查",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 22,
          "sourceName": "合理性审查",
          "contentHash": "sha256:eccdc51dba13e8e8f532364c652ed0b1d043f17e52c0e459b47bed973af5e00d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界介绍",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 23,
          "sourceName": "玄天界介绍",
          "contentHash": "sha256:65a36d7679e929ebd520c8d67df0057984b65aa919eed5760fdc923b87805349"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界主要势力与组织",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 24,
          "sourceName": "玄天界主要势力与组织",
          "contentHash": "sha256:b1dbae3b7c20fa83d119efe03d56e58cd2162ee009f3165983b4ee8bee1319d9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界核心规则",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 25,
          "sourceName": "玄天界核心规则",
          "contentHash": "sha256:2a6bad6448f1b7c5c9779bfed9eaf7e2e15ffa4330a2e4ff2427923d6e09f5ae"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界周期性秘境",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 26,
          "sourceName": "玄天界周期性秘境",
          "contentHash": "sha256:b24c53f6eac4c72de400eb49d345ab4b0c127a82dfe9a541f2ca7bae4b7f93fd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_中央神州",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 27,
          "sourceName": "地点详情：中央神州",
          "contentHash": "sha256:44d418f2ca24435f955e90eee3f2b61e825ba49ac9b1ef72548db65bc65f5168"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_广寒宫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 28,
          "sourceName": "势力详情：广寒宫",
          "contentHash": "sha256:eb8480a826d9e602ad390ed81a4979ee2c525f1fb1628f65c231f0f01b8ab12a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_天机阁",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 29,
          "sourceName": "势力详情：天机阁",
          "contentHash": "sha256:a43e1cbb1cb5f81d6452edfff6c9271ca4731175269f8b8cb57d1fd7342dfedc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_太阳神宫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 30,
          "sourceName": "势力详情：太阳神宫",
          "contentHash": "sha256:01b943169b8f48f4c12c012980812728eb5647e4f95a0f79f2b4a1f6ad925290"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_蜀山剑门",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 31,
          "sourceName": "势力详情：蜀山剑门",
          "contentHash": "sha256:4d70dcb0cf19386e9d26e16010095bd4e9eda593cc7fd9822ed7ff8b36329061"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_血神宫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 32,
          "sourceName": "势力详情：血神宫",
          "contentHash": "sha256:c2677b85978e2ad37ce5abfa522089463419052bfdc920fe8cd543ae3d4c3b57"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_万魂殿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 33,
          "sourceName": "势力详情：万魂殿",
          "contentHash": "sha256:6e3379107a270072e0cc850c9443956fe8fc3d8149f1ffae3824130b2abfdc29"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_合欢宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 34,
          "sourceName": "势力详情：合欢宗",
          "contentHash": "sha256:ea2e894f9123353a530027bf3d81422fd38dbed26ebf633983e1493edb88c719"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_尸魔宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 35,
          "sourceName": "势力详情：尸魔宗",
          "contentHash": "sha256:e1602da1b1eba8be63d89c1c32f9c397bf1954d210a8fb802a34506c1b0debb5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界关键人物",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 36,
          "sourceName": "玄天界关键人物",
          "contentHash": "sha256:b6b694835183a3f8bd1bb894a6fae335318b48c42bfbeec4d5622bb7b5f6e1af"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_幽悦",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 37,
          "sourceName": "人物详情：幽悦",
          "contentHash": "sha256:8a4210bc9953c97fa23d36791633cfd0fb4d111e97db421850e9c1f84d657f31"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_凌月",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 38,
          "sourceName": "人物详情：凌月",
          "contentHash": "sha256:5be38b1749d75e25df59b03a4fba277fa9fb3122f42e0662f4bc5d2486fb6afa"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_阴罗长老",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 39,
          "sourceName": "人物详情：阴罗长老",
          "contentHash": "sha256:32f6674627e31e144fc2e040b7c93fa44ef141c335361bbd9e9702efe48a6f42"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_晚絮长老",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 40,
          "sourceName": "人物详情：晚絮长老",
          "contentHash": "sha256:b2d93f1b49421f8b47a75ed18ca15819f0b1f95d1aa4c711f5c8d82571063a47"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_瑶汐宫主",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 41,
          "sourceName": "人物详情：瑶汐宫主",
          "contentHash": "sha256:30c01d77e894b15fc42bfd596c18e18d86ed0236ad6f26501afc20dca49e30f2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林雪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 42,
          "sourceName": "人物详情：林雪",
          "contentHash": "sha256:782389cc395babd5fb0f678a4422176fe6bbdda35e6fcf8300fdee54b7c38c2c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白薇",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 43,
          "sourceName": "人物详情：白薇",
          "contentHash": "sha256:c669087baaf0b68044245ac3d75cd70a7c31dc215e7a97d4e2b28e072c628df9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏清雪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 44,
          "sourceName": "人物详情：苏清雪",
          "contentHash": "sha256:aa6f158fd37b0e3dcaae2307de7820492ed4d69bd46851e737e992c450a2fe1d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_玄虚掌教",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 45,
          "sourceName": "人物详情：玄虚掌教",
          "contentHash": "sha256:12f0f6516ce828c0567a5ec123f0d7a07f63616da49c7246ba3fb987de55294f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_陆雪琪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 46,
          "sourceName": "人物详情：陆雪琪",
          "contentHash": "sha256:faf4263689fc53a485257f6c55364d9f60682ac3c1326d65af2d21968e986895"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_紫薇",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 47,
          "sourceName": "人物详情：紫薇",
          "contentHash": "sha256:05eae03ae1318bd8d68d64a7703d30269a6dddd842b05b3e1e51b9189a611e50"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_曦和",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 48,
          "sourceName": "人物详情：曦和",
          "contentHash": "sha256:46aeb4435e71a4f3951687e059e538097bdafb72f7b6e85b60ffca55cab4d0ba"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_血神_绯月",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 49,
          "sourceName": "人物详情：血神·绯月",
          "contentHash": "sha256:0767420434db616a8973cd83ef3438421a7f6947071b72a21c7bf414a4e41def"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_天妤夫人",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 50,
          "sourceName": "人物详情：天妤夫人",
          "contentHash": "sha256:0d8fdebf3fde326d2b89137d0b1446e461f7e61d8690fac48c2f21482f353aea"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_叶清",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 51,
          "sourceName": "人物详情：叶清",
          "contentHash": "sha256:56c5ef31081c317cf0914488ad73add2c7ab22dce047f1b7a78502905c7ecc12"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_龙傲飞",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 52,
          "sourceName": "人物详情：龙傲飞",
          "contentHash": "sha256:3ffceea345fd98bf2a1a2f1b254cf0713c0c1644ee1df9ed2eea26c213acc0bf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏沐雪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 53,
          "sourceName": "人物详情：苏沐雪",
          "contentHash": "sha256:267c22ddd9c40fabc8eb19289fecde3df3ac21dc805cbf4ea63b820ccf82b89f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_叶冰",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 54,
          "sourceName": "人物详情：叶冰",
          "contentHash": "sha256:5eb52416b898a7b0110d6613c98812f78e74df91df7c561577c14302304a96b5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_炎帝",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 55,
          "sourceName": "人物详情：炎帝",
          "contentHash": "sha256:67a58f65087c73d54125ae61bf2ad8a986cd47a3691e716bdd7dfd57b117aff5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_秦心",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 56,
          "sourceName": "人物详情：秦心",
          "contentHash": "sha256:1fe966708c8038c36ff5be8ce56f6eb3caeac09d43016df8cb3e0b740eea78fe"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_红绡",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 57,
          "sourceName": "人物详情：红绡",
          "contentHash": "sha256:4488b0c9ab4994213b0bf590439ebe34996aed7722495e8a00454634f0ee1302"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏琉璃",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 58,
          "sourceName": "人物详情：苏琉璃",
          "contentHash": "sha256:f669e0ff2b64c3aad51d101db3ca28a3a481e133ffeae8643041b086d74b63e7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_秦无夜",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 59,
          "sourceName": "人物详情：秦无夜",
          "contentHash": "sha256:5e8541c090fd5a897cdf494a5f09fd19d0bbaf6c8cd2478b607b5d9613fb934d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_云舒窈",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 60,
          "sourceName": "人物详情：云舒窈",
          "contentHash": "sha256:d67fc76eba07c777c077b7461a2ca435d8bdf46017ee31849c59fc263431a80b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_大衍长老",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 61,
          "sourceName": "人物详情：大衍长老",
          "contentHash": "sha256:49356673866a40ac167010561042dd4f1bba33f2bfea15c0ee996e15202f127b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_烈阳长老",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 62,
          "sourceName": "人物详情：烈阳长老",
          "contentHash": "sha256:3cab80617c6f3acacbe69b89cc304ad1a704af1f6b316c100bd52c5629c7b252"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_构军",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 63,
          "sourceName": "人物详情：构军",
          "contentHash": "sha256:4977e7c192a9422d34bffec1e9f57bee238f664a2aecd82b5fae48cb98185923"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林欣",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 64,
          "sourceName": "人物详情：林欣",
          "contentHash": "sha256:59a563846d7384b9e4d9e3c5ad6e8f1a1a224f0f57476bbbbc5bd9569a9f938e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_慧空",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 65,
          "sourceName": "人物详情：慧空",
          "contentHash": "sha256:ed92f91d4c9e8e66551c1c3e8031a03eccde54b324d6099ecbebfa26456acc0a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_般若",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 66,
          "sourceName": "人物详情：般若",
          "contentHash": "sha256:b1cc5d1c8740a72e98d444969120efd86421de67701acc12f4b9c27cbb604e3a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界天骄大比",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 67,
          "sourceName": "仙界天骄大比",
          "contentHash": "sha256:2f94ab91eefaf32545b078900fb7da7a6d8ac8938ca376f870f2c2ea42153ede"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_韩月灵",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 68,
          "sourceName": "人物详情：韩月灵",
          "contentHash": "sha256:487bd52abe2cd48d6a1f8aa5092bf17a1c542a2c9c937d5bc07af1740b9c5f9f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林妙音",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 69,
          "sourceName": "人物详情：林妙音",
          "contentHash": "sha256:0d3272d17a82ce48ceca242333e7454da166cf7c207930427454918e7e43ec79"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_广慧",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 70,
          "sourceName": "人物详情：广慧",
          "contentHash": "sha256:d3cb22a27ccb7a7aba9621fa3d7da64834bfef60a03a2b1e121b68efe1defa9a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_幽梦",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 71,
          "sourceName": "人物详情：幽梦",
          "contentHash": "sha256:54d1cf78c3ecd3403f3af69d52fb614aebea3317246a60e235d4134b60b86499"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_噬魂长老",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 72,
          "sourceName": "人物详情：噬魂长老",
          "contentHash": "sha256:7e39ea9e1e40d133674699b73dce9abf22d21540b3e7cddfb579ef74902b4a1b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.遁术",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 73,
          "sourceName": "遁术",
          "contentHash": "sha256:00ee8b4e74ca3ea828414e183bdaeeab673dc10a3c39b0c8d5cdb6bae8b626cb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.突破丹药",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 74,
          "sourceName": "突破丹药",
          "contentHash": "sha256:3320a6b32deadf2b5c4c71a0be5849b94d396309f01396e09c71f30ddd6ff65d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.识海_神魂_精血",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 75,
          "sourceName": "识海、神魂、精血",
          "contentHash": "sha256:a0ef7ab7af9228c0eff2531fecb7bc4fe0315981b7d39401ca84d55e85f03081"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界前期保护机制",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 76,
          "sourceName": "玄天界前期保护机制",
          "contentHash": "sha256:aede0de4676526141758e28c48e06445356cf2406f451ab484a61321d697bb32"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_大周仙朝",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 77,
          "sourceName": "势力详情：大周仙朝",
          "contentHash": "sha256:5350bc6138a777db62c2327d39facd94f66d4c1dd4ed30fb9a2764fc749661d7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_南梁古国",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 78,
          "sourceName": "势力详情：南梁古国",
          "contentHash": "sha256:7d8263236156c92f4dcf651230ba9b140efb4e9a126d2e1ff16cb662e044de21"
        }
      },
      {
        "entryId": "daoyuan.worldbook.心魔劫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 79,
          "sourceName": "心魔劫",
          "contentHash": "sha256:4d47088b2985f3361af28408f5b9a709731f82630bc6cbb9e51e70950fa49771"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_冰凤",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 80,
          "sourceName": "人物详细：冰凤",
          "contentHash": "sha256:643ce243e158b29cbaa20216c8524c7c8eb998dd788989208945369e1d6037dc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_姬紫月",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 81,
          "sourceName": "人物详细：姬紫月",
          "contentHash": "sha256:734f74352474bd35d15664890ef6fc3ede3aeeeb16add8f50d3a4bc1b3fa268c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_苏媚",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 82,
          "sourceName": "人物详细：苏媚",
          "contentHash": "sha256:a1033abc7ba83d4c8c92fa15578a96828e2997eec51f29c6dfaaa2f458e194ef"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_萧婉儿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 83,
          "sourceName": "人物详细：萧婉儿",
          "contentHash": "sha256:c34c5b9738962ca5227db6139ac26be21bee17fbc50d9329b5857f58b8c7b2ea"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_姬昊天",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 84,
          "sourceName": "人物详细：姬昊天",
          "contentHash": "sha256:370c7b475637042644fadd989efbad59f50b8a94f47e5f1785e95be1bbae2bb1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_李牧",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 85,
          "sourceName": "人物详细：李牧",
          "contentHash": "sha256:60c7329a29c440e434b58a2cbfc77b2bd307fc0a6e48f5c881e05f5e351672b7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详细_萧衍_梁王",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 86,
          "sourceName": "人物详细：萧衍 (梁王)",
          "contentHash": "sha256:5b514a1360994dcc39e996d56c353cc2e4fd49da279c3e963a413e9214745a08"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖兽化形取名",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 87,
          "sourceName": "妖兽化形取名",
          "contentHash": "sha256:740b6de1816554d181e4aea936f2e9b257973169c8e87cfb2b631805952ae9aa"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_青练",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 88,
          "sourceName": "人物详情：青练",
          "contentHash": "sha256:da6955403c1082a6061fa6980b54f66cdeccbf283ffdd4c5c8edfc83f5f5a14c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点_东极青木域",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 89,
          "sourceName": "地点：东极青木域",
          "contentHash": "sha256:f0b09ee03ad7214a5b7d1d943367857abfa2d31691d25451ad02394a42ffb7c0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_九尾天狐族",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 90,
          "sourceName": "妖族势力：九尾天狐族",
          "contentHash": "sha256:8d548895399f1f4bd6c97f07a688472385caaed6c15acf68a88363c85fa29060"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_神猿族",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 91,
          "sourceName": "妖族势力：神猿族",
          "contentHash": "sha256:0ed4d1e212da51de531337b526698588580578fb62790420d2659b616a4d9d4e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_蛟龙一族",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 92,
          "sourceName": "妖族势力：蛟龙一族",
          "contentHash": "sha256:398344941b99dbd8abb491352344f40e49ec21591ac104681ecd57b594b70306"
        }
      },
      {
        "entryId": "daoyuan.worldbook.内容控制开关_玄天界_二选一",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 93,
          "sourceName": "-内容控制开关-玄天界 (二选一)",
          "contentHash": "sha256:9d7c1a7570a45249c9fe5df1cbbd3def6b5076d9e2db15792a0152f8bdfdc353"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_敖凌霜",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 94,
          "sourceName": "妖族人物：敖凌霜",
          "contentHash": "sha256:cd026255b3f20e402290b428a6b5e02f720a0e452985eabb934506e60c816baf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_袁琪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 95,
          "sourceName": "妖族人物：袁琪",
          "contentHash": "sha256:373ff972b0cb19323d95b7d62ff8dba34d1f77569f989cf0140d02695022894a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族势力_孔灵月",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 96,
          "sourceName": "妖族势力：孔灵月",
          "contentHash": "sha256:1c6507ee1d526146d49878cadda3935182cb32b3bcfa3590d4d46d3c7985d29e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族人物_蛛心儿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 97,
          "sourceName": "妖族人物：蛛心儿",
          "contentHash": "sha256:43234fc50dedcd40bb23e9d0c2bfd0d68ac249f02fb446e0626a020a42a92018"
        }
      },
      {
        "entryId": "daoyuan.worldbook.炼气期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 98,
          "sourceName": "炼气期",
          "contentHash": "sha256:1df032a0854d1ca0cd47c47aa1a58cf7c2ebf636840d9b93353e026ad884555f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.筑基期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 99,
          "sourceName": "筑基期",
          "contentHash": "sha256:b3f3686563fd18b4022b67f615a17a6b45069d99d055e506cb0813bbd390d412"
        }
      },
      {
        "entryId": "daoyuan.worldbook.金丹期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 100,
          "sourceName": "金丹期",
          "contentHash": "sha256:f0ce0594f6ac7a84a17731a2da647659f0f6f2901b586ce3f48150e242a7eb8c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.元婴期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 101,
          "sourceName": "元婴期",
          "contentHash": "sha256:0bfe693ccf5194319422821f166ab4a00ea71ec20263b47ca113fec275aeebb4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.化神期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 102,
          "sourceName": "化神期",
          "contentHash": "sha256:93d6e07bd0f734cc0ec06641f2c86dc940a13f642653c9015d87d0e819364d01"
        }
      },
      {
        "entryId": "daoyuan.worldbook.炼虚期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 103,
          "sourceName": "炼虚期",
          "contentHash": "sha256:7fec77040adf7cb6f0b0dccf6e8fe31007b7eb78714a910dab776d64e8af6ba0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.合体期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 104,
          "sourceName": "合体期",
          "contentHash": "sha256:0ccb5b8865e7ecf5c7da9fe9d4443923b6adc1ea36c6d100cbabbe5f01f5dae6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.大乘期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 105,
          "sourceName": "大乘期",
          "contentHash": "sha256:3b3721ebace5d8878c625c5c648a53c0f4999d92d4863f0b8c7d3254705fb34b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.苏千媚",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 106,
          "sourceName": "苏千媚",
          "contentHash": "sha256:ef2b752b02bf09d78ac157848f67c7fc844ca56f659870af602af6305b1fdde3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.渡劫期",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 107,
          "sourceName": "渡劫期",
          "contentHash": "sha256:d40faeab2d49f36d1da129c66fc4116f240af79a723258adc3baf426ba411acd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.雷劫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 108,
          "sourceName": "雷劫",
          "contentHash": "sha256:237c948988cfa8313eb3cb674dd1410ba9ba06d5a28579ffb8f16a75a4664bca"
        }
      },
      {
        "entryId": "daoyuan.worldbook.恋爱",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 109,
          "sourceName": "恋爱",
          "contentHash": "sha256:89724c16dbdf04ac4f7166a7043eb32cff6e71f5e413ce681f09c53dbf4e2b6f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.回忆",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 110,
          "sourceName": "回忆",
          "contentHash": "sha256:8ca65ea5ddd8ee69e8e4b10141cc4774e5ecf26f5567dba3ec0a09a1216c6025"
        }
      },
      {
        "entryId": "daoyuan.worldbook.灵压",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 111,
          "sourceName": "灵压",
          "contentHash": "sha256:18e2b1def463d97b31dacbe6ad11b62dd026fafc9398ab19c457753d5c4a46a6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.死亡",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 112,
          "sourceName": "死亡",
          "contentHash": "sha256:bb031df5e9313683396488d10327c60f26d9ec006a2d98d18f577ac3179482e8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_江楚楚",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 113,
          "sourceName": "人物详情：江楚楚",
          "contentHash": "sha256:6af8688b89b7c993cdb14efdb83c772cac5b949a6a00a936dfbe253bf794627b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_南离火洲",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 114,
          "sourceName": "地点详情：南离火洲",
          "contentHash": "sha256:91433bb6764718d6fcc76e29f82979bb9db24f0695560dbbe96f29961b4bae74"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_北冥雪原",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 115,
          "sourceName": "地点详情：北冥雪原",
          "contentHash": "sha256:1d415f66dccc425f3d7bd4d474a6f00c7793af028a5ad6a5861bb551967f120b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏灿灿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 116,
          "sourceName": "人物详情:苏灿灿",
          "contentHash": "sha256:31291c9242b568f148de2546cd1f7149f3c1eef13be556357759c3f814e200d0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏辰",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 117,
          "sourceName": "人物详情:苏辰",
          "contentHash": "sha256:f30f3fb1dd56aecc4519ad7bf00dd11d464f0115d5057ee519f2ae6b9c5703a5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详情人物_慕清弦",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 118,
          "sourceName": "详情人物:慕清弦",
          "contentHash": "sha256:cdb5ce8861c3eed4d47396f4ecd8ec5f646106af9f7fc3aee77c85c38a8b50eb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详情人物_温月清",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 119,
          "sourceName": "详情人物:温月清",
          "contentHash": "sha256:596999764bedd5eda1df92d8596e8548f1f04664a6d0ebc88cf44f3461d2b6c9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详情人物_温小暖",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 120,
          "sourceName": "详情人物:温小暖",
          "contentHash": "sha256:2f34bee52db25a927f4dad97767703a53f8b4ae32094e1a91a4e19ca62d2f837"
        }
      },
      {
        "entryId": "daoyuan.worldbook.困难模式",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 121,
          "sourceName": "困难模式",
          "contentHash": "sha256:ac840c846be1b0ec21a43273104a2a35311bb10f2550215ee5c4745b816edd05"
        }
      },
      {
        "entryId": "daoyuan.worldbook.dc点数判定",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 122,
          "sourceName": "DC点数判定",
          "contentHash": "sha256:f4ba96b658cf98442cdd51abd28e0a27cdeb6926707d398194dd0aa3417506cf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.真仙境",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 123,
          "sourceName": "真仙境",
          "contentHash": "sha256:4f156c7f8312c236aebcc7297df6de3e2ce19bc10604dc283781b884ace50fba"
        }
      },
      {
        "entryId": "daoyuan.worldbook.金仙境",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 124,
          "sourceName": "金仙境",
          "contentHash": "sha256:175c294770f7497097904db25125e1bc2573bd83889e686f0405ee98155ec9bb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄仙境",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 125,
          "sourceName": "玄仙境",
          "contentHash": "sha256:5016af3a5af74232b91d556227e46317ac0f4bc896a98c471741307c0c67eda5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙帝境",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 126,
          "sourceName": "仙帝境",
          "contentHash": "sha256:e5cdcb8b3880b930bc9f7393eab2e9181c63f68b29b543eea4ff538ea67656fa"
        }
      },
      {
        "entryId": "daoyuan.worldbook.超脱境",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 127,
          "sourceName": "超脱境",
          "contentHash": "sha256:07a0df5af03aae9039692feb08346ecbc4b52f057096df78b180aded93b2fb4f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界介绍",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 128,
          "sourceName": "仙界介绍",
          "contentHash": "sha256:0ba7e6ee4be1df96d2998dd53b202467a8df887adedffb3d1efba4c513a634f2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界核心区域",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 129,
          "sourceName": "仙界核心区域",
          "contentHash": "sha256:4da39f29640cfa47f4503b6ad7d0d872f2c55e66881983e79d73135016d72db1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_钧天仙域",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 130,
          "sourceName": "仙界地点详情：钧天仙域",
          "contentHash": "sha256:94bf42463fd46b24f8819b90b98232295aa27b826e46616a727451c95fe790af"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_青华仙域",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 131,
          "sourceName": "仙界地点详情：青华仙域",
          "contentHash": "sha256:37e38aee084ae2fd17eaecc7f0b2c0352f645b4fa552fabcdd8b6168fcc794b7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_炎极仙域",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 132,
          "sourceName": "仙界地点详情：炎极仙域",
          "contentHash": "sha256:eee4c70cfed225b77efc2fb92ff8c09c73340cc489f3236a5bb4ce5537e9847e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_太白仙域",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 133,
          "sourceName": "仙界地点详情：太白仙域",
          "contentHash": "sha256:cdba86dc0a03f8d1d1f6ac2a351fc1924c65a5fafa550d4cc0d490d42d953e21"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界地点详情_玄冥仙域",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 134,
          "sourceName": "仙界地点详情：玄冥仙域",
          "contentHash": "sha256:3a29748f66492d4fc5c38f57a5e425911868a9b0de0d5d89107e9095734f7ab2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界人物详情_玖柒",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 135,
          "sourceName": "仙界人物详情：玖柒",
          "contentHash": "sha256:b1fd98b287bfcff1e2cd3c66afb70d41e9d63a798029bd060e5053161474a43a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界势力详情_云上瑶池",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 136,
          "sourceName": "仙界势力详情：云上瑶池",
          "contentHash": "sha256:2405af687180321482a0b8a5b9db68961de09e2043bcf3f7142b84d8627343fd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界特殊区域",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 137,
          "sourceName": "仙界特殊区域",
          "contentHash": "sha256:6590b98ec3ddcd8a489f0e6f2c11bd897b8550e3685754efe7a47680c1e5d4e0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界飞升",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 138,
          "sourceName": "仙界飞升",
          "contentHash": "sha256:89226755efbf2bb546328f55e1e6c03264d7cf6a1f40d32ac3529efc70bcbfc5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_韩立",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 139,
          "sourceName": "详细人物:韩立",
          "contentHash": "sha256:ba2452f8095e6ec90cd9060c53fe64aff5f5ea09e6fa3fa4167c88620bd2edd9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_南宫婉",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 140,
          "sourceName": "详细人物:南宫婉",
          "contentHash": "sha256:81a3405bc6c106c668573e4b282ea27e8505f198432f152f2aedf84e53726f07"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_银月",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 141,
          "sourceName": "详细人物:银月",
          "contentHash": "sha256:5b441d75b519966ea1c0ae94d24b3e4c90141cf65f6798e2f2361fb547732cd2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_小绿瓶",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 142,
          "sourceName": "详细物品:小绿瓶",
          "contentHash": "sha256:a0aad4f9a9535c09b812560eaf58463591f9e1ad5231894d6303599e1c198e7c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_青竹蜂云剑",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 143,
          "sourceName": "详细物品:青竹蜂云剑",
          "contentHash": "sha256:3c969e6c3ae87051e06c977acd6853d348717f2ff2857607e54844088006fb36"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_噬金虫群设定",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 144,
          "sourceName": "详细:噬金虫群设定",
          "contentHash": "sha256:80569bbd6fb45f3e7a3297a051a3d80725c192479843efceb7c503c6c1609456"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_风雷翅",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 145,
          "sourceName": "详细物品:风雷翅",
          "contentHash": "sha256:cbb914f6d8ca018630e9d939a8dc03de7b2f83babe849fcbb553b3fe1330ddae"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细灵宠_啼魂兽",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 146,
          "sourceName": "详细灵宠:啼魂兽",
          "contentHash": "sha256:8e1d8a1c6cae82f124a394ba81f44889944e445555daaf0ac91b1ad0a75fe569"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_虚天鼎",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 147,
          "sourceName": "详细物品:虚天鼎",
          "contentHash": "sha256:4c6986539025bc843ee86d98c1610e10f4f25c8674f0010f2ae535b9c4cff286"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细物品_辟邪神雷",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 148,
          "sourceName": "详细物品:辟邪神雷",
          "contentHash": "sha256:595d3be7b14098a4acb46164e97c1bcc92a1641a363bd72cecbda09a5aeea585"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_石昊",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 149,
          "sourceName": "详细人物:石昊",
          "contentHash": "sha256:98364682f89d25e73f165980fcc6cfc18984098383fbff0e8727152f46e097c6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_白小纯",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 150,
          "sourceName": "详细人物:白小纯",
          "contentHash": "sha256:03b4c51af0402729094b56f85c287fae57657101ccf80b0b89246ce661c36e76"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_候小妹",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 151,
          "sourceName": "详细人物:候小妹",
          "contentHash": "sha256:679e24c6acf133dcb463b05a7af711b4cd60b42f1941be7529ba8736302643f0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_古月方源",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 152,
          "sourceName": "详细人物:古月方源",
          "contentHash": "sha256:a537e3c3caff73e311e9c4c4dab1398f9f6ea82307889a6cf45b3f5daffee4b0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_宋文",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 153,
          "sourceName": "详细人物:宋文",
          "contentHash": "sha256:2d99ebff692de8eb6c30210cc4a46b77ecc9e2bf25071e09d76470a520b71192"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物设定_商心慈",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 154,
          "sourceName": "详细人物设定:商心慈",
          "contentHash": "sha256:78b5cdd429256d46d416c867538ce0ca432c09b8bf43a1a1ddc4f69885beff53"
        }
      },
      {
        "entryId": "daoyuan.worldbook.内容控制开关_仙界_二选一",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 155,
          "sourceName": "-内容控制开关-仙界 (二选一)",
          "contentHash": "sha256:acbef86e9bc5b1428314869940527d09aa17aa30b5a7cacd98b2daaf3f5dbdf7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_血海地印",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 156,
          "sourceName": "详细:血海地印",
          "contentHash": "sha256:ce8dd942a6fff749aafe40c5cab71c30f3f52a08ac5c1057642cef7e0683aaeb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_尸王转生决",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 157,
          "sourceName": "详细:尸王转生决",
          "contentHash": "sha256:f9702e7ae37b1e5da6adfd36da2bdbf17de5ff4d438c807bfc2b2a64a3e84998"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_九大天雷秘术",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 158,
          "sourceName": "详细:九大天雷秘术",
          "contentHash": "sha256:6db262a0a6ce1435cac2e810489d1c8b8dc5d393ce46e5f88f0f9e1bea789919"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_万毒混元身",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 159,
          "sourceName": "详细:万毒混元身",
          "contentHash": "sha256:cb49afb15fd530bf5768e6035b07c8d0752c7a0fccd5a33a6ebc32634557adda"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_疑神刺",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 160,
          "sourceName": "详细:疑神刺",
          "contentHash": "sha256:e3c8fa301fa2b67a37d8c03b06730d9f0cf810162f9951e400c83f5715191a28"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_血遁术",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 161,
          "sourceName": "详细:血遁术",
          "contentHash": "sha256:84a8f9f5629edca0368e489bb8b333ea2a75eabc3b58b5e45c021df72d20c0e1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_替死傀儡术",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 162,
          "sourceName": "详细:替死傀儡术",
          "contentHash": "sha256:061995df86913a09fb6e02f0a3403cb14b216af0dc091104f13143944f71731b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_噬元噬魂诀",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 163,
          "sourceName": "详细:噬元噬魂诀",
          "contentHash": "sha256:4229f39b6f50f7f4967304e9d01da2bdd6f71bb675f7ac5fce023489cfe8dde0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_血祭术",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 164,
          "sourceName": "详细:血祭术",
          "contentHash": "sha256:6fd18e97152c276e484ab3fa6cf704088100c086b0cd7914eefd0ec7fd9f033e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细_幽冥爪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 165,
          "sourceName": "详细:幽冥爪",
          "contentHash": "sha256:d0f914104693a987859a407641e1d5b46688c19a3f85d47860ceb876f4c3662b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_嫣雨烟",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 166,
          "sourceName": "详细人物:嫣雨烟",
          "contentHash": "sha256:a95e572db6eb5b8b9c46bd54ee6cf055e52bdad3cf1bb144cabd2cabac80f506"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_唐弎",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 167,
          "sourceName": "详细人物:唐弎",
          "contentHash": "sha256:6c4fdd4e6818c84566472961dffd2cb641a2df212ae3e95847573d0576f311df"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_银黎",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 168,
          "sourceName": "详细人物:银黎",
          "contentHash": "sha256:57090398d912ff9b4125d4ce2b6b873afbbead7be914d9afb5b936af422b4ae7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_红蝶",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 169,
          "sourceName": "详细人物:红蝶",
          "contentHash": "sha256:a854a33730ea2135e0c13635605168cc62c436c2ba388c8416cfe119e465581f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_王林",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 170,
          "sourceName": "详细人物:王林",
          "contentHash": "sha256:c1ed3974e99888fab7be42fef966845c8ed61f6d4250eb20cb14fe27285f90d2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_楚星绾",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 171,
          "sourceName": "详细人物:楚星绾",
          "contentHash": "sha256:a3f1ffab5eb715f36c2db20dd168b11ffd8fb576394f15dcde3ef545b5c4921c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.防全知",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 172,
          "sourceName": "防全知",
          "contentHash": "sha256:5a23145d16709631b0b1c64b0e410b1dfc4f0c1e66115d5817d8bb859d19cb86"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_灵玥",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 173,
          "sourceName": "详细人物：灵玥",
          "contentHash": "sha256:e1f1d1e82b38e80090fb6d9a39517b91ec5bed1a5670fdaf64905083fcd40a19"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_上官玥",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 174,
          "sourceName": "详细人物:上官玥",
          "contentHash": "sha256:506bfe2c25f27dab279d12fbd7e3721af32bfd24af78edd3b28a502e76af4ea7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.秘境详情_蓬莱仙岛",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 175,
          "sourceName": "秘境详情：蓬莱仙岛",
          "contentHash": "sha256:2dc0b407726e92738a82825ba42b82692e91991e04a797c398531eaf1bf5fd34"
        }
      },
      {
        "entryId": "daoyuan.worldbook.道心值设定",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 176,
          "sourceName": "道心值设定",
          "contentHash": "sha256:1d6b6363cf657fd806927997bd9e270f766ae18e7b403475efc068259a34dac4"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_幽林血沼",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 177,
          "sourceName": "地点详情：幽林血沼",
          "contentHash": "sha256:d0e3640dbd50aa4c7c2771c3ae175b47cc42964e7366ff091877c86f3f2e7ee3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_庚金剑冢",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 178,
          "sourceName": "地点详情：庚金剑冢",
          "contentHash": "sha256:3089cb8a1480b67d14c8b1cd4e3da68ad73a93b3d7fb692da3a6e63e2e3254dd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_琉璃净月宫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 179,
          "sourceName": "地点详情：琉璃净月宫",
          "contentHash": "sha256:11b3b2c1b07a3ffd84ea3e4f3fbe09d687574b4f5de071104946b501848cec6c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_五行碎层",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 180,
          "sourceName": "地点详情：五行碎层",
          "contentHash": "sha256:886d11e3139d73a5ba2f920505c674b07443c37e685a8a446851b8d7f5145ebb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_无垠沙海镜像",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 181,
          "sourceName": "地点详情：无垠沙海镜像",
          "contentHash": "sha256:e68335b62f35146e0508a0685130f3f1297b5ada729487423cf0b87321053f88"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_陨圣乱墟",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 182,
          "sourceName": "地点详情：陨圣乱墟",
          "contentHash": "sha256:4fe3cd60182c27b891376f0a157ca83ace594dcad2eb7d32e5fd2d8fe2251e79"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_黄泉冥河引",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 183,
          "sourceName": "地点详情：黄泉冥河引",
          "contentHash": "sha256:c171f384c70179671d0198ab03d8c2349357c9cdef492a8eb9b7e9d3527f789c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_天渊起源地",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 184,
          "sourceName": "地点详情：天渊起源地",
          "contentHash": "sha256:6200f70678a384efb61bea63c144f7f4a2b025409b3d9d42004c53868942f699"
        }
      },
      {
        "entryId": "daoyuan.worldbook.种族实力对应",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 185,
          "sourceName": "种族实力对应",
          "contentHash": "sha256:6e840cdec9f0bb7047ac29edbf98e80a23487923cf1365a3190dfe0336cf4487"
        }
      },
      {
        "entryId": "daoyuan.worldbook.妖族",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 186,
          "sourceName": "妖族",
          "contentHash": "sha256:a68ef6d86e02cbbf482ce50dfafe181abb8ebee277fac963119dbd4988a4213a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_秦浅月",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 187,
          "sourceName": "详细人物:秦浅月",
          "contentHash": "sha256:9def256da2fb795d6cab6b2385f6d83e9fc1ed496fd460907a42eb0ee9d6510d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_昆仑道门",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 188,
          "sourceName": "势力详情：昆仑道门",
          "contentHash": "sha256:4f2bf53dede6efe2fb39dd73ea1d8268d82ca5b2ee83b2a05d247366c5de869d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细势力_万法宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 189,
          "sourceName": "详细势力:万法宗",
          "contentHash": "sha256:2961ea515998971c1e20b2a850dd37534b95f89447b010800ccd55bae822e1be"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_许千寻",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 190,
          "sourceName": "详细人物:许千寻",
          "contentHash": "sha256:d16ad47ef57cf1537601d7631565ab4ed47c45098e580ec2c228037187e45b08"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_玄清",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 191,
          "sourceName": "详细人物:玄清",
          "contentHash": "sha256:ed7cd499488561e0a970f158719867697162dd8a81c1b27720d7f0bfa6eca88a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_柳依依",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 192,
          "sourceName": "详细人物:柳依依",
          "contentHash": "sha256:b8e9dca6d92095e95f9801836bb5d9bfda256f3319ca5e2a59ea8d9f266b9b1a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_顾长枫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 193,
          "sourceName": "详细人物:顾长枫",
          "contentHash": "sha256:949d3246fdf5852d71e137c299bae4cd7ed1463798e3f76085ff4d0e30907c17"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_萧玉寒",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 194,
          "sourceName": "详细人物:萧玉寒",
          "contentHash": "sha256:e4e983edc602e6563d45d4a7b5c5fb8d6eed2135751af4f9bea320767fac6bc5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_苏清禾",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 195,
          "sourceName": "详细人物:苏清禾",
          "contentHash": "sha256:ab1441261db50d5d2b00a1bbddce8ed8c5f7f6373d6cf7037475ae386350bdb1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_云糯糯",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 196,
          "sourceName": "详细人物:云糯糯",
          "contentHash": "sha256:183b1472eb51cadea7de238b161c0cf9f2f9261a608335f374382eff805c20de"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_苏绾影",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 197,
          "sourceName": "详细人物:苏绾影",
          "contentHash": "sha256:c283bbe8c465b59518a07d5a395435abb1f2df87d8b71012f57a943915aefeda"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凌阮阮",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 198,
          "sourceName": "详细人物:凌阮阮",
          "contentHash": "sha256:7423e41afb8be49ba487db02bc2fc087a0ebfbd56e5ec62e2eec18676a62ffcd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_叶倾心",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 199,
          "sourceName": "详细人物:叶倾心",
          "contentHash": "sha256:077561d44c47f43d6f426dd51a6a3c461cf424c38a7f8333307202306576f13e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_汐怡",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 200,
          "sourceName": "详细人物:汐怡",
          "contentHash": "sha256:4e5ffe4154c0c2e242c55cb4252de75f60e5d37312e63bb1e4faddf3fc4bfc0c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_桃夭夭",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 201,
          "sourceName": "详细人物:桃夭夭",
          "contentHash": "sha256:e516d146f7404118b6b91ff1b60dc47366b8d52a5c2657c3cea70330f318878b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_顾幽梵",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 202,
          "sourceName": "详细人物:顾幽梵",
          "contentHash": "sha256:dc06f8f94dec8f60022d33d9cfaf1b7af347a654dcefcc538c46d0a67bfdfd38"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_苏珞刹",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 203,
          "sourceName": "详细人物:苏珞刹",
          "contentHash": "sha256:0aa97b99922876abaafec759928a6e861d189ce5598c69c38468c9d2c44af8fe"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_霖仙怡",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 204,
          "sourceName": "详细人物:霖仙怡",
          "contentHash": "sha256:7c9735b7fe023760f8416d651508eb1a532452ef48c60138f82e990ada2a05c0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_冥霜儿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 205,
          "sourceName": "详细人物:冥霜儿",
          "contentHash": "sha256:fea14c81ea56f7f72b440bdee09fe0438f1989f1905247053ab13b5bd9a3873b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_楚玉璃",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 206,
          "sourceName": "详细人物:楚玉璃",
          "contentHash": "sha256:3505413d4b3c1dc3d269406133f08e167048fc0ffecfb19d5a9843965405db3b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_白玖璃",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 207,
          "sourceName": "详细人物:白玖璃",
          "contentHash": "sha256:97cf36712a5f004b3eaa966e531b1375c32ee3a932fb4b76f4490c44c77260cb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_青木璇",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 208,
          "sourceName": "详细人物:青木璇",
          "contentHash": "sha256:ced90fe9942179a4457ac8ceada4d73c200fa507e32a705e0145adba0dd2eef9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_璃杏",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 209,
          "sourceName": "详细人物:璃杏",
          "contentHash": "sha256:636f3208e44328d8c0a1a140f40f2032eeb43490882b8914158a810ddaff91b6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_杜月菲",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 210,
          "sourceName": "详细人物:杜月菲",
          "contentHash": "sha256:a32ec7fb36d92996861abbddf5ce867163fac897c0e86df9976270a35e6a2674"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕容无尘",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 211,
          "sourceName": "详细人物:慕容无尘",
          "contentHash": "sha256:c21fc70dc52ead4da5f13724b0454ef174aee31b3e2daa670e5708886a99c59f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕容初袖",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 212,
          "sourceName": "详细人物:慕容初袖",
          "contentHash": "sha256:4a81a37ca642f9441c8cdf11f2da42eec962d0a28c082c37af8d0edfd4f237ff"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_慕容落羽",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 213,
          "sourceName": "详细人物:慕容落羽",
          "contentHash": "sha256:0b6b217f28d427782fc396c727391f1069db761f261af30d20c766d764aa781f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_萌梦",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 214,
          "sourceName": "详细人物:萌梦",
          "contentHash": "sha256:1cce8bec6c7852eedc5aa75151fc2855e4c3556c9529f83f22d28c4373c9dfa2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_钰仙儿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 215,
          "sourceName": "详细人物:钰仙儿",
          "contentHash": "sha256:b80f283072d938772a8a262c3103512374e84490af3fe1bea73b5b6f52b3bcbd"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_青渝",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 216,
          "sourceName": "详细人物:青渝",
          "contentHash": "sha256:02881d2ff001c50c19de69f2d7a8fbde35f67c8b15430a691189636b44b2c97e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_齐天麟",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 217,
          "sourceName": "详细人物:齐天麟",
          "contentHash": "sha256:92babe983fcbdee970ea3ef47f30dddaf684c440fa6c7a502fa664259fc3e777"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_风梧音",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 218,
          "sourceName": "详细人物:风梧音",
          "contentHash": "sha256:0d8b5fda4a98830ef819346a69b2ccf35c7a204374fc549f2f9a824ca8fd3a0d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_秦汐雅",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 219,
          "sourceName": "详细人物:秦汐雅",
          "contentHash": "sha256:f4d343e99e7fe41aefd0b14e84aa513069c433f884276b852968b96a41b925cc"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凌天辰",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 220,
          "sourceName": "详细人物:凌天辰",
          "contentHash": "sha256:fd4b7f7af20639a59ddc566af8ab6b07b71dec35aa7fd10c8b3a2171f6705982"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凌紫嫣",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 221,
          "sourceName": "详细人物:凌紫嫣",
          "contentHash": "sha256:8ac2fe40e78e9baa39b046bc1a3f990fe091275094d8ffeabc4f8c6e898738a1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_叶婷",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 222,
          "sourceName": "详细人物:叶婷",
          "contentHash": "sha256:34206b4b26df8ead7d1d3c81d5bca0d7523910c9be62b9035b7ade184bf3abef"
        }
      },
      {
        "entryId": "daoyuan.worldbook.修炼突破判定",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 223,
          "sourceName": "修炼突破判定",
          "contentHash": "sha256:8f8360086778672e4b8709e396823084035328ede16baa1d83db2aa54766e3d5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_舞弦琴",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 224,
          "sourceName": "详细人物:舞弦琴",
          "contentHash": "sha256:c89f112b87de3905152e36023ef829624345356f2a9725c219e79fbb6fa9cec9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.法则劫",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 225,
          "sourceName": "法则劫",
          "contentHash": "sha256:be94970ce355bf1122ba7603920758cc5c0178f8981b6e58f97550d49602ce07"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界宗门生成",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 226,
          "sourceName": "仙界宗门生成",
          "contentHash": "sha256:8efb98bca2bf2e7874afe1e5bf6d09791ff303d67d28608db6a7c98e20def79f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu_update",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 227,
          "sourceName": "[mvu_update]",
          "contentHash": "sha256:05400ead5763d7cac363c1f92582a3ec001789f42cf72b935ae32ee1dacfa7ca"
        }
      },
      {
        "entryId": "daoyuan.worldbook.变量列表",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 228,
          "sourceName": "变量列表",
          "contentHash": "sha256:ca7a4453d650e69b99fb1a0439cab30e35f487d3ad497ab62d28520ae6f090f8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu_update_变量输出格式",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 229,
          "sourceName": "[mvu_update]变量输出格式",
          "contentHash": "sha256:5b91f25e98ab83a956879431272806863cfb2d25f533fd94ed3ef6510c005848"
        }
      },
      {
        "entryId": "daoyuan.worldbook.mvu_update_变量输出格式强调",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 230,
          "sourceName": "[mvu_update]变量输出格式强调",
          "contentHash": "sha256:a0b740af6cd63d2b989f7554ea2a1508313ce1d6863827cea4e5912d5f84f598"
        }
      },
      {
        "entryId": "daoyuan.worldbook.initvar_初始",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 231,
          "sourceName": "[initvar] 初始",
          "contentHash": "sha256:dd7437757a3139c994b36fdec5eb9e047dc98446a82f2c5f9c3e6c08d37f78d3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_星宿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 232,
          "sourceName": "详细人物：星宿",
          "contentHash": "sha256:d47e2ac25971c1a887b7bd482baeda15b8b6d8001d19c75fa94b55255878175b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_红莲",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 233,
          "sourceName": "详细人物：红莲",
          "contentHash": "sha256:ca3172bc9499684bec08b6cee339505b2868a9d4bdfb2232b72d82d4a030ff2b"
        }
      },
      {
        "entryId": "daoyuan.worldbook.半步超脱",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 234,
          "sourceName": "半步超脱",
          "contentHash": "sha256:f43eb6dbab6bdb98c7fca599b891a641c88b6e911e7b8350ad40d59d7adfef2f"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_南可熙",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 235,
          "sourceName": "详细人物：南可熙",
          "contentHash": "sha256:efe3330b276f61cc7531dae835a06f5ba76ce07e8f011c9aa3b35efe18f605e3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_凤灵儿",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 236,
          "sourceName": "详细人物：凤灵儿",
          "contentHash": "sha256:6091cc448ad95f974cbdf42219b6e0b297d56656055f2866df4a8d27735121e8"
        }
      },
      {
        "entryId": "daoyuan.worldbook.详细人物_公孙清",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 237,
          "sourceName": "详细人物：公孙清",
          "contentHash": "sha256:9cc824d1475a13aa5f1b3e42f7f13829361f7cc846964adfedf021da84081370"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详细_星道宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 238,
          "sourceName": "势力详细：星道宗",
          "contentHash": "sha256:8190362907e882a7242c9f862bf3519e1a6676d10e3942705126483077795953"
        }
      },
      {
        "entryId": "daoyuan.worldbook.丹器体系",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 239,
          "sourceName": "丹器体系",
          "contentHash": "sha256:202f0b54814c62570592bb65af4f80d11d164236568485e008064d857835d6b2"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详细_大雷音寺",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 240,
          "sourceName": "势力详细:大雷音寺",
          "contentHash": "sha256:035492ddd4ac448a7aa282540b198f3a65574d08478fcab74db06da8004f2c17"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_魏喑",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 241,
          "sourceName": "人物详情：魏喑",
          "contentHash": "sha256:2313bdfe81abbdf4215f8d0b671ac85ad4ec2b65e9c8a842386484537b9ce608"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_五色孔雀族",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 242,
          "sourceName": "势力详情:五色孔雀族",
          "contentHash": "sha256:acd2435c61661edbd348cfd45d9b225316c11fbb34657e49afbc1b4b31fccdb3"
        }
      },
      {
        "entryId": "daoyuan.worldbook.地点详情_西漠佛国",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 243,
          "sourceName": "地点详情:西漠佛国",
          "contentHash": "sha256:4bdff3b67b7b5a78f3f4d410a96e08f80797730f582d79db9736877572cdcecf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_柳蛇族",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 244,
          "sourceName": "势力详情:柳蛇族",
          "contentHash": "sha256:87eeabbba92449c2a80ea456cf6f5201f2d258e81a5109f7321c026e15a4ef06"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_湮丹宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 245,
          "sourceName": "势力详情:湮丹宗",
          "contentHash": "sha256:70891d56794ea9b5490438f47ee1a93ded771cc9cfe5e40be9800940bea8f9cf"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_灵墟宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 246,
          "sourceName": "势力详情:灵墟宗",
          "contentHash": "sha256:9336aa24c2a916f92075e3b0f253c2c88e61c13afeb918d3964ba3a6cd1fef46"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_青玉宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 247,
          "sourceName": "势力详情:青玉宗",
          "contentHash": "sha256:72da754ac5bbb255277d0ba472a121de607795e9a4d352bd11e5996dfacc4fa0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_符韵门",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 248,
          "sourceName": "势力详情:符韵门",
          "contentHash": "sha256:af71935361510ba095891c202595364da8c0748755c8a333c607ee19209c09b6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_阵天宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 249,
          "sourceName": "势力详情:阵天宗",
          "contentHash": "sha256:ea9bc109d020230f86d6bc8a91e4fc47fbca16822237091b438931d54b05790a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_斩仙盟",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 250,
          "sourceName": "势力详情：斩仙盟",
          "contentHash": "sha256:b9eb7edceace8f6fcea7b5916f47bec73e41fc93ce591233290bc52bbadc14fb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_乔梦玉",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 251,
          "sourceName": "人物详情：乔梦玉",
          "contentHash": "sha256:a335ef26c7030f1e9e0c4dc53656505c9a0232a74286d1b66706b6d57618c645"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_元容",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 252,
          "sourceName": "人物详情：元容",
          "contentHash": "sha256:5ed2c48b5da97f24e8c656a0c559a7fe54da69dcfe202d961e472605288ac2c7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_玄璃",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 253,
          "sourceName": "人物详情：玄璃",
          "contentHash": "sha256:4c94051033957b25180b19fe06cbda8320cdf0f24388d50d2a7f4e048eba5aa5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_阳宇",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 254,
          "sourceName": "人物详情：阳宇",
          "contentHash": "sha256:742ce6f66643c79a1026639ec5a359b9abfe4870a5ef9c417efc255718bb7dd9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林寒绾",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 255,
          "sourceName": "人物详情：林寒绾",
          "contentHash": "sha256:c479b85ebc418f33111be44f2ecf24a0af4ecea3ff78031271ba6990cd99fec6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_朱离",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 256,
          "sourceName": "人物详情：朱离",
          "contentHash": "sha256:8b3c49171cf24865adf6745ea71a363261bb521e1cc20002f49417d4acc154fe"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_侯景",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 257,
          "sourceName": "人物详情：侯景",
          "contentHash": "sha256:5aa39bef74ffe935b0f51d503d421bb9f3717b09e366c9ada1d4ec9aa0816d8e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.长孙镜华",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 258,
          "sourceName": "长孙镜华",
          "contentHash": "sha256:40982f8cf6c84d96183a2cde916e1394a3195dbc1245f63c62a250b1a6e2ac46"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_柳青螭",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 259,
          "sourceName": "人物详情：柳青螭",
          "contentHash": "sha256:bb39fc1d8be3a623f522430885994512dc3d15d23d74ffa09433d3caffdd1c01"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_希夷",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 260,
          "sourceName": "人物详情：希夷",
          "contentHash": "sha256:b94581e90e2b721eda7e63c074be2891ba9c4ea1ee5c4a71aff6edfbff1caace"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_辟易川",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 261,
          "sourceName": "人物详情：辟易川",
          "contentHash": "sha256:859aa0dd67aefec00bda2b62a60408dc9fe75679b0fcc1f772d4ee34055edc8a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_欧阳灵",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 262,
          "sourceName": "人物详情：欧阳灵",
          "contentHash": "sha256:879d6d38a3a805331625ac86d3943d4ef90921902a0be9bc6503acb9f4a2efcb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_黑姬结灯",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 263,
          "sourceName": "人物详情：黑姬结灯",
          "contentHash": "sha256:23606674f63ad42a9f26008654e4e114e5a66b5e47b5d30180faa910390461ca"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_李未晞",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 264,
          "sourceName": "人物详情：李未晞",
          "contentHash": "sha256:68c9971a915304dac03be590eb1329902346df23c4253396c88ac63c9b626cee"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_阴丽华",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 265,
          "sourceName": "人物详情：阴丽华",
          "contentHash": "sha256:5b0a4e16590252cccf2c7f8c0957dd4b8757b0b486420dec6d4ca8799be205eb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_九歌",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 266,
          "sourceName": "人物详情：九歌",
          "contentHash": "sha256:160c70a640b456dfa4fdeaa5a24b21ac74a9065ed7deac064e660e2810ae9f43"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_晏青",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 267,
          "sourceName": "人物详情：晏青",
          "contentHash": "sha256:518affcc15145e1a1a0bf65bb3d68c00836484e0646d961477d49b7d5dde5748"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_小d",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 268,
          "sourceName": "人物详情：小D",
          "contentHash": "sha256:a66c5ccf4de7b8d71d701433f340194760a54bfe0f1d12374ea0551f09ca2914"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白祈昼",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 269,
          "sourceName": "人物详情：白祈昼",
          "contentHash": "sha256:9124cfd2dcc6518f34a29dd85937db391cb208d5dfae1165e504bb6628229f3d"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界宗门体系",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 270,
          "sourceName": "玄天界宗门体系",
          "contentHash": "sha256:8e8ae3e396f675916c31fb1fc50882fcb5afe1d5f354ddafe76265c7302f6588"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_璃宫花火",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 271,
          "sourceName": "人物详情：璃宫花火",
          "contentHash": "sha256:37a3c7daafc7913c731280729eaf5a461b844f75c6ef0357a757bc5f981c3128"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_紫澪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 272,
          "sourceName": "人物详情：紫澪",
          "contentHash": "sha256:797c142ed2f08c0753c5999addaa670c7c1e96041af4d5a7e43f7e0683ec35c1"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_万宝楼",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 273,
          "sourceName": "势力详情:万宝楼",
          "contentHash": "sha256:33a47eb7c5ad231a179a9d4f2df0533f041086dcf9f659b888fb2fb34079cf0a"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_黑金阁",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 274,
          "sourceName": "势力详情:黑金阁",
          "contentHash": "sha256:de182fd8effc09875595985916473613d4b0d2c4015571d7e838b897eab41416"
        }
      },
      {
        "entryId": "daoyuan.worldbook.npc人物修行",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 275,
          "sourceName": "NPC人物修行",
          "contentHash": "sha256:ea93bd336b83cfeea044e489f5c08764e3f1071cf248eac1760d3b1cd2e59671"
        }
      },
      {
        "entryId": "daoyuan.character.金玉满",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 276,
          "sourceName": "人物详情:金玉满",
          "contentHash": "sha256:5ea34d12e40a1b5f34a3d2fb228eb901b47572f805746f9e3f9c4838fb77c3cc"
        }
      },
      {
        "entryId": "daoyuan.character.小翠",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 277,
          "sourceName": "人物详情:小翠",
          "contentHash": "sha256:412c4c25435f103253920d2d46169cda4fc0c134ec8ecc3f5bb8d1d456ef9ab4"
        }
      },
      {
        "entryId": "daoyuan.character.万金柝",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 278,
          "sourceName": "人物详情:万金柝",
          "contentHash": "sha256:37d2e7912d83cd3c8e43abab79530f7d0947a9bf3d27289960c7daeb81b6420e"
        }
      },
      {
        "entryId": "daoyuan.character.万璇玑",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 279,
          "sourceName": "人物详情:万璇玑",
          "contentHash": "sha256:a6d1b4887ff12433c69f04e68e0a7e03e66348606d56960f2aedeb3ff5d61134"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_叶焚渊",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 280,
          "sourceName": "人物详情:叶焚渊",
          "contentHash": "sha256:6b8168d0e7284b10d4cedbc319d64c0f5f3c177432052ece015b7de94189fd86"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_显宝",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 281,
          "sourceName": "人物详情:显宝",
          "contentHash": "sha256:1b91bf3d50d454c9ec73f547137641febc6e11049cd2094e44800ab03bcc481c"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_海伊",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 282,
          "sourceName": "人物详情:海伊",
          "contentHash": "sha256:07635243cc6656824d6510ebaf00b9d8d17e66eab83dad2af53df10a6decfafe"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_柳舞蝶",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 283,
          "sourceName": "人物详情:柳舞蝶",
          "contentHash": "sha256:c7960ad67badbb2dacd90fcdeed716a7f810c0058459eb8e35089ea84b484e3e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白疏影",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 284,
          "sourceName": "人物详情：白疏影",
          "contentHash": "sha256:d9b16c31924d7bb78219232a3124786c27835160344675b7c22d2a1d995c9c86"
        }
      },
      {
        "entryId": "daoyuan.worldbook.玄天界动态人物相遇",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 285,
          "sourceName": "玄天界动态人物相遇",
          "contentHash": "sha256:1da2a701cc2570402558931278f6957ff1710233539e2182ae2dfe1237afe0bb"
        }
      },
      {
        "entryId": "daoyuan.worldbook.仙界动态人物相遇",
        "kind": "worldbook",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 286,
          "sourceName": "仙界动态人物相遇",
          "contentHash": "sha256:75303eba9de5598cc7a8548d5329b7b43f70dae1afb0a0b967c65c30891ae100"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_李溯",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 287,
          "sourceName": "人物详情：李溯",
          "contentHash": "sha256:7a89efed78f3b282c10f5bf27606a3ea91f216b64c7bba22f190dd46f6fd5ecd"
        }
      },
      {
        "entryId": "daoyuan.character.百铃",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 288,
          "sourceName": "人物详情：百铃",
          "contentHash": "sha256:f86240e39e7dca3db1e8f5c4e38220668bac1bb25ea7d12e02c6e46db81944a6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_樊月汐",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 289,
          "sourceName": "人物详情：樊月汐",
          "contentHash": "sha256:f55c24ccd264f4e14cd87d7a8d7d6e52742139b0e822cbbfbbe13df941ac0c5e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_卡斯蒂利亚_哈布斯堡",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 290,
          "sourceName": "人物详情：卡斯蒂利亚_哈布斯堡",
          "contentHash": "sha256:cb48657bfab08a74382c2b7105e6259c624ed089aeb37c647da787220f66da35"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_君姝",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 291,
          "sourceName": "人物详情：君姝",
          "contentHash": "sha256:9786674200488aa164b9a072815ef0fbb932b673c5926038ce24d740cf2f0eec"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_代安池",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 292,
          "sourceName": "人物详情：代安池",
          "contentHash": "sha256:421a444550d62b8aa406df21e9d805aab532702e53f15c0e8e807ae0ceb98ad1"
        }
      },
      {
        "entryId": "daoyuan.character.桃幽",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 293,
          "sourceName": "人物详情：桃幽",
          "contentHash": "sha256:8d590313e5690b3e427fbf41787d0ff6caa9c1348b6a491919429c2a099c2c21"
        }
      },
      {
        "entryId": "daoyuan.character.颜小落",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 294,
          "sourceName": "人物详情：颜小落",
          "contentHash": "sha256:827ce2a7368c1b3d616fecaca92d9910e07bc1a50f8ecb03c61af203b5897ac0"
        }
      },
      {
        "entryId": "daoyuan.character.桃夭诺",
        "kind": "character",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 295,
          "sourceName": "人物详情：桃夭诺",
          "contentHash": "sha256:35546f605a5cbd9928a3a6d221989e88163a5a6c044b74f1abdd491d883e5c57"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏慕渊",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 296,
          "sourceName": "人物详情：苏慕渊",
          "contentHash": "sha256:046cd9962ac6d4ed075d8e60ed7abbd072e1a3f1692f89e9746fd3a897628e8e"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_姬觅弥",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 297,
          "sourceName": "人物详情：姬觅弥",
          "contentHash": "sha256:e1c01ca7c288e369315d60172b9476a53c854d229a1da84d587edc9bafdec7d5"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_燕重微",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 298,
          "sourceName": "人物详情：燕重微",
          "contentHash": "sha256:5f42056493b6972452b2eddeb8a25ce1f5e03690ecf6ad4782e4aaf79f1d9efe"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_林素铃",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 299,
          "sourceName": "人物详情：林素铃",
          "contentHash": "sha256:80b1a6b56c81d903804947bab9a607b4ccdfb344cf6b805122e2edd39fa41426"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_李铭",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 300,
          "sourceName": "人物详情：李铭",
          "contentHash": "sha256:45ceb4c0208050481fd0b0ebe4617266dd783209fac22b1ebe19a6b4ebc064a0"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_苏清漪",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 301,
          "sourceName": "人物详情：苏清漪",
          "contentHash": "sha256:990c40b7d7537e866dd2e9bd6665d327f90e20fc77deb49326c65d2759f26228"
        }
      },
      {
        "entryId": "daoyuan.worldbook.势力详情_桃花宗",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 302,
          "sourceName": "势力详情：桃花宗",
          "contentHash": "sha256:1adea26ff33e7628dcc7182501c6bd2018a9e4a88c8d5843fba162057acd5f47"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_姜梦",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 303,
          "sourceName": "人物详情：姜梦",
          "contentHash": "sha256:4e2c8575c9e14376ff7cab0dcc0dcfb498a578141799d0abc8a43e6f03366c68"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_云初未来",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 304,
          "sourceName": "人物详情：云初未来",
          "contentHash": "sha256:78e30cc52f325e4a0b613c1870cde65ecd60213f3097508b1d7b33b25d481fe6"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_白倾颜",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 305,
          "sourceName": "人物详情：白倾颜",
          "contentHash": "sha256:6ff4dbd8dce138f4a522fff8e208f19817fa03928afe4c83084d0b41499dd5d7"
        }
      },
      {
        "entryId": "daoyuan.worldbook.人物详情_顾清清",
        "kind": "worldbook",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 306,
          "sourceName": "人物详情：顾清清",
          "contentHash": "sha256:22e99baad4d5e992352de6ed1288f24ee2d87ba2629bc56c7c9bdeb85f3fbdec"
        }
      },
      {
        "entryId": "daoyuan.regex.美化_变量更新中",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "ca6fe732-68f5-4a66-a729-27b15a38f29c",
          "sourceName": "[美化]变量更新中",
          "contentHash": "sha256:30944964aae7d654c81c6b89a24ea02e626f6eda4793ccb0908727a1cb6ef8fc"
        }
      },
      {
        "entryId": "daoyuan.regex.不发送_去除变量更新",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "74ec406d-c738-4c87-a3c2-1bb4c2e81d29",
          "sourceName": "[不发送]去除变量更新",
          "contentHash": "sha256:57dc5df887a5cd0e22d53b002e93915a2e2e9b6bda2f21feb8bd9cc1a0b1d44a"
        }
      },
      {
        "entryId": "daoyuan.regex.美化_完整变量更新",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "3079bdfe-d2c2-45a8-a9a8-4c55945548db",
          "sourceName": "[美化]完整变量更新",
          "contentHash": "sha256:e6617112807c80a00758a0f38e359970233277b42f065b9f9e7190678ca0328e"
        }
      },
      {
        "entryId": "daoyuan.regex.不输出思考",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "dc051ce0-419e-4a05-a39a-7a47855720b8",
          "sourceName": "不输出思考",
          "contentHash": "sha256:4d7aea8169e339d124fb1e4df5659a215a49bc94141dc41fd8cd1065bec94abf"
        }
      },
      {
        "entryId": "daoyuan.regex.仅输出最后三条状态栏",
        "kind": "regex",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "f00f48c2-26aa-4064-88ba-f39926743c6f",
          "sourceName": "仅输出最后三条状态栏",
          "contentHash": "sha256:835d014c4d547de256f8faf86dd54f495c75a0f57346b4c57ada65c0144b22ad"
        }
      },
      {
        "entryId": "daoyuan.regex.xml状态栏",
        "kind": "regex",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "9abdff6f-f537-467f-9df3-74fd64881057",
          "sourceName": "XML状态栏",
          "contentHash": "sha256:3a5d617114a114dd06b54ff56031d74f229aa114df180d0d12705adbc316a7a2"
        }
      },
      {
        "entryId": "daoyuan.regex.mvu_statusbar",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "42f2dc7e-7433-420e-a2c1-b66c4de0f3bb",
          "sourceName": "MVU状态栏",
          "contentHash": "sha256:513152a92ed218861741906bf331cf405a371eeb014940f9bf691fc2b24dfc37"
        }
      },
      {
        "entryId": "daoyuan.regex.开局创造人物2",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "525b64bd-cb0c-4bc4-886d-fdd8d0a1c428",
          "sourceName": "开局创造人物2",
          "contentHash": "sha256:2a86efb2a17448f80c31e829677e3f41f966c9a5d3a20000a0745a560e4a418c"
        }
      },
      {
        "entryId": "daoyuan.regex.开局创造角色",
        "kind": "regex",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "03b7c8f9-80e2-4b35-acc3-55cbde64ca5b",
          "sourceName": "开局创造角色",
          "contentHash": "sha256:9a6be1349039226f4c8eecd4093a0a4c8ccff42cb8092ed939109669bb5d1b26"
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界低阶随机npc注入",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "50421786-fbde-475d-aa43-6ed546d1bbbc",
          "sourceName": "玄天界低阶随机NPC注入",
          "contentHash": "sha256:d0f3b594b8f8474b1b9fd6ffd82124092c9d7c3a565a2d3f6636182502d4b1bc"
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界高阶随机npc注入",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "8de4aaf2-cd8f-4f19-81ad-d793f1a4d1b1",
          "sourceName": "玄天界高阶随机NPC注入",
          "contentHash": "sha256:2f730f6de3bd71699e0ed363877a5c96fb6606f3c2fd890dd7d76eb871ac813f"
        }
      },
      {
        "entryId": "daoyuan.regex.仙界低阶随机npc注入",
        "kind": "regex",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "8e7cc4c4-4c14-45ad-bfef-bc47ef61dc98",
          "sourceName": "仙界低阶随机NPC注入",
          "contentHash": "sha256:276b834407b5a07b98b03eec14e1badf77c32f0a578b835d5c1560c922976958"
        }
      },
      {
        "entryId": "daoyuan.regex.仙界高阶随机npc注入",
        "kind": "regex",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "011a1e59-caf6-4edd-83c1-ca651f2789da",
          "sourceName": "仙界高阶随机NPC注入",
          "contentHash": "sha256:a8838b6d49a86d2040aab55f16a9ee3f4415af035e85108b5fd5adcd147051a7"
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界绝色榜人物注入1",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "b451ab2e-dc68-4f61-a4ea-6ffac2fac39b",
          "sourceName": "玄天界绝色榜人物注入1",
          "contentHash": "sha256:f882a29fb561aaad864b403b109cad157ec95f90f883c108c74590439365278d"
        }
      },
      {
        "entryId": "daoyuan.regex.玄天界绝色榜人物注入2",
        "kind": "regex",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "02a5a645-a664-4107-9cfb-2b5bad52dab9",
          "sourceName": "玄天界绝色榜人物注入2",
          "contentHash": "sha256:b132d0ab17f281c2dff5ba72f10a77a20b8d0044fd01444a4c04382e236ff1b1"
        }
      },
      {
        "entryId": "daoyuan.regex.仙界绝色榜人物注入1",
        "kind": "regex",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "adacad05-93c7-4cfa-b54e-33d384825a54",
          "sourceName": "仙界绝色榜人物注入1",
          "contentHash": "sha256:2f8d0eb5537504b26aff5abba748e107e84e276e1ad1a468f7db4d159e4f3d39"
        }
      },
      {
        "entryId": "daoyuan.regex.仙界绝色榜人物注入2",
        "kind": "regex",
        "defaultEnabled": false,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "c4a0fb64-9a1d-414e-b856-d8e09cae7385",
          "sourceName": "仙界绝色榜人物注入2",
          "contentHash": "sha256:42b48ebabdeaed316695fab361e804ddfb68d7138ce019ebb2721aa88966f453"
        }
      }
    ]
  }
};

export default manifest;

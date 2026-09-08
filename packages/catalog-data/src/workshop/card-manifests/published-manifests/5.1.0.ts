/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the catalog-data CardManifest generator; do not edit this projection. */
const manifest: unknown = {
  "schemaVersion": 1,
  "data": {
    "coreVersion": "5.1.0",
    "source": {
      "catalogVersion": "v51",
      "formalName": "《道渊》v5.1",
      "aliases": [],
      "contentHash": "sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065"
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
          "daoyuan.worldbook.详细人物_星宿",
          "daoyuan.worldbook.详细人物_红莲",
          "daoyuan.worldbook.半步超脱",
          "daoyuan.worldbook.详细人物_南可熙",
          "daoyuan.worldbook.详细人物_凤灵儿",
          "daoyuan.worldbook.详细人物_公孙清",
          "daoyuan.worldbook.势力详细_星道宗",
          "daoyuan.worldbook.炼丹体系",
          "daoyuan.worldbook.势力详细_大雷音寺",
          "daoyuan.worldbook.炼器体系",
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
          "daoyuan.worldbook.人物详情_白疏影"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.worldbook.core.mvu",
        "displayName": "MVU 数据协议",
        "description": "MVU 变量、初始化与更新协议 Worldbook 与 Regex 条目。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.mvu_update",
          "daoyuan.worldbook.变量列表",
          "daoyuan.worldbook.mvu_update_变量输出格式",
          "daoyuan.worldbook.mvu_update_变量输出格式强调",
          "daoyuan.worldbook.initvar_初始",
          "daoyuan.regex.美化_变量更新中",
          "daoyuan.regex.不发送_去除变量更新",
          "daoyuan.regex.美化_完整变量更新"
        ],
        "dependencies": {
          "daoyuan.core": ">=4.9.0 <6.0.0"
        },
        "conflicts": {}
      },
      {
        "id": "daoyuan.logic_review",
        "displayName": "逻辑审查",
        "description": "约束回复合理性并隐藏内部思考内容。",
        "required": false,
        "memberEntryIds": [
          "daoyuan.worldbook.合理性审查",
          "daoyuan.regex.不输出思考"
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
          "daoyuan.character.万璇玑"
        ],
        "dependencies": {
          "daoyuan.core": ">=5.0.0 <6.0.0"
        },
        "conflicts": {}
      }
    ],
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
          "contentHash": "sha256:5302f72653ead2a2fd2528f7aa4c1fc73aa19cf3e0425ef77987029a0e2e9783",
          "tavernObservableHash": "sha256:52a12ad56883e7cc8eec86afeab413823857cbf10122178849e8fd2cca912f26"
        }
      },
      {
        "entryId": "daoyuan.worldbook.秘境_遗迹生成",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 1,
          "sourceName": "秘境/遗迹生成",
          "contentHash": "sha256:885de0a102d492d5f06ed3ccc1f27ed43e79acb03325d58d85877bc4e33aeadd",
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
          "contentHash": "sha256:a4f5d37b3e5896d02fd42a586815c230024f6a67bb16cd7a4dc6ae33ee4271fb",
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
          "contentHash": "sha256:40c1b3b0add5ea40f9db9c9e30c867ad231ef82deba1c01020135af5decb6707",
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
          "contentHash": "sha256:13567b4a0d1511875f798f00d7668a5afae4589400b9fc793e225ebe43baedea",
          "tavernObservableHash": "sha256:718486365fcd58ec1764c4026bd9b64d4f7e58d6a2d1fdf4c49def78f7af5c40"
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
          "contentHash": "sha256:78643d89d12c6842599e028b3184fa486abdf074ab68279029c0bb22405f5ac3",
          "tavernObservableHash": "sha256:9a8d2c6fd9fde3a05ff79d5f9cbc946ba57c96285e7b9cd9d253a3b0f26136ce"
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
          "contentHash": "sha256:4a689f02d40efdf34cf9ff84152f946409058a51edebfe9ac1906223466dd492",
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
          "contentHash": "sha256:627f178624d870c20e534b14874889844803d293959a138473b4ae101f2ebded",
          "tavernObservableHash": "sha256:0bd30f27e61afcc63f6f19d7b4bb55f32fddbb72742e569c0e6538711d606cd3"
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
          "contentHash": "sha256:5f8d1eeca7ac3360ae45e98e31dd9163a5ad69e55e1c4b192a3e32039dee358b",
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
          "contentHash": "sha256:7b7640133ed7127fdd45a93f437f080bc90e56a92fe552a84a9639abdc535490",
          "tavernObservableHash": "sha256:87d8b48c5f8ead81eefdb532621f7019e57195ec16ff318b2ecfe41bdebe6250"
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
          "contentHash": "sha256:4324db13b3e7daf3fc49038b1d3197c44e7988aa93ff359675e81d30aaf80134",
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
          "contentHash": "sha256:72900bbcd7f2dc0aad123e035f52f4068932d9407b6b7b04f1683ac6afc65094",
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
          "contentHash": "sha256:03cbc11528319eb6c4f41034c21e3c5c37e43b0121eb38f0e6fb87ab4ca6220f",
          "tavernObservableHash": "sha256:1ecc0b95a73eac75600aa92de914b7a2e1540c52aa6102989125e9efe9f7c3b2"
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
          "contentHash": "sha256:91bef7ea9501ff1d05c927409e38e391fb4bc43789cfca4b814b17d9eb9aaf0a",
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
          "contentHash": "sha256:2a5d39fb4907939abef5d7dfd68be05a7ea83f7cde9a34826e0a16003bc775bf",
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
          "contentHash": "sha256:54f59f5933f1b30da610a2d95dba38877cf435cf27896d86b9549dffde1b73d2",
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
          "contentHash": "sha256:46f945fc15ceeafb336235bff6a0ff886ccf787cd0be9df0fa48df67493f1d81",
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
          "contentHash": "sha256:916d46dee6632337655a784bcc02e3e18810d05c07504ab613994b332f88fca7",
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
          "contentHash": "sha256:c48cef50c8f67e83b49b69dd56d0efa78d8ab710866ccbfb2c3a5fd993537503",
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
          "contentHash": "sha256:a6ce08cdcd822085ee9c64adce7b6b85c499d5a3cc4ae290ed59392e6875e317",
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
          "contentHash": "sha256:7c0938d21e18c0802c957be3b6be5f32c499b736e3be06d63b59be9038b88c2f",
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
          "contentHash": "sha256:df2b679ca2262f9183668a3aa70f58b40793271c36c541075d0a0e68d7ff3fc0",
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
          "contentHash": "sha256:197733778107e319a34517f426285c639f3c2b24efeac5bacc48b0b3d9da63eb",
          "tavernObservableHash": "sha256:6faf0b41a83796939f2e8cf7ce32295b0b029a761e9ff2207053d476bfd823cb"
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
          "contentHash": "sha256:01543fe7abfd6c5e7f3aadfda236343dafb4dc6fe5f450a4eb358dfcb8385fed",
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
          "contentHash": "sha256:78dc21238f0bb7fbc1a368b340cf043de9179014dba7d24ff233433447e8ad1c",
          "tavernObservableHash": "sha256:29e1b28cd0ace06a990743370945adbcbb63cb1446d1eb611841ca8df0828610"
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
          "contentHash": "sha256:8626db159a051ec7636bbb30e59aaa30a200a3222794cb2362bba41127583251",
          "tavernObservableHash": "sha256:6fb252761ee487f79ef153e479acce174aea93b3523f37d39a6de6852780cd39"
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
          "contentHash": "sha256:f5514c03fe9235efc8cbda9fb4ad6a822b1bbf925067b7e7498e2f81156ffa19",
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
          "contentHash": "sha256:d5f57584a71ac0dfc619af5c785c2ee4394f37ebbe0c55269aff2a338e85456e",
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
          "contentHash": "sha256:a2eabd3e0acdf0a129eebda1b9f6687e1ef86ca295a610e4b9b5ced36cb377dd",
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
          "contentHash": "sha256:338da27946f35813ad63369b80db0178b059f6977350c14987d98e2e7f279e87",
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
          "contentHash": "sha256:3b06e017fea9681231fa37ec60839eb42d9db1a8cc2ea0fc9c55f86b6f7d5208",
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
          "contentHash": "sha256:55464fa62bec9d4cbe0f86e6ea1bf3edc064cd37d88a68c942de63a5430b9fe0",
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
          "contentHash": "sha256:f72707c3bbbf742be61aedcc93fc4b6d6cf6b31e1381b014c5249d50bc30c28e",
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
          "contentHash": "sha256:d283bba2af3ef9e885ff1907fe11183041191c55613c8150f4e06be231d93408",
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
          "contentHash": "sha256:e4ea6a35e9402f58baeb123e3fd995a0a47c9a8719c3960eab74a7deb8161eb7",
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
          "contentHash": "sha256:95fb9f472b324c5d56eefd4940d1a7686838cd7b6015a4c45de274ded06c413c",
          "tavernObservableHash": "sha256:82e8419d510b6ba2fa3dbceb6a76534f8565d5ee0c8eeb1d08eed84b966a5f05"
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
          "contentHash": "sha256:03a8370c87972005d6400051fd79825c6bd2119c61d3537cf738a9c0839a4eb3",
          "tavernObservableHash": "sha256:3a5548a5f9c43827107da805f7d3a5ac3b7210a5d168c3bb659bcf544b5a0579"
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
          "contentHash": "sha256:4c6b283ec2d0f422513efd75c0446fcaf60213f900045c1679e361238ba3f75c",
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
          "contentHash": "sha256:4ddf028ebdaf6ec286319003c4b4c0525d0bc1325253a0971dd322dca1e11603",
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
          "contentHash": "sha256:26f792d351188b0a9c53b0e4f9db57b89532a4f1faca9ebc2e17fa1f32cfdc1d",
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
          "contentHash": "sha256:7cf865f5e317e4506af0e002efa2667da8fa69494d025bf6792ddc8a06c98897",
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
          "contentHash": "sha256:feac3f87f7b8dd78e842f19b4c7c0f19a9b934ca10ce58c8cb40b7e1842fb29f",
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
          "contentHash": "sha256:155f70fb2c0104ebcbb92e1b3f49e90096794296b47a751fbb5a002b43f4576a",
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
          "contentHash": "sha256:1bcee111fdcd25636192f9ff3dc62ab3bd5a5e40dd09bf7017ddd7390671df57",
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
          "contentHash": "sha256:5c712714ef65d0bd67c68be351b569878d75412b26d9aaa56db1daba7727fc94",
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
          "contentHash": "sha256:3139fc777594cfd4d342cdbe8b1969372a45717da59d260b4510cf4cb788f648",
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
          "contentHash": "sha256:f540f777b8d7670f9abf2ea47106ed44fd48bc679e0c0904a9a5b2a347fb17d4",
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
          "contentHash": "sha256:986c63fd4baae1474f31b5651b32090b51960f0e90a8a032bcb0978f804710aa",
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
          "contentHash": "sha256:0c0f50913f998f9612e79c94037b8b7911625688250ec09b99061775fac2f66a",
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
          "contentHash": "sha256:0b101032f401e4b12478b68d7a014562cba355b4c2633bfbc2473c0b18aa092c",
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
          "contentHash": "sha256:6f1bc43774d60ffc6cc85028b62ed490211ad1666f228dab512719371d2664e8",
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
          "contentHash": "sha256:5467d033392850cd3ba3cba817ff93417e97fb8f5f5f504dfa8133d8c8e6d981",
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
          "contentHash": "sha256:79e160142658d0b5fce762e762b28792810214ba29657add670bbb34aaacb837",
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
          "contentHash": "sha256:2df95a567b6ed11dfe00cc4565c206838cb5add81fb6ccbd73ba32c9d6cfdcbf",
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
          "contentHash": "sha256:2083d5773a46d3d19481404598a3b6cd2351dd0eb2e77a225207b2f1b7d7e91e",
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
          "contentHash": "sha256:3e00ed7e0ee583c4ed79b098d83b1965cf6959a68447eb670a4cfe338e9271dc",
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
          "contentHash": "sha256:12123836c5d3c388558d03aae8ad7e716c3c3bb1ec83e7be31ee4fad9ab6ece4",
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
          "contentHash": "sha256:a5106baf637e34f241d727e89e8d04f94bbc53fcf2cfaab16c199499a746730f",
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
          "contentHash": "sha256:3c44894011e2bf3dcced908c09baf7857d7388061beffcd6719a207b82f02497",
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
          "contentHash": "sha256:b66474c08eefa0f7e3ec4e57f0ca0465f8c9c29bf9b58840c8e0f9bd1cdbc942",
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
          "contentHash": "sha256:3b4d1d93b62f5cad82aaf81175b74d9698fc6aed1395554901b23d217aa2c6af",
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
          "contentHash": "sha256:198e4b36c1c685e4c6ef05bc7f042d41f17931574136d7376c9700729f13b505",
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
          "contentHash": "sha256:7409cd88154365d91c975ce66409cc4cfa0ab2070aef78caf488c2eaf60b1139",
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
          "contentHash": "sha256:5ef19492c0e748cb4bb7275e9c2c323501f052055e46d1a8e15e638d4d5ed6b9",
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
          "contentHash": "sha256:cb2a0b97bbed9ec240b60459208d97d9b0b9d25926128ba67a68e6efcf0d29b7",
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
          "contentHash": "sha256:e74d714ec37092a5ac095050c1ee5fe0a76a93911f29b0154cbedbb8876d21d9",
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
          "contentHash": "sha256:41bbc317058c80eb42a43f9dc19b54a990e0fbe619baa48b10a04a6299662dae",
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
          "contentHash": "sha256:9865fb3dd2e9cda7b9911caacb6590d22924ebbb25d8db20e36f8b068e487c12",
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
          "contentHash": "sha256:d954b71f0a386af1df47c62f5f1221af78e85118887ad6d5555dda7ef019fabb",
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
          "contentHash": "sha256:829e5d60a277a9823c966c2225e67307e42674647fad1528be3353f95055c0b9",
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
          "contentHash": "sha256:556fe638272b6901a06195506e87ddf7b4c24836d72d0f7043dde24d86320321",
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
          "contentHash": "sha256:4823c600ccf9d07db4a8297b6b31136fd4609af4e6173043fefc8073598f3c8e",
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
          "contentHash": "sha256:f4c1d6c82cc84a7f4cff51b01213230e0bdccbc7368fb59ad0fe8481a50a806a",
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
          "contentHash": "sha256:15809dae22213213b25f7adc5574335bccfc0ad6a680982050bb8b0533be2640",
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
          "contentHash": "sha256:848b5da481b39af55d675761a6f0ddbfe65efb3213fb2931bd9cbd69f110bb7f",
          "tavernObservableHash": "sha256:fde5ba292835ccd087e7cdb20bdfde76180a1163ab179ffeeb2812811d64a1c1"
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
          "contentHash": "sha256:c16e59b72a4384be9a5c2002c9e0275a297555a18504b0db89e639677cee2289",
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
          "contentHash": "sha256:998d6eda6ab306137d71923f7dbe5eb96be45a2e030f495e558df0f46fb9afa0",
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
          "contentHash": "sha256:e150b13d8cd6fda5f02f62a9af6056a67a34ebad5b66a183165638a3456d7092",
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
          "contentHash": "sha256:4b931b6e3c511ef959da9b4493ae2784c95a436690ece4fbd0a268014fa2d933",
          "tavernObservableHash": "sha256:07f74ea62933e41308175672bbad24ae32d88a931b688473219571aa73baf901"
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
          "contentHash": "sha256:a52cf387bd953a4b344133cd5fdd75300e432343d7d7d8722c3b1f7809bffbc5",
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
          "contentHash": "sha256:92df864f61527430c94ca3e73040e36285d9c878a789a7bed381ed1929a772eb",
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
          "contentHash": "sha256:d201190a25f5557f51d6606db6c357476f9c9e60f0df98b33afad606172a3ba7",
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
          "contentHash": "sha256:ef536767f8900a8fec387c95d56ca1e840298924266a13d5bca898ad1d6f3e8b",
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
          "contentHash": "sha256:e1c082a9e2cf2720279cb16405aa46ab3d3131498fe732331431ed3005d051a9",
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
          "contentHash": "sha256:e88e9083f46920274d5cdd84b5a8e06632730233ba92cf1e3f4864a1b392d928",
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
          "contentHash": "sha256:41f7ab57df42f9748f93cf9af85c4b6f805c66691ca0a2a7f4d87cd30f5c523b",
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
          "contentHash": "sha256:cece2a34a31e1320d7ae433230c4b6822b07f1aa75372ee962f897bddaf23a7c",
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
          "contentHash": "sha256:60518e4cb45d9527494ae7a580bc9732e57398663b9962c97d8f02e1516a6ec2",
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
          "contentHash": "sha256:1b0160a3e975d2059a9da58eaa8bbec30236fa7d4e74b659f7fc306033de84bf",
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
          "contentHash": "sha256:495c6cfb802463e10effe249d62915cdf3fb569774460c5f317b216b7ca15782",
          "tavernObservableHash": "sha256:bfe5f44795658a1642af75974ab94c60730b0a2c1f2588cf71aa760e0ec5f0a1"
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
          "contentHash": "sha256:871b41028ff07311c8525888523dc89f2f8f5dd26666c6d90370b9e0f07a01f5",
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
          "contentHash": "sha256:54d76198bb9f595a261350bb1404d490ed5149c4efb92bb74284c020959a01bb",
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
          "contentHash": "sha256:fbf34b19875681c693626e7881e36f77fe76a2db83f99f9d44ac981c2cba85d0",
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
          "contentHash": "sha256:df8e4e78de2b9fde2e9cba562bf4c6cda428f72ef53dc5cf255d6c9967cd5e0d",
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
          "contentHash": "sha256:abbb537628f9932f0fca747adf83de20742f8480db39bc4d4758ce48631ab412",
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
          "contentHash": "sha256:8503c9d27e0d01fa8937156b13aec65f2a9034b432d837583123758081979315",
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
          "contentHash": "sha256:01f8269d620f18f91845c635401a3f204a4373df8c83bf1e0514059e5a29f306",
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
          "contentHash": "sha256:7119778dd366637077d04550164920c67124e2fbb0608148765699f90825e489",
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
          "contentHash": "sha256:03d02aed2e87a2b3e6a8920f8ea7eea92492546e240c4bae885f5de4130271c8",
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
          "contentHash": "sha256:aece4197dc76c40f039702062f8e8a491c992cb6cdefbdd2b63b2dca98c4dbd9",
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
          "contentHash": "sha256:86b9b59026c46e640e9f28639bc0f1e3b6d85951d87ec8b790068992145934ea",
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
          "contentHash": "sha256:6854158b43a3b3b9e6d094fffd22e069e2529b104b2565558ebfedb09dce4fe9",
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
          "contentHash": "sha256:33dd9addbe4f56ba07fdf4d1b2304da479a8fa5045f7e9ada274075afd1263be",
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
          "contentHash": "sha256:81bb555b52c13378cc25ae2f2c6c5a6843661d5f52285193f10aeefdc2ad55f5",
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
          "contentHash": "sha256:8b21f1521c305bcbdf051171fa1d13338c437a15275d3821bd5fec9449f5dbd8",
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
          "contentHash": "sha256:bc8a34e79c60247d995b677654e60eca5ed4d6561ae95b9ca2a8e02b173d7bff",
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
          "contentHash": "sha256:f8ffce4ff2993f4041bbe693414f847f68ba6d6c5a19997f7604ecd7304b59dd",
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
          "contentHash": "sha256:0e41b2db06d21b6b4918c9d5605acbc1ac36678f0740616ecf323dff54835690",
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
          "contentHash": "sha256:fd3fe892a2d928b8627e8cac444e15d748b37ad9f592736c0c89448a14aef739",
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
          "contentHash": "sha256:2108e6a583ce063e13db81b249c85556f664b3056f98f37a4c01403898f8294d",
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
          "contentHash": "sha256:63cf6adc3214c7bb320805a05f1aed7f0c0812da0837647b9724d8cb809cd2e0",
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
          "contentHash": "sha256:b1dbacc9b3a737ff092777428f047546fbd48fca5a8afc2c4655e8aae30dfc5d",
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
          "contentHash": "sha256:ff30944a06fe4e8202a5f3f0d937d21e2139ce5cc6505e42762eaa534b54203f",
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
          "contentHash": "sha256:27c9b2d14f2e09f2f991c5e419229bee68f31034118d869c92aa7569f15c205e",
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
          "contentHash": "sha256:c36bba561c828f9a3df234da9d653dc3b75e07550cc92f67a3dbc664f76538f0",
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
          "contentHash": "sha256:dfa8a82b46b1210a7de94e7d4b9c9f35d68fa7d712573840a7efd1631a573dcc",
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
          "contentHash": "sha256:478f02ea31f5da093e55ea31b37596fd664112e504d8cec4180d1ae81abf6e23",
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
          "contentHash": "sha256:618f6b92b357482d41dab76681cf255a1ba4616f48aeaeda6fae7a00e24b7795",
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
          "contentHash": "sha256:36ab115969b076b6b2c3f761dd79deb89b2a227bc5c0abf65167960c9f5f4a50",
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
          "contentHash": "sha256:8a7639128f97f37d0a85868e10fbeaaa6c3c4c8f53f1dde4ae6b3b26f073a2a2",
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
          "contentHash": "sha256:f6cf951d6ea0ee6df602f1ae84abefbfea1fc8003e9ba5b5474a26697a64d064",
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
          "contentHash": "sha256:e2edcfebfc95ac07d29060a82c892be2191aec4ed7de64994a8760699ca5573d",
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
          "contentHash": "sha256:a796bccef13a5a51aa3a8311afc84e62beabd54aa1c3d3b2253c7b21c41a9523",
          "tavernObservableHash": "sha256:96ec6efc8daee7cf0685d3f283348bc49ae286b5dbafaa6016b74cef165a6837"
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
          "contentHash": "sha256:d94c840caff5a8fb95085189f3a031fe6f28464b6e1ce94f0e345aaf0e9704d8",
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
          "contentHash": "sha256:f8a3b35e356e3d3f34aa7d307877d8eff2b1eedb6f8b52b3f2ac78bcfd118144",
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
          "contentHash": "sha256:bbd3bce6871fdd9543108d8142a9cb350c8ca158069245bddcf7fbae817afa28",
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
          "contentHash": "sha256:c51babc9c2d8d176ad03cef6c78032647dfa380ee2a3953ab98289db9233b3d7",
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
          "contentHash": "sha256:007d4493bec2553814d7e044b2dc8d8b2bce3d1943d27cff3e43a5cea052e9f1",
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
          "contentHash": "sha256:a84fb371a721df4f2cb463c41519e1f0bb5f9dbd7961d27aab323387195fd440",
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
          "contentHash": "sha256:a73a2bc73a393700e21e28ce91f867a4f811044b23ca7c5aaed04b394277074b",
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
          "contentHash": "sha256:39070d3371db1a947ab9393392f5f6de7d7702040f6acc6c150a5343542350f2",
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
          "contentHash": "sha256:ef776e972a10af3b3719f2e0de9ef45f05fcf0ff3df26a9b03f447eab75144b1",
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
          "contentHash": "sha256:7fa69d3414a09d098fff100c4da39a6b1ee544d8be680d6f1c1e13e9a1d6577a",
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
          "contentHash": "sha256:cf3bc5bfecedabf7eb2e2db3e6a2d6e59f91b1f2477b09546ea06e26b61ee417",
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
          "contentHash": "sha256:2bdf487357727faf4561a48064aa0d4d3f39584df2c7185bcab23839479e25fa",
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
          "contentHash": "sha256:b03a85bdffa49760fbc919863bc8a6631988173b47e69077b294bb0c54421a37",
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
          "contentHash": "sha256:c6af8e0126bee2ffc6a79cb3e7f99ded3cd10b482be84369bfc134e3a431a1d0",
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
          "contentHash": "sha256:28fe3b5a52ab012749b63c4f0386bf06d2cbaf0c8217b00f5a8c319146ea77bc",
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
          "contentHash": "sha256:4c524750531ab972a9bb7e54f43ad0a04245975b261edc7f51abb1f45f9c182f",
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
          "contentHash": "sha256:8e38ef493ec97c2de033444e9098cc855fa63c4fc04d47ced521be2048811cdd",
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
          "contentHash": "sha256:ea6f72ef1f3079fa1fb87c6c06da15eb10acfb242d46bc1500a94855b072231f",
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
          "contentHash": "sha256:dd09afe84287a13ca58630e0bd45859bc3e29eb4ed36d4c99946a3280a472aa0",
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
          "contentHash": "sha256:fae2f56ff30576b6771dad50aa662dce9c8fda8e4ec1bf2c487e0809379853f1",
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
          "contentHash": "sha256:62e4c5e428b7fa5fc683aae47f1e2f5f9dede4e1899a064aa9c6edf3f9f61d90",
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
          "contentHash": "sha256:0f28837c92a6699131f6199391c702576744df4010cc1a4cfd0a4bd2ad8a3dd1",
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
          "contentHash": "sha256:35cc6e576f0120ff175ab14de1eb646346550342c7304862aac582a033670592",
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
          "contentHash": "sha256:729a4a0aff89b67ee4560b3d364a7feff5f9c55ec0fca035cd9146769fb4e3a8",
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
          "contentHash": "sha256:707dc25043513ba87762a01c4922eddcd48be5f39c50e50094d8ae24af496e37",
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
          "contentHash": "sha256:f28e4ab24b88b8c9288b6e68e1abf7b0f730f87e1539c8e3a1b4c5af352a223c",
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
          "contentHash": "sha256:5e8d1ccdd93c6df931614ebcc822daf0b554f6098321e676a8d8c8402bf03962",
          "tavernObservableHash": "sha256:c102929e03db2bd134820bbb043fa42bd7047b7dd02be795bc8da63634b2de56"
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
          "contentHash": "sha256:4eb2de05b214c7f2c705301aeefcfc70fb19dc950f4d4efdd08a6329ee5cf3bf",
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
          "contentHash": "sha256:ec7ed64edafee91d33c5601fba3b207fe036f7fb32295ce96a20e864d3e5d674",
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
          "contentHash": "sha256:1fd5029ac7e3630f919e600a4623baaf041bbf8a5bd9f5c13754f67e637595e6",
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
          "contentHash": "sha256:ae73ef8c2f4e385c793481eaaa7e6d39049a8f0682ebdd3cd5f9d781b1646f02",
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
          "contentHash": "sha256:cb1892d0a7c572adec9d6940a59406e53622097bb2dd6e2d613a440144eac01e",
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
          "contentHash": "sha256:b97a8626a81408765fbaccbb89c1b55ccc31b9a120a7a6aabcf2ae69dcdca499",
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
          "contentHash": "sha256:caea6422f37938a01ea02dc4a4b0a9edfcfa8b6b48652dbc343b7eff3a03be88",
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
          "contentHash": "sha256:56980b7103e0face9cd8c8a69ca127c8753c8808b3f9cd10e874b70b81444839",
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
          "contentHash": "sha256:e17bb17d79b5a291ebb66f8a77c31e111eb9ca8e5d3de792a5939c702ff2b58c",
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
          "contentHash": "sha256:783c60e007d81bd9242df7d754d6522aa9b28c75bac8c8a6bb6781cf41daa3c8",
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
          "contentHash": "sha256:56fb0d3ef76dede8c096c2f39f7e4e8d13b7fba12449999df7fd3fd6c998e860",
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
          "contentHash": "sha256:23aaa4092b28093c46df457ef7e474e8c082027f0847f7b254428ca28223dc52",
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
          "contentHash": "sha256:24e63ddcabada02da5729116ac40c04d3d05ed55a3bbc4a6e7d2f6ef69530ba8",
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
          "contentHash": "sha256:5670398bf675a2021c00f8bc4bdcce9d0a3fad0f5ff22d44df07ae9a08dbff36",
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
          "contentHash": "sha256:b72352d5282724ffa7c9a97535df3bcab68883ca52de2962ee9be0582441daa4",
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
          "contentHash": "sha256:14014d6b338670c5b7542d14ccdf92b784d01921e445bff9cd0c9c80f72c67ad",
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
          "contentHash": "sha256:40cf7e38eff31e9c7e6d3804d03cca0815c0596f369e33509983dcd76cecee3f",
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
          "contentHash": "sha256:7812e45462fcc11b8e27e751c751ced1b70460f4afc13448c03e5ad77a7367ca",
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
          "contentHash": "sha256:716ddbbde3e1f334397d9aa6ac05b1840ece95dfe697fb19d4bfdf248f163fb5",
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
          "contentHash": "sha256:cf354271d9989f786abdba5ac01e88463a4c39e432d1ce15ad6dfe988cc5f3b7",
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
          "contentHash": "sha256:b7c97ef46bb42798dcd734e252977b91a9ef06f904628840261b9013a657c2a6",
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
          "contentHash": "sha256:a78909484678a4c5580665dc50f3986817f9c29ca7bba06c86c9cb770615acc0",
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
          "contentHash": "sha256:6e6f2abc6de608741d4e45a563832ee8370c2be1d27002bb929275ce26615029",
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
          "contentHash": "sha256:976fda6133139e1344b0caf280b0ca46202156dae7f7d4d3d05e748ad67c04b1",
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
          "contentHash": "sha256:79d5bb2a21826ba9ac5bcd6220105224319006d2fdb1e972f28ac3fc6dd45582",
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
          "contentHash": "sha256:904e261a037c0fd10d903de467cd3d3b21edde6b20517383d5cc176f0c8dd892",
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
          "contentHash": "sha256:03ca0a19eaaeeb0ae8ed2ce87b33f7079b540244d76ccdca40f55f891e35294d",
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
          "contentHash": "sha256:6cdd387af01158a33714fd236522a2185049cdc31de2d943062342b9bd4b84cf",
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
          "contentHash": "sha256:a19591d2e6f1b5e4447131e414056a1809602f5ed98d2d6b478ff4dacf9dec28",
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
          "contentHash": "sha256:616a4b52bf50c5c0dadb03b9d6de79f477e0f9abb66c11068434d540605568cc",
          "tavernObservableHash": "sha256:fdd62ef9269560711d21eb088916539cc78469eed11aec42a617e6589a142106"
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
          "contentHash": "sha256:b8115ccdf8399e0900127b894c3185e03659eb6b7ff3a6f47576d119872d1960",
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
          "contentHash": "sha256:9bae2a112cb0dd0aad4e6aa57bc602f675ec243155019ef4f3d9e96b284123cf",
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
          "contentHash": "sha256:1dd8c8884194884f30d0b90e71fc552b182a4407ef903f7d812d5ac822f5ce9d",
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
          "contentHash": "sha256:49b1555617833f71e9f2bf8e4f2a68f397fd90fec4b54213f83af6e90935b441",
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
          "contentHash": "sha256:b0ae04f93c27e05aa13866a5eebcdb332ac9d6e7c987b18c83167b5aacb3cc1a",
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
          "contentHash": "sha256:99f5c56eb06bdc0e63d1fd543f44943c35f1661e537fa7ef7d0340862c9f51ce",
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
          "contentHash": "sha256:ec392f636e973510ab3a2e808ceb57de01223a54a464de6eca1a53fd4918327b",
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
          "contentHash": "sha256:91d3eb68e2fe6f7aaf34c8445c6cb5479a01d55559f659a769d8dac1fc0678d0",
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
          "contentHash": "sha256:b6742b3a67b503cdaf8f7d128704e068d7371471c69a7a08a06fa99b928286dc",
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
          "contentHash": "sha256:d26871cdd3e00a2239dc31340db067dc13f61e231c51a25c9feb34e922e084f2",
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
          "contentHash": "sha256:34675ba4630228bff8ff9a8f7a13b415bb9e0d27d205a057d191e7eb59388fc3",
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
          "contentHash": "sha256:653d460de707a14c1294bb69812109227b6e2a7569082ab1b6c2e139996621c9",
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
          "contentHash": "sha256:f92ba2349a6ce20bf38fb46e967bb401b0ed1055de49a8c76955af65e5a34ca2",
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
          "contentHash": "sha256:a337d53e2d5654a3aad58239d42ea8f22012561f318a683ae644b21f9accb11b",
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
          "contentHash": "sha256:89cfc5cb35ffee9f79d19a409ec0b50b92e0cfde38435fbff0d01b94ce1a225d",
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
          "contentHash": "sha256:4c702e0e91abba7ef9489de149e026132a051c970ada490de3614bc98e1a9e64",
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
          "contentHash": "sha256:d7c0f354aa8f7cdc4f103a16fc27b82dd85d657e77bb1d531228df1192f90a92",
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
          "contentHash": "sha256:6892155e6ad5dde024bcccf3b1e1f2c17b4c697f5d0310989de46dba5d9c3ea1",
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
          "contentHash": "sha256:8312ebb35dc8ee52555646ee7be21718d7305afe5ebfeb08af78f963177b743a",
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
          "contentHash": "sha256:26edf84f7b77d17b2e33c7888485c61234c0df816b29c52713f280662c45ff24",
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
          "contentHash": "sha256:e5a784d28a458c8273b5f0165c17a2459332db708779269065613c1496194a7f",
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
          "contentHash": "sha256:81d00eca37fda4f3b07dcad804c512c2d2cb27e6040bc56f2306fcad12c06d6e",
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
          "contentHash": "sha256:3c336e700d634f9fd02a2d0c5ac6c6938fb48ced215f58604a999b2084a73eca",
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
          "contentHash": "sha256:92946700f45ebae2f49369f2ae1882c69c419d82c9211e69f5ad0b0cdd5a22f5",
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
          "contentHash": "sha256:36c8d403513787dea2c0006cca9394cc2ca2680051bf9860b39e6f671773b658",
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
          "contentHash": "sha256:04a0c2116f9e6d88cb7a9847a8949b98c8ab70a81a6ea4e1290f06d0aa4b2aad",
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
          "contentHash": "sha256:87bd9db88a6529b94b0c634df4ab154c60047bfc7bc0a30434e8a39f45141e57",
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
          "contentHash": "sha256:1b40a4e0e6d836ab6b5408d720169a298a4fce898f0dfb35b5ba5c89f521de9b",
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
          "contentHash": "sha256:a2216098d65ca6416fe322b816981fa6551a79a9f068823799990348ed10b68d",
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
          "contentHash": "sha256:7c32fcf8aed7cf65f43ab6674dbdb7cff499d905cbbae1a9fd69e47f89d1214d",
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
          "contentHash": "sha256:906a0f4551db6c7ee1dcf7099a74250f26dc4e4c61a17bcd8532d087ce9e24a9",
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
          "contentHash": "sha256:1d10250a31581512ed8e06008420ce50d50301f9b31cfafaede6f66cc2454ee8",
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
          "contentHash": "sha256:3fbcf8a227afbed09b5497a409f379f47246349061783a951b11255122db9b3d",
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
          "contentHash": "sha256:82076b799544d55ed025c993d7a09be4abaa307533fc90ec9233164530277412",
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
          "contentHash": "sha256:b5dea349cfc09c17e3b26587aaf31760e0af3ca9bb97a3c466733892c01a4ecc",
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
          "contentHash": "sha256:dde4e3562da99290ad48742c741119d4dae929fda337e481d68210220096eeb5",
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
          "contentHash": "sha256:f32ad0f05ce1d9abad452767ddcad801394a63e4c8838766cb051b81f5fe2a01",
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
          "contentHash": "sha256:37b0bb3e3da91fbb6cfd9f50e0e29e6db60bd9c6daaca2fb1da3226c47ec7b37",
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
          "contentHash": "sha256:accffe71651b8dcefe87e30059410aeaa7b61f539524d0ffe03749e6541c49c8",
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
          "contentHash": "sha256:b11ee2a9b9e0a54a8eb517a14dc0e5eee899af9a5a617e721292d4f9681f28dd",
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
          "contentHash": "sha256:c39aba5227f4eefd47921c470366ada4f820e2ad2de3fe8e26b4b082e701ec48",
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
          "contentHash": "sha256:7e0ffd12d7d9c17cb3441c3e9e4cac29b16e510328de5408f75dc98524659574",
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
          "contentHash": "sha256:f1499f7be7d539db7f22cf32dd1d6c684536ac93082c39e01756a57f5218d5d9",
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
          "contentHash": "sha256:680e0e9a9aee943f3af0d32bb393d9669cfbae40889caaeb323a9ea04d59525c",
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
          "contentHash": "sha256:d24e1c5a3c90d38286c75d8acd023a986fe0ce1f8d620fb7b29d3cd6d5394420",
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
          "contentHash": "sha256:99bf7117df34d8e227631d00215161db773f0be05000bbdf4bef57044e10ca2f",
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
          "contentHash": "sha256:75af578f4f4f3eb5a585fa70bc682af1d40788c8ff47138057a0d289fde110d2",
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
          "contentHash": "sha256:5f1d695994249ab726b11672f8385bc1e750e6f3905f0affcf7ea672745aebb5",
          "tavernObservableHash": "sha256:b3b3de604822d4b4d2c0474130c79d613b7873ccc98680a4cdddfac4c5e8b66c"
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
          "contentHash": "sha256:8552cef11ce8842d542055bb01c3a7916c26f4a7b5ff41a57594e11bc66db350",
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
          "contentHash": "sha256:0af6d6bb3de1295b19bebc4c304bf9a15ea09d3ec588b4943c24cae773fc083e",
          "tavernObservableHash": "sha256:0e1cbfd5bfcd70a21c511b11331b90c3e240a4a83e4bdd3538d812b3880a57c3"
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
          "contentHash": "sha256:67161553312f6256d0dcbb4b9acba8d42f2586e5790d76aa73f9b1a46ed881e9",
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
          "contentHash": "sha256:385c1c81dff8a6b0b51c372e6c00ef421a8d78001c5b473b38eadb8df95db095",
          "tavernObservableHash": "sha256:50ff47a8a574bd4b44fa149f3b6cb089a4d061397c0cd8349d7ddff3830b5dd8"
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
          "contentHash": "sha256:3470ad46bbf3bf13ed4db794e80e75968dd985aa89cf84393ac67bdda27aa6a0",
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
          "contentHash": "sha256:2f381d009973b845edca17a1f074d6919801286a475b34ea4b762909eb5ff9a9",
          "tavernObservableHash": "sha256:30cd06a046db257696ea807df6608c3ff30b608bb0d86a9a083c0ae2783c106a"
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
          "contentHash": "sha256:ffb42baba800a11c8c70474266be70f90515e3442bbeb226b690e546ddf82268",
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
          "contentHash": "sha256:51298d0cd322d5048f1371e1a09fa1943558daf796baef6b2092ba3cb8ef3aa2",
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
          "contentHash": "sha256:adb8cccaa0c945a24c3e5bd4be4b32a1191c0e326a1dac589e620c2cff8f303a",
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
          "contentHash": "sha256:9eb0f8d67ac244c28ac5efb3713ca716f37689ff8e762c9fe610a0609dbfcb55",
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
          "contentHash": "sha256:51d88543bbc76de8c7d7d1d8dfbf8e8aa784d44d2c5ef583f94147dd1ad1f5da",
          "tavernObservableHash": "sha256:39322d89ce40356459c028f4b87ec3beba7b1aba9d64802f8fd3215f447172a9"
        }
      },
      {
        "entryId": "daoyuan.worldbook.炼丹体系",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 239,
          "sourceName": "炼丹体系",
          "contentHash": "sha256:99e5ccb2f013b337a0e134f829aa0ac4f0913287d85369c2bfc65ada85443301",
          "tavernObservableHash": "sha256:ac2c54d083ac696c1c95767c106b025a6928cc61c01b3476b0cc119ed9a8b7fb"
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
          "contentHash": "sha256:01a3562599bb4b09bc56c4f4621ea25ce4cc2f9ee671b637d2c6eeddf9eb0b05",
          "tavernObservableHash": "sha256:864c30d1aca0b0620df00b15bda55def52f647eea739e757592748eeaf329a41"
        }
      },
      {
        "entryId": "daoyuan.worldbook.炼器体系",
        "kind": "worldbook",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "worldbook",
          "sourceId": 241,
          "sourceName": "炼器体系",
          "contentHash": "sha256:3092babb255dd31c676532bca4893d5ac1b9292532854d88de9e46e02c7706b4",
          "tavernObservableHash": "sha256:ed2762b68f0df3c589640c68a531740ac17caf4ab713e03ff4c828513c65a492"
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
          "contentHash": "sha256:5fab5c4ba644edf05a62ce20b5ea139cdd5a9064dd258d10432293a87fe4408e",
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
          "contentHash": "sha256:ba0fb8c9381060a4a6e11933baa40d163d86f2a76cde31c49bdf5cc6de9e9e22",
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
          "contentHash": "sha256:e7dc6677ff9bbdaffb5f0da0501814cfa1a53762cf7475f8c01bb69035e0b7c2",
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
          "contentHash": "sha256:ea0a93754f99d72e9a26d26d1d136bb7f1665c6062804c9d5e504432d111b1dd",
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
          "contentHash": "sha256:80b5e85a8b762f0c1cda2e94c99db05374d1845a51fe2d32c7fd7f4276ae9736",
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
          "contentHash": "sha256:e21c2954414b349e87e322f4636dffd468ddbdec76aed5a7b24654a492023199",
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
          "contentHash": "sha256:fb5d8942a39ac82edeb92a0bbe8f3035ef92ceca2bb484ee84fedaed8e4e62ce",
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
          "contentHash": "sha256:47aa4829a4dcc8c4846668a192299a105a004ea68b2e30c077360f5d79a3cd66",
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
          "contentHash": "sha256:15a0d00788e11c91d2d1bd3fa38e5e1869e7ebe7a39a5f17b7d7ab487e0fdb98",
          "tavernObservableHash": "sha256:7ba0bb55e4b2c0129784ef6d1071f9fb31a5858ecaea9ce9c09ffcce12aa5f63"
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
          "contentHash": "sha256:d4cc1c2283571880a51f32682bc583b26008206eaa9aafb2b3f124456b7542fd",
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
          "contentHash": "sha256:e16603f394d1bb31dce01079434965ed4ecef006fdab6fcfd816522b41902efb",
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
          "contentHash": "sha256:2e21b91b483110fcc9e49470b23a575de0e54996f641592e5c3e5a08b9ad298d",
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
          "contentHash": "sha256:ffb57d0f6a40dd4ba6b4e7929a1a2dc96c5b99c4c04c32a87cc4b47018394a55",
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
          "contentHash": "sha256:476002f44f50171836910871e5124fffd84664c2d3633df6e92db4aa193a1935",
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
          "contentHash": "sha256:63973c56b8aa505b7c91d33e9b8ff0c5e4b7001236b61e55fa86af57ed6f4482",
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
          "contentHash": "sha256:30b19b51977e762689cdc3735214cddae84bd8e504490fc73dc1c791dba549ee",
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
          "contentHash": "sha256:9f70314e81214335e01d2e5e4b344696bd7f0b9dfa774324f4f532ba273902b6",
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
          "contentHash": "sha256:63d961c32d46a44d0f98aba88067021535ef8bb7f593bffbedb389e211df567f",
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
          "contentHash": "sha256:852949e9001256b99b74ebb41ea5d89b72e5665b36d39fcc7323b0a66ba9865a",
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
          "contentHash": "sha256:34dc5f064942604863440cf7c895f7ba96ce7039fb95069b9f1289e4d51ec7a2",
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
          "contentHash": "sha256:b4be7d13e2acf1729c56db73ef066d91f6db34d184c7082dcd6fba05e5b96936",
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
          "contentHash": "sha256:f5d86d3740132a9f6b105eba787a4ee4293571e69ce53a39a21dfd174e0093b1",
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
          "contentHash": "sha256:c23b5670360ec13da06344555990e1d0dc968c42c5a2db2e3ce8dae1c2ec2e0f",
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
          "contentHash": "sha256:628401470920aa6519bb3162dd162f31a32e56993f85d9f2223cc4b6e9a0ea39",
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
          "contentHash": "sha256:6b6d8ab64c3441551391859ca9b68f0fdecd2a69ad2781e78129ab109ef4a34e",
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
          "contentHash": "sha256:f8e31b7e08282965ee2048a4c3cca8139897b0a997a2e4708653c785764bf60b",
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
          "contentHash": "sha256:aebfb6900642603159cfe9a8e351304c01658a09c1caffb57b04e82bf51bf0b4",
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
          "contentHash": "sha256:cfb95769d8e9b943b303ba88710f58a0f687613faed87007ba302a69385bfb59",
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
          "contentHash": "sha256:aa8ee87e5a6e63301705465794ef65b49c1a4e7ed55bec25a807f656b885ffef",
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
          "contentHash": "sha256:56640254e80a57f3c721d21e52ae75288525190d787befb5ce905d6c1ae3cd26",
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
          "contentHash": "sha256:e2eddda47abd8ec4f3165b26ea2e5762f6994c6a044ec931c21b79e9bf47d626",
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
          "contentHash": "sha256:bda53a919c0ae181a24823b54c67e58cd8d9a9a95183d19de239a118b743597e",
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
          "contentHash": "sha256:79f33b17be9d1c6a5d1ff2df9d1f7a3a66c52924c69cc890e563f4ff468b891d",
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
          "contentHash": "sha256:79f4c31592398542d537175d86ac2703e40815dd40bbb964789ce443be853f5b",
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
          "contentHash": "sha256:8252f72855ad5b4a89131f5401a1daf98c6ce05f658e49a82810f9666154afa5",
          "tavernObservableHash": "sha256:e98fac75d7987edb0f031ce8c242413c1be81b3ddfd1585a330fd115af52ddc4"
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
          "contentHash": "sha256:e4fbf7e3320a34a80c8beae6605e62ef2c291dd6b44f54ca2152e4835eaf3c5d",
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
          "contentHash": "sha256:abb7720b9821dd1fbaa5e780aea3d5abf6ac8c0467313c46982f64fa5e0ee610",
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
          "contentHash": "sha256:4ad7dc4de22c96e137cc9f44ede66b434e0b4799e0c3743a4fcccfb454da6c9a",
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
          "contentHash": "sha256:489e38494176e6f79e346b3583f4ef4aa5ee268f45e1fc0a03b86b3045451257",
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
          "contentHash": "sha256:4ef37b5bd83e93b8a26a3a19697fc39d420fd23e989be18f90e4b9a7afc0d456",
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
          "contentHash": "sha256:0eb3ae236eb27f6c1450fa37b01760a5ab088f4c4cbbcbc077e089031fe6fdc2",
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
          "contentHash": "sha256:a385a8216cbcbf7775b8cdf50931712d4e53f47862a8374f59144dcaf10dccba",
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
          "contentHash": "sha256:0e374cf1fb5516f11890d42c2edce2cd854dbb8b923b17f2e087c9e560875116",
          "tavernObservableHash": "sha256:95b1a2f32859599cba21d135e647b87998e74d0acb725dad840a62f5098c11d2"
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
        "entryId": "daoyuan.regex.mvu_statusbar",
        "kind": "regex",
        "provenance": "source-backed",
        "defaultEnabled": true,
        "sourceBinding": {
          "sourceType": "regex",
          "sourceId": "a42af99e-c5bf-4cef-a098-46255a7dcaf1",
          "sourceName": "MVU状态栏",
          "contentHash": "sha256:b1a81ecdb1480a5e584ef470f4aa12b83d69ff242b194c634ccd48288d76f86d",
          "tavernObservableHash": "sha256:991b051f403a2bb8088b5d652ff01538d4034ee863b6fda0f2d807ca95543fd6"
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
          "contentHash": "sha256:1997951511ba9a0560f9fcea46c29bfb5bfb2784bed533e5bda9b60bb4b02889",
          "tavernObservableHash": "sha256:ffaa06b3f09d3f3f56328d0ffbf69646fe0d4312edb0c1d176ef44e1004849c9"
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
      }
    ]
  }
};

export default manifest;

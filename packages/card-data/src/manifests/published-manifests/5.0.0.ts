/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
import base from './4.9.0';
import { applyManifestDelta } from './_delta';

const manifest: unknown = applyManifestDelta(base, {
  "coreVersion": "5.0.0",
  "source": {
    "catalogVersion": "v50",
    "formalName": "《道渊》v5.0",
    "contentHash": "sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7"
  },
  "componentOrder": [
    "daoyuan.core",
    "daoyuan.worldbook.core",
    "daoyuan.worldbook.core.mvu",
    "daoyuan.logic_review",
    "daoyuan.realm.xuantian",
    "daoyuan.realm.immortal",
    "daoyuan.character_creator",
    "daoyuan.regex.core",
    "daoyuan.regex.core.mvu.statusbar",
    "daoyuan.聚宝乾坤"
  ],
  "components": {
    "daoyuan.worldbook.core": {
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
      ]
    },
    "daoyuan.realm.xuantian": {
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
      ]
    },
    "daoyuan.regex.core": {
      "memberEntryIds": [
        "daoyuan.regex.美化_变量更新中",
        "daoyuan.regex.不发送_去除变量更新",
        "daoyuan.regex.美化_完整变量更新",
        "daoyuan.regex.不输出思考",
        "daoyuan.regex.仅输出最后三条状态栏",
        "daoyuan.regex.xml状态栏",
        "daoyuan.regex.开局创造角色"
      ]
    },
    "daoyuan.聚宝乾坤": {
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
  },
  "entryOrder": [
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
    "daoyuan.worldbook.mvu_update",
    "daoyuan.worldbook.变量列表",
    "daoyuan.worldbook.mvu_update_变量输出格式",
    "daoyuan.worldbook.mvu_update_变量输出格式强调",
    "daoyuan.worldbook.initvar_初始",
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
    "daoyuan.worldbook.玄天界宗门体系",
    "daoyuan.worldbook.人物详情_璃宫花火",
    "daoyuan.worldbook.人物详情_紫澪",
    "daoyuan.worldbook.势力详情_万宝楼",
    "daoyuan.worldbook.势力详情_黑金阁",
    "daoyuan.worldbook.npc人物修行",
    "daoyuan.character.金玉满",
    "daoyuan.character.小翠",
    "daoyuan.character.万金柝",
    "daoyuan.character.万璇玑",
    "daoyuan.worldbook.人物详情_叶焚渊",
    "daoyuan.worldbook.人物详情_显宝",
    "daoyuan.worldbook.人物详情_海伊",
    "daoyuan.worldbook.人物详情_柳舞蝶",
    "daoyuan.worldbook.人物详情_白疏影",
    "daoyuan.regex.美化_变量更新中",
    "daoyuan.regex.不发送_去除变量更新",
    "daoyuan.regex.美化_完整变量更新",
    "daoyuan.regex.不输出思考",
    "daoyuan.regex.仅输出最后三条状态栏",
    "daoyuan.regex.mvu_statusbar",
    "daoyuan.regex.xml状态栏",
    "daoyuan.regex.开局创造人物2",
    "daoyuan.regex.开局创造角色"
  ],
  "entries": {
    "daoyuan.worldbook.详细人物_宫银叶": {
      "sourceBinding": {
        "contentHash": "sha256:40c1b3b0add5ea40f9db9c9e30c867ad231ef82deba1c01020135af5decb6707",
        "tavernObservableHash": "sha256:31e01cbac75ec908179d567334252feb3032a34c7698bc1f770b65121c03c37e"
      }
    },
    "daoyuan.worldbook.玄天界宗门生成": {
      "sourceBinding": {
        "contentHash": "sha256:c0ea5d737b6c2937a4380e95d4ca736f7619f73ed897f372c099c8830b64543f",
        "tavernObservableHash": "sha256:718486365fcd58ec1764c4026bd9b64d4f7e58d6a2d1fdf4c49def78f7af5c40"
      }
    },
    "daoyuan.worldbook.仙界关键人物": {
      "sourceBinding": {
        "contentHash": "sha256:78643d89d12c6842599e028b3184fa486abdf074ab68279029c0bb22405f5ac3"
      }
    },
    "daoyuan.worldbook.玄天界城市生成": {
      "sourceBinding": {
        "contentHash": "sha256:627f178624d870c20e534b14874889844803d293959a138473b4ae101f2ebded"
      }
    },
    "daoyuan.worldbook.功法生成": {
      "sourceBinding": {
        "contentHash": "sha256:5f8d1eeca7ac3360ae45e98e31dd9163a5ad69e55e1c4b192a3e32039dee358b",
        "tavernObservableHash": "sha256:7b25606e1d67075549ddee6f0e0472cafed8e370dd6b67f09f5e229369693495"
      }
    },
    "daoyuan.worldbook.机遇": {
      "sourceBinding": {
        "contentHash": "sha256:f7888bcff62e327cae156a8418fda1d64c490e13219fde8fe1a71f4e14e42d9b"
      }
    },
    "daoyuan.worldbook.境界": {
      "sourceBinding": {
        "contentHash": "sha256:4324db13b3e7daf3fc49038b1d3197c44e7988aa93ff359675e81d30aaf80134"
      }
    },
    "daoyuan.worldbook.战斗": {
      "sourceBinding": {
        "contentHash": "sha256:91bef7ea9501ff1d05c927409e38e391fb4bc43789cfca4b814b17d9eb9aaf0a"
      }
    },
    "daoyuan.worldbook.神识": {
      "sourceBinding": {
        "contentHash": "sha256:2a5d39fb4907939abef5d7dfd68be05a7ea83f7cde9a34826e0a16003bc775bf"
      }
    },
    "daoyuan.worldbook.器物": {
      "sourceBinding": {
        "contentHash": "sha256:54f59f5933f1b30da610a2d95dba38877cf435cf27896d86b9549dffde1b73d2"
      }
    },
    "daoyuan.worldbook.具体数值": {
      "sourceBinding": {
        "contentHash": "sha256:916d46dee6632337655a784bcc02e3e18810d05c07504ab613994b332f88fca7",
        "tavernObservableHash": "sha256:33c9a35ce4dc38d1c58573e4c87a02ed25461c444a86d30543cba7a4caa8dde7"
      }
    },
    "daoyuan.worldbook.灵根": {
      "sourceBinding": {
        "contentHash": "sha256:c48cef50c8f67e83b49b69dd56d0efa78d8ab710866ccbfb2c3a5fd993537503",
        "tavernObservableHash": "sha256:97df32d4c34583b80cf9f08a2960a4fac15a17d4c9df1a0cf7e188041891d670"
      }
    },
    "daoyuan.worldbook.玄天界灵石体系": {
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
    "daoyuan.worldbook.玄天界介绍": {
      "sourceBinding": {
        "contentHash": "sha256:01543fe7abfd6c5e7f3aadfda236343dafb4dc6fe5f450a4eb358dfcb8385fed"
      }
    },
    "daoyuan.worldbook.玄天界主要势力与组织": {
      "sourceBinding": {
        "contentHash": "sha256:78dc21238f0bb7fbc1a368b340cf043de9179014dba7d24ff233433447e8ad1c",
        "tavernObservableHash": "sha256:29e1b28cd0ace06a990743370945adbcbb63cb1446d1eb611841ca8df0828610"
      }
    },
    "daoyuan.worldbook.势力详情_蜀山剑门": {
      "sourceBinding": {
        "contentHash": "sha256:55464fa62bec9d4cbe0f86e6ea1bf3edc064cd37d88a68c942de63a5430b9fe0",
        "tavernObservableHash": "sha256:7a2132eb8ba160c434f2e54a8578574f779c3875c3c92772f3ab75dae632c29c"
      }
    },
    "daoyuan.worldbook.玄天界关键人物": {
      "sourceBinding": {
        "contentHash": "sha256:03a8370c87972005d6400051fd79825c6bd2119c61d3537cf738a9c0839a4eb3",
        "tavernObservableHash": "sha256:3a5548a5f9c43827107da805f7d3a5ac3b7210a5d168c3bb659bcf544b5a0579"
      }
    },
    "daoyuan.worldbook.人物详情_白薇": {
      "sourceBinding": {
        "contentHash": "sha256:1bcee111fdcd25636192f9ff3dc62ab3bd5a5e40dd09bf7017ddd7390671df57",
        "tavernObservableHash": "sha256:df56e855cf14094376632bb45dabbd47a2701e3b9430abcdd353452caf003ae9"
      }
    },
    "daoyuan.worldbook.人物详情_苏清雪": {
      "sourceBinding": {
        "contentHash": "sha256:5c712714ef65d0bd67c68be351b569878d75412b26d9aaa56db1daba7727fc94"
      }
    },
    "daoyuan.worldbook.突破丹药": {
      "sourceBinding": {
        "contentHash": "sha256:848b5da481b39af55d675761a6f0ddbfe65efb3213fb2931bd9cbd69f110bb7f",
        "tavernObservableHash": "sha256:fde5ba292835ccd087e7cdb20bdfde76180a1163ab179ffeeb2812811d64a1c1"
      }
    },
    "daoyuan.worldbook.玄天界前期保护机制": {
      "sourceBinding": {
        "contentHash": "sha256:d1fff36710321a80e209f1ec0454d73def9becc271135155fee537904b3749c6"
      }
    },
    "daoyuan.worldbook.内容控制开关_玄天界_二选一": {
      "sourceBinding": {
        "contentHash": "sha256:df8e4e78de2b9fde2e9cba562bf4c6cda428f72ef53dc5cf255d6c9967cd5e0d",
        "tavernObservableHash": "sha256:925b5b68b0f33c8bcfc108a33db940fef22a0625d1695b685759c6d6efc09424"
      }
    },
    "daoyuan.worldbook.合体期": {
      "sourceBinding": {
        "contentHash": "sha256:8b21f1521c305bcbdf051171fa1d13338c437a15275d3821bd5fec9449f5dbd8",
        "tavernObservableHash": "sha256:8fd664fd922a3e1e0b03c0620c69d6f419b94e59d90deefd1591bdc7f82eecb5"
      }
    },
    "daoyuan.worldbook.大乘期": {
      "sourceBinding": {
        "contentHash": "sha256:bc8a34e79c60247d995b677654e60eca5ed4d6561ae95b9ca2a8e02b173d7bff",
        "tavernObservableHash": "sha256:ac7ab19c5873d344d12f28d90a9f0f1b3e2a6635efb2f2e5d2a83f9461319210"
      }
    },
    "daoyuan.worldbook.人物详情_苏辰": {
      "sourceBinding": {
        "contentHash": "sha256:618f6b92b357482d41dab76681cf255a1ba4616f48aeaeda6fae7a00e24b7795"
      }
    },
    "daoyuan.worldbook.困难模式": {
      "sourceBinding": {
        "contentHash": "sha256:5055e7f744e1b763c360a9bec75a683f339399313b076d8c964eba11e5bf2d75",
        "tavernObservableHash": "sha256:34c5c7714b5d65c4d70647f2e582ecaeeb08e2b463f6df93dbdecba10344a4a8"
      }
    },
    "daoyuan.worldbook.dc点数判定": {
      "sourceBinding": {
        "contentHash": "sha256:18e67bf9b33839b2edb9e5aeb8334c1a6ce008bf8938519051b66330af1649cb"
      }
    },
    "daoyuan.worldbook.真仙境": {
      "sourceBinding": {
        "contentHash": "sha256:d94c840caff5a8fb95085189f3a031fe6f28464b6e1ce94f0e345aaf0e9704d8",
        "tavernObservableHash": "sha256:548ba8928a024081f3a9653917d71d20f9375b00dc33e5475735b1d48a2bf00f"
      }
    },
    "daoyuan.worldbook.金仙境": {
      "sourceBinding": {
        "contentHash": "sha256:f8a3b35e356e3d3f34aa7d307877d8eff2b1eedb6f8b52b3f2ac78bcfd118144"
      }
    },
    "daoyuan.worldbook.仙界人物详情_玖柒": {
      "sourceBinding": {
        "contentHash": "sha256:b03a85bdffa49760fbc919863bc8a6631988173b47e69077b294bb0c54421a37",
        "tavernObservableHash": "sha256:4df076e4fabc07444b807b991b74707c4fa7bf8b7a426b01de827c037a013a3e"
      }
    },
    "daoyuan.worldbook.秘境详情_蓬莱仙岛": {
      "sourceBinding": {
        "contentHash": "sha256:904e261a037c0fd10d903de467cd3d3b21edde6b20517383d5cc176f0c8dd892",
        "tavernObservableHash": "sha256:31b05aaee4a06f28c6299f1ae3292d54da283713e73e677ea62b2d88761972c6"
      }
    },
    "daoyuan.worldbook.详细人物_青木璇": {
      "sourceBinding": {
        "contentHash": "sha256:a2216098d65ca6416fe322b816981fa6551a79a9f068823799990348ed10b68d"
      }
    },
    "daoyuan.worldbook.仙界宗门生成": {
      "sourceBinding": {
        "contentHash": "sha256:75af578f4f4f3eb5a585fa70bc682af1d40788c8ff47138057a0d289fde110d2"
      }
    },
    "daoyuan.worldbook.mvu_update": {
      "sourceBinding": {
        "contentHash": "sha256:ab0ee4151571292133768149d8eca2c6be5a8be8091c88f115a7466264c80c69",
        "tavernObservableHash": "sha256:9082c48d1ced892adfd5c41d6ecc23d181d749d8d00e1e9088d6733815b50c68"
      }
    },
    "daoyuan.worldbook.mvu_update_变量输出格式": {
      "sourceBinding": {
        "contentHash": "sha256:0af6d6bb3de1295b19bebc4c304bf9a15ea09d3ec588b4943c24cae773fc083e",
        "tavernObservableHash": "sha256:0e1cbfd5bfcd70a21c511b11331b90c3e240a4a83e4bdd3538d812b3880a57c3"
      }
    },
    "daoyuan.worldbook.initvar_初始": {
      "sourceBinding": {
        "contentHash": "sha256:385c1c81dff8a6b0b51c372e6c00ef421a8d78001c5b473b38eadb8df95db095",
        "tavernObservableHash": "sha256:50ff47a8a574bd4b44fa149f3b6cb089a4d061397c0cd8349d7ddff3830b5dd8"
      }
    },
    "daoyuan.worldbook.人物详情_侯景": {
      "sourceBinding": {
        "contentHash": "sha256:30b19b51977e762689cdc3735214cddae84bd8e504490fc73dc1c791dba549ee"
      }
    },
    "daoyuan.worldbook.人物详情_柳青螭": {
      "sourceBinding": {
        "contentHash": "sha256:63d961c32d46a44d0f98aba88067021535ef8bb7f593bffbedb389e211df567f",
        "tavernObservableHash": "sha256:c9600ee5bba7684b0ce7e74023af63e6bdd2cd7b1b960562e0b0ee5789d863e9"
      }
    },
    "daoyuan.worldbook.人物详情_欧阳灵": {
      "sourceBinding": {
        "contentHash": "sha256:b4be7d13e2acf1729c56db73ef066d91f6db34d184c7082dcd6fba05e5b96936"
      }
    },
    "daoyuan.worldbook.玄天界宗门体系": {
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
    "daoyuan.worldbook.人物详情_璃宫花火": {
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
    "daoyuan.worldbook.人物详情_紫澪": {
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
    "daoyuan.worldbook.势力详情_万宝楼": {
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
    "daoyuan.worldbook.势力详情_黑金阁": {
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
    "daoyuan.worldbook.npc人物修行": {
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
    "daoyuan.character.金玉满": {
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
    "daoyuan.character.小翠": {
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
    "daoyuan.character.万金柝": {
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
    "daoyuan.character.万璇玑": {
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
    "daoyuan.worldbook.人物详情_叶焚渊": {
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
    "daoyuan.worldbook.人物详情_显宝": {
      "entryId": "daoyuan.worldbook.人物详情_显宝",
      "kind": "worldbook",
      "provenance": "source-backed",
      "defaultEnabled": true,
      "sourceBinding": {
        "sourceType": "worldbook",
        "sourceId": 281,
        "sourceName": "人物详情:显宝",
        "contentHash": "sha256:6b1da23038f245359a936c3ce6858d7be024a6cd23e2cd4f966c92d727ed4022",
        "tavernObservableHash": "sha256:3b78cd9722d1e55852df0c3d816685add7b8812a87e953d763b065d07dbe93fb"
      }
    },
    "daoyuan.worldbook.人物详情_海伊": {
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
    "daoyuan.worldbook.人物详情_柳舞蝶": {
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
    "daoyuan.worldbook.人物详情_白疏影": {
      "entryId": "daoyuan.worldbook.人物详情_白疏影",
      "kind": "worldbook",
      "provenance": "source-backed",
      "defaultEnabled": true,
      "sourceBinding": {
        "sourceType": "worldbook",
        "sourceId": 284,
        "sourceName": "人物详情：白疏影",
        "contentHash": "sha256:2d17c7e1505d5424d3e5d12332f95811b4fa98a1dc588543203c0e03f33eb75b",
        "tavernObservableHash": "sha256:9068657a56a3d2a8d96b7d1e494753681f0d1168b20b4f4dfd42aa73e214e8da"
      }
    },
    "daoyuan.regex.mvu_statusbar": {
      "sourceBinding": {
        "sourceId": "a42af99e-c5bf-4cef-a098-46255a7dcaf1",
        "contentHash": "sha256:97b7c9a9507bf53f1a4f634b061ce8aae7d41cb473de47bea7d25ee1bc4a1573",
        "tavernObservableHash": "sha256:5f4a08aa3935183b5f71c0ac2c7ddf144219d218af407eb25a69a69a7996544c"
      }
    },
    "daoyuan.regex.开局创造人物2": {
      "sourceBinding": {
        "sourceId": "525b64bd-cb0c-4bc4-886d-fdd8d0a1c428",
        "contentHash": "sha256:2a86efb2a17448f80c31e829677e3f41f966c9a5d3a20000a0745a560e4a418c",
        "tavernObservableHash": "sha256:cf3cba00ec58d28ccece104c4a5d7711a8f517fecb9001cc10635718f00c56d0"
      }
    }
  }
});

export default manifest;

/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
import base from './5.5.4';
import { applyManifestDelta } from './_delta';

const manifest: unknown = applyManifestDelta(base, {
  "coreVersion": "5.5.5",
  "source": {
    "formalName": "《道渊》v5.5.5",
    "contentHash": "sha256:b4f94b0ccb0e21e8ee9f568e767910dff13da4a96cb75122c84890a1771234bf"
  },
  "components": {
    "daoyuan.worldbook.core.mvu": {
      "memberEntryIds": [
        "daoyuan.worldbook.mvu_update",
        "daoyuan.worldbook.变量列表",
        "daoyuan.worldbook.mvu_update_变量输出格式",
        "daoyuan.worldbook.mvu_update_变量输出格式强调",
        "daoyuan.worldbook.initvar_初始",
        "daoyuan.script.mvu",
        "daoyuan.script.mvu_schema",
        "daoyuan.script.mvu_compression"
      ]
    },
    "daoyuan.regex.core": {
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
      ]
    }
  },
  "entryOrder": [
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
    "daoyuan.worldbook.内容控制开关_仙界_二选一",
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
    "daoyuan.worldbook.防全知",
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
    "daoyuan.worldbook.玄天界灵石体系",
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
    "daoyuan.worldbook.合理性审查",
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
    "daoyuan.worldbook.玄天界介绍",
    "daoyuan.worldbook.mvu_update_变量输出格式强调",
    "daoyuan.worldbook.initvar_初始",
    "daoyuan.worldbook.详细人物_星宿",
    "daoyuan.worldbook.详细人物_红莲",
    "daoyuan.worldbook.半步超脱",
    "daoyuan.worldbook.详细人物_南可熙",
    "daoyuan.worldbook.详细人物_凤灵儿",
    "daoyuan.worldbook.详细人物_公孙清",
    "daoyuan.worldbook.势力详细_星道宗",
    "daoyuan.worldbook.丹器体系",
    "daoyuan.worldbook.玄天界主要势力与组织",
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
    "daoyuan.worldbook.玄天界核心规则",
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
    "daoyuan.worldbook.玄天界周期性秘境",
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
    "daoyuan.worldbook.势力详情_广寒宫",
    "daoyuan.worldbook.人物详情_叶焚渊",
    "daoyuan.worldbook.人物详情_显宝",
    "daoyuan.worldbook.人物详情_海伊",
    "daoyuan.worldbook.人物详情_柳舞蝶",
    "daoyuan.worldbook.人物详情_白疏影",
    "daoyuan.worldbook.玄天界动态人物相遇",
    "daoyuan.worldbook.仙界动态人物相遇",
    "daoyuan.worldbook.人物详情_李溯",
    "daoyuan.character.百铃",
    "daoyuan.worldbook.人物详情_樊月汐",
    "daoyuan.worldbook.势力详情_天机阁",
    "daoyuan.worldbook.人物详情_卡斯蒂利亚_哈布斯堡",
    "daoyuan.worldbook.人物详情_君姝",
    "daoyuan.worldbook.人物详情_代安池",
    "daoyuan.character.桃幽",
    "daoyuan.character.颜小落",
    "daoyuan.character.桃夭诺",
    "daoyuan.worldbook.人物详情_苏慕渊",
    "daoyuan.worldbook.人物详情_姬觅弥",
    "daoyuan.worldbook.人物详情_燕重微",
    "daoyuan.worldbook.人物详情_林素铃",
    "daoyuan.worldbook.详细人物_宫银叶",
    "daoyuan.worldbook.势力详情_太阳神宫",
    "daoyuan.worldbook.人物详情_李铭",
    "daoyuan.worldbook.人物详情_苏清漪",
    "daoyuan.worldbook.势力详情_桃花宗",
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
    "daoyuan.worldbook.天道战斗审查",
    "daoyuan.worldbook.人物详情_尹熙雯",
    "daoyuan.worldbook.人物详情_岚清影",
    "daoyuan.worldbook.人物详情_岚德",
    "daoyuan.worldbook.势力详情_合欢宗",
    "daoyuan.worldbook.人物详情_艾瑟莉雅",
    "daoyuan.character.谭茜",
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
    "daoyuan.worldbook.玄天界关键人物",
    "daoyuan.worldbook.人物详情_幽悦",
    "daoyuan.worldbook.人物详情_凌月",
    "daoyuan.worldbook.人物详情_阴罗长老",
    "daoyuan.worldbook.玄天界宗门生成",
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
    "daoyuan.worldbook.仙界关键人物",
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
    "daoyuan.worldbook.仙界天骄大比",
    "daoyuan.worldbook.人物详情_韩月灵",
    "daoyuan.worldbook.人物详情_林妙音",
    "daoyuan.worldbook.玄天界城市生成",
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
    "daoyuan.worldbook.内容控制开关_玄天界_二选一",
    "daoyuan.worldbook.妖族人物_敖凌霜",
    "daoyuan.worldbook.妖族人物_袁琪",
    "daoyuan.worldbook.妖族势力_孔灵月",
    "daoyuan.worldbook.妖族人物_蛛心儿",
    "daoyuan.worldbook.炼气期",
    "daoyuan.worldbook.筑基期",
    "daoyuan.regex.美化_变量更新中",
    "daoyuan.regex.不发送_去除变量更新",
    "daoyuan.regex.美化_完整变量更新",
    "daoyuan.regex.不发送_界面占位符",
    "daoyuan.regex.隐藏_天道判定上下文过滤",
    "daoyuan.regex.不输出思考",
    "daoyuan.regex.xml状态栏",
    "daoyuan.regex.仅输出最后三条状态栏",
    "daoyuan.regex.mvu_statusbar",
    "daoyuan.regex.吃鱼_mvu状态栏_v1_9_5",
    "daoyuan.regex.天道战斗判定",
    "daoyuan.regex.行动选项_修复版",
    "daoyuan.regex.行动选项对ai隐藏",
    "daoyuan.regex.玄天界低阶随机npc注入",
    "daoyuan.regex.玄天界低阶随机npc注入.workshop",
    "daoyuan.regex.玄天界高阶随机npc注入",
    "daoyuan.regex.玄天界高阶随机npc注入.workshop",
    "daoyuan.regex.仙界低阶随机npc注入",
    "daoyuan.regex.仙界低阶随机npc注入.workshop",
    "daoyuan.regex.仙界高阶随机npc注入",
    "daoyuan.regex.仙界高阶随机npc注入.workshop",
    "daoyuan.regex.玄天界绝色榜人物注入1",
    "daoyuan.regex.玄天界绝色榜人物注入1.workshop",
    "daoyuan.regex.玄天界绝色榜人物注入2",
    "daoyuan.regex.玄天界绝色榜人物注入2.workshop",
    "daoyuan.regex.仙界绝色榜人物注入1",
    "daoyuan.regex.仙界绝色榜人物注入1.workshop",
    "daoyuan.regex.仙界绝色榜人物注入2",
    "daoyuan.regex.仙界绝色榜人物注入2.workshop",
    "daoyuan.regex.开局创造人物2",
    "daoyuan.regex.攻方首次判定",
    "daoyuan.regex.守方二次判定",
    "daoyuan.regex.守方首次判定",
    "daoyuan.regex.攻方二次判定",
    "daoyuan.script.mvu",
    "daoyuan.script.mvu_schema",
    "daoyuan.script.wiki",
    "daoyuan.script.mvu_floating_statusbar",
    "daoyuan.script.workshop",
    "daoyuan.script.mvu_compression",
    "daoyuan.script.phone"
  ],
  "entries": {
    "daoyuan.worldbook.大乘期": {
      "sourceBinding": {
        "contentHash": "sha256:b82f2b89443fceb5fcb2e39e1f10a48a44660becf15ae64d1b2c0bd0b2d47fb8"
      }
    },
    "daoyuan.worldbook.人物详情_青衣": {
      "sourceBinding": {
        "contentHash": "sha256:eb54a30a059130a811bb9524642d3c425ac9d9aaad4d54857fb75e871c6e3e0d",
        "tavernObservableHash": "sha256:91ff56188f5c8ba4656ee7ce837d83f16503d4978f1e8c353fd5766effe8d905"
      }
    },
    "daoyuan.worldbook.回忆": {
      "sourceBinding": {
        "contentHash": "sha256:a4365b6acca36fd51c66c281b94aa7e974a306687a19230bc3f64f0e17ce7a54",
        "tavernObservableHash": "sha256:21dc20b74ae27a987379fb7606c1e8c6eb2771d021da88a6c4b83469cc79a26a"
      }
    },
    "daoyuan.worldbook.人物详情_江楚楚": {
      "sourceBinding": {
        "contentHash": "sha256:c2f2ac6a8f2f1b386d7fbf7457764803419dae2a584527686f6bf561b0d3a8f9",
        "tavernObservableHash": "sha256:a661be9aaa624df8479c346d9c2afc6ea9c8de24f797d3f06d7573209a613fcc"
      }
    },
    "daoyuan.worldbook.人物详情_苏灿灿": {
      "sourceBinding": {
        "contentHash": "sha256:fc19fcf3a37fcab5816625386c50bfb8247731c2956f97101ce9f3644a703419",
        "tavernObservableHash": "sha256:c63c603c67a99f6fc8f6ba6c566ae8ad150aec4342efc4cbbf30e9fa5379b756"
      }
    },
    "daoyuan.worldbook.人物详情_苏辰": {
      "sourceBinding": {
        "contentHash": "sha256:3f04f81d8ebf444d71e9c3b41d31788b54900de3dfa6faebd2d5b90686511de9",
        "tavernObservableHash": "sha256:17125b454cae52acf7c79aa08bc1ce44f3551350a537d831994ef012e21bf3cd"
      }
    },
    "daoyuan.worldbook.详情人物_慕清弦": {
      "sourceBinding": {
        "contentHash": "sha256:781e692cbb787126ab6dc5bf782e759a2581aaf7873dd6c981ae6edac009b6fc",
        "tavernObservableHash": "sha256:7be0e5b907c8c6323441d46849e09c45fe0862fc31ca4978b803583f021b9d73"
      }
    },
    "daoyuan.worldbook.详情人物_温月清": {
      "sourceBinding": {
        "contentHash": "sha256:d48223022bb177f5e0c2b61ec6c04d84567b671f5405382d3d62a85cd2d05978",
        "tavernObservableHash": "sha256:4922eeb2020328d25c1e242c8310c1f8b686d51309cf021f96f3889696ebf03f"
      }
    },
    "daoyuan.worldbook.详情人物_温小暖": {
      "sourceBinding": {
        "contentHash": "sha256:52b2ee277264a1585ec56a8a34d69f62d777a46e7eae8d4464508736b669b279",
        "tavernObservableHash": "sha256:830f092ccbf376fcec085906c1e83c1b650282c6b4021a746febe36a9902f606"
      }
    },
    "daoyuan.worldbook.困难模式": {
      "sourceBinding": {
        "contentHash": "sha256:39a1c0a3f9fd174dd21d13fdfb2dc10c223abe5dfb9a3ceba96c5b4a609fc827",
        "tavernObservableHash": "sha256:4e995bc6e153ae8e7171399d363400f5c8d9bc772fe47df94ea053e8966b3e60"
      }
    },
    "daoyuan.worldbook.dc点数判定": {
      "sourceBinding": {
        "contentHash": "sha256:5683bdae2a8928b71771932950e58dd1535852d67300870c9bc1bb8083b041aa"
      }
    },
    "daoyuan.worldbook.详细人物_韩立": {
      "sourceBinding": {
        "contentHash": "sha256:6f8db27478ff5e0f6f734054e0f3132ecc4074b3b5c4a928486a8cbc65a688a8",
        "tavernObservableHash": "sha256:d101582158d6eb72215ec3a5e0811021f0bd83d4d7fb08bca3761651981bfc78"
      }
    },
    "daoyuan.worldbook.详细人物_南宫婉": {
      "sourceBinding": {
        "contentHash": "sha256:9972de08d0776cf65c71eb91d475377ccae4f95b4ac1ecde917d8012679e4dce",
        "tavernObservableHash": "sha256:ccee395a822c0e4afeb7060cb97571e294aa6fdf41e18f9579a6c3b2afa987de"
      }
    },
    "daoyuan.worldbook.详细人物_银月": {
      "sourceBinding": {
        "contentHash": "sha256:17a8fa97480a730ee6eb940d370fd8578c68cb88d49ddc68dc3c824868fb5f4e",
        "tavernObservableHash": "sha256:cd5bd6d931fa38153adae4142cf789a53119bcae1537c685a55ab027a6d33367"
      }
    },
    "daoyuan.worldbook.详细人物_石昊": {
      "sourceBinding": {
        "contentHash": "sha256:1becaca5046babfb8a27e4c44d84ade5d00b5c3ac1d75ec005ba85b2685699b9",
        "tavernObservableHash": "sha256:6bb29cac2d39e318affd9157ecf1ea23e527cac33ca02e67b0ccf30f6c23f59f"
      }
    },
    "daoyuan.worldbook.详细人物_白小纯": {
      "sourceBinding": {
        "contentHash": "sha256:021242e198a8f8632f3cda65ae234be971d22a4e075a9cdc7aede60420b7c65f",
        "tavernObservableHash": "sha256:244a776b6de25ea0639adbfc51cb1ff06ea08bdb1509c6a158282e0ed30b24fa"
      }
    },
    "daoyuan.worldbook.详细人物_候小妹": {
      "sourceBinding": {
        "contentHash": "sha256:80edc6f091396e28636c220d3e4a2c5354ce22d7e0bcfbfbae10f35ab59ec2bf",
        "tavernObservableHash": "sha256:39aaaa056789efc98ad9a1a903fafecd13f3d1c0816f97d22219556082d361bc"
      }
    },
    "daoyuan.worldbook.详细人物_古月方源": {
      "sourceBinding": {
        "contentHash": "sha256:261ecc87514514f31139a352f845006ff2c9d70d268b48f3369c643a660823eb",
        "tavernObservableHash": "sha256:f96489968f1f2807c7b064583a7962d42a62c3c15660617fe9f77fa2e6108ef8"
      }
    },
    "daoyuan.worldbook.详细人物_宋文": {
      "sourceBinding": {
        "contentHash": "sha256:b7edefdb89d4dd305e2c04defe7d8ef528b91b5400cc12c843bf42ce6a1c3ae9",
        "tavernObservableHash": "sha256:0a3e22668937ee957068183905961904f3a40bb58b153432c2ca640a68815bb3"
      }
    },
    "daoyuan.worldbook.详细人物设定_商心慈": {
      "sourceBinding": {
        "contentHash": "sha256:c7d00a5f89e6be7e5c948e3df0a62753ea3c4d2cc62e4d9651ddd4fcad8e604d",
        "tavernObservableHash": "sha256:7e15436803879971df8a7e9d08fc82ed82e15ba3c58e0cba9f2a0d1dee510bef"
      }
    },
    "daoyuan.worldbook.详细人物_嫣雨烟": {
      "sourceBinding": {
        "contentHash": "sha256:f5668a4207ad105ffb5264f1f59e2565daf23d06747476c19b48dc6d5d03b642",
        "tavernObservableHash": "sha256:3ec9810ed5fda71861becf23b7085ec45fe750cd8bc39f210d67583caab53ba5"
      }
    },
    "daoyuan.worldbook.详细人物_唐弎": {
      "sourceBinding": {
        "contentHash": "sha256:49d5a0f5ee2e5fdbcb0f5c45352c6badab3a11d348e1b29c9eb57eace1bd52f5"
      }
    },
    "daoyuan.worldbook.详细人物_红蝶": {
      "sourceBinding": {
        "contentHash": "sha256:a99deb080c095cc7f092084b3b349194418be4bf426ee3ac162b75f7a7aa2062",
        "tavernObservableHash": "sha256:b2b12bf4a5df72e476ad746492e6b2d6c4d22aaff542db6dd8b5af4f196b6389"
      }
    },
    "daoyuan.worldbook.具体数值": {
      "sourceBinding": {
        "contentHash": "sha256:e635eb609212a72684f5cb67fd998cfbcc958c9b01ac37408c8bee59f87195aa",
        "tavernObservableHash": "sha256:e02f4aa259078d68f6af0d310790230517c11a1c0866f567fa8ce2b82d4883b5"
      }
    },
    "daoyuan.worldbook.详细人物_王林": {
      "sourceBinding": {
        "contentHash": "sha256:9a22b45e8ef47bfc3e226e8595ae16315cef386527006810cd586e5522b5595d",
        "tavernObservableHash": "sha256:6c6f8dede86edd812360b7e09df5bde68143edfeaa4eb8e7f9c1929a71e1ced7"
      }
    },
    "daoyuan.worldbook.详细人物_灵玥": {
      "sourceBinding": {
        "contentHash": "sha256:8045363d65c93773881132eb8da407d618ed63721faf9c820f5a99bfb6a009c0",
        "tavernObservableHash": "sha256:1b803e763370eb13d020542344ba014744d135744375da22d0302256761fd83e"
      }
    },
    "daoyuan.worldbook.灵根": {
      "sourceBinding": {
        "contentHash": "sha256:779cdf8aa96ca0b668bbba67ffd10c8f72642d60567348445e7a9dd4d4905381"
      }
    },
    "daoyuan.worldbook.详细人物_秦浅月": {
      "sourceBinding": {
        "contentHash": "sha256:d1c7440103fb81cacb65cdc7e3cf7f4153121c9aa2cfc188c50f79901ec0e1fd",
        "tavernObservableHash": "sha256:062cc74c53194543b0571b5df33bab974c8e25fabbb0ed89652068a975da997e"
      }
    },
    "daoyuan.worldbook.详细人物_许千寻": {
      "sourceBinding": {
        "contentHash": "sha256:d6f654858e91eeed374fde9a04fe4cd09d8e00a1451b8516dfc2cc6006e4d02d",
        "tavernObservableHash": "sha256:eb882fffc09d6363f3e7522a027dc23791e4cb5c2cd669dcd65fecf15bd4c6ff"
      }
    },
    "daoyuan.worldbook.详细人物_玄清": {
      "sourceBinding": {
        "contentHash": "sha256:909a0e8b70456f271a6506833907583d3559ce96123e57a6b24287ff4718c2ab",
        "tavernObservableHash": "sha256:adeff4d44e7d1d31ea6b3abe96cf083127583e80e12ce19d0b3bbacf3c2125d5"
      }
    },
    "daoyuan.worldbook.时间": {
      "sourceBinding": {
        "contentHash": "sha256:cb59164175304375b1dc2398a3d34f719c2091b1e9a3bdecbb5bb4532b3e5e91"
      }
    },
    "daoyuan.worldbook.合理性审查": {
      "sourceBinding": {
        "contentHash": "sha256:4c7c809b9d22f977e3c28b9c523931d27f74c317ff1f099f858ab6cbcc3202fa",
        "tavernObservableHash": "sha256:8bdd030acfc3e1dbd03e20352497b83b985f440e457ea1c11872a36387a0df11"
      }
    },
    "daoyuan.worldbook.变量列表": {
      "sourceBinding": {
        "contentHash": "sha256:cdffdb8b9f0a2dd1fd53dae1346caac98a408325019559434593a573879ebecd",
        "tavernObservableHash": "sha256:36550c64f503cdcff71887c04c51c7a5825747275d309dc77528a865126e0361"
      }
    },
    "daoyuan.worldbook.mvu_update_变量输出格式": {
      "sourceBinding": {
        "contentHash": "sha256:037fa2cc86d785252d9da05c4c0611dd01fd8cd719a59e5755d883dac665564f"
      }
    },
    "daoyuan.worldbook.mvu_update_变量输出格式强调": {
      "defaultEnabled": false,
      "sourceBinding": {
        "contentHash": "sha256:1a4d4e32200af1e7056f264ce4ff19873a0f63e55aa4738f8395240abddf59db"
      }
    },
    "daoyuan.worldbook.详细人物_红莲": {
      "sourceBinding": {
        "contentHash": "sha256:43f2773dc0859c748fe7a93c8d217de353f954a44d6f8cd374a8ed9669ec3d39",
        "tavernObservableHash": "sha256:2e95bf2b6761fbf4931a08504e2679edba9133edd516aaecc3112aa01d01f298"
      }
    },
    "daoyuan.worldbook.详细人物_公孙清": {
      "sourceBinding": {
        "contentHash": "sha256:95a9fbcced117d60b0a63fc4c3ec959ee13701117ecd68bbf784bf7822118f45",
        "tavernObservableHash": "sha256:14ce8095046ad473fdf08c85f75457b23af195eb9ded0122334ef789d0756268"
      }
    },
    "daoyuan.worldbook.人物详情_乔梦玉": {
      "sourceBinding": {
        "contentHash": "sha256:a41d5bc6797cfa6d7296f1ca78d7a12e59da5dba5646fd93e5961a4d513098ec",
        "tavernObservableHash": "sha256:b7acd201a75aec804305e9b4bbc14a0a79135f504881f79d1c741ae067637aa6"
      }
    },
    "daoyuan.worldbook.人物详情_元容": {
      "sourceBinding": {
        "contentHash": "sha256:1c91e968c75f032f803c7548de36f0d8b0fb749784fe25eadf8d66af61d541d7",
        "tavernObservableHash": "sha256:1dfeddf75b0b599cd0873b273c63719c5a6229959726d24e7a01d3eb2a6691a6"
      }
    },
    "daoyuan.worldbook.人物详情_玄璃": {
      "sourceBinding": {
        "contentHash": "sha256:7350170e3a9f93f033b4f1fd4b1775505f2e175976d6bea9570075ca7049e013",
        "tavernObservableHash": "sha256:16760c85cb20bd813533e4c888b17c6ff5e2ca722587b195e11eed3ae60469e0"
      }
    },
    "daoyuan.worldbook.人物详情_阳宇": {
      "sourceBinding": {
        "contentHash": "sha256:e821dbe1888723d616e7b576f09043bbe9f74ae39f083146112b6b42430f677f",
        "tavernObservableHash": "sha256:35991fec8635ce183dd2bba98ebc683d3cb68ac08d370d282ff1a1d4ca6f63e7"
      }
    },
    "daoyuan.worldbook.人物详情_希夷": {
      "sourceBinding": {
        "contentHash": "sha256:8063657c2b5362980c8449fb8d61390a513d8447d4db9e297c4114b3bbf9067f",
        "tavernObservableHash": "sha256:81f3f97cbd28894b12932c637549cefa5fdcf68d1e430960105916e1fad25d6a"
      }
    },
    "daoyuan.worldbook.玄天界宗门体系": {
      "sourceBinding": {
        "contentHash": "sha256:e0a8304c6f5d0fc68d369cf88488b87d3c96cec1e5a85d5d6fb2d21be1f6d2e1"
      }
    },
    "daoyuan.character.金玉满": {
      "sourceBinding": {
        "contentHash": "sha256:beff9f9e8e8e65d25a9102798fa05800ebe58c82367ef7de82e9b03830d82951"
      }
    },
    "daoyuan.worldbook.玄天界动态人物相遇": {
      "sourceBinding": {
        "contentHash": "sha256:d612594c9654c1582b6e1547bc1567f7960fe66f1f863144c2904a5fa15e866b"
      }
    },
    "daoyuan.worldbook.人物详情_君姝": {
      "sourceBinding": {
        "contentHash": "sha256:af1ce05eec6c522117b4018bc0b45bf6593342fdd85e8dabb01381bbd89ea4bd",
        "tavernObservableHash": "sha256:1aa82b46be95674e63196f6de0e80a38376ef846e3610101d33b1a58bb094ffb"
      }
    },
    "daoyuan.worldbook.详细人物_宫银叶": {
      "sourceBinding": {
        "contentHash": "sha256:0c0bd286867c9869f869e020d963568ada01742362557a685bac85d8837569f9",
        "tavernObservableHash": "sha256:a86defb982a218592886bbd4ab4e5e0669cd0ffb59522cc05fbe395031115dbf"
      }
    },
    "daoyuan.worldbook.人物详情_云初未来": {
      "sourceBinding": {
        "contentHash": "sha256:f4de1e949a046db75ae343569c658b34d3ee76af631c9a2a3e8b08e0d62f82a4",
        "tavernObservableHash": "sha256:92a2af34992c0081a0cb008ba7334697ec1fb36d44ebffdd615516a80c970fcd"
      }
    },
    "daoyuan.worldbook.人物详情_顾清清": {
      "sourceBinding": {
        "contentHash": "sha256:396f2c24dcfcea87664d9131a0a10ee0e77a13810fcee9377533f81aadc51286",
        "tavernObservableHash": "sha256:3e139fb4319f6b260e78f6259c484b29646c46c4469bb2c0ca96fce9bfa3d452"
      }
    },
    "daoyuan.worldbook.势力详情_蜀山剑门": {
      "sourceBinding": {
        "contentHash": "sha256:02c6c16a739b7de10a606a23b8883aa76b7d107b4af9e9d9c66aaa255fd01fac"
      }
    },
    "daoyuan.worldbook.人物详情_绯萝": {
      "sourceBinding": {
        "contentHash": "sha256:5a7cf5fb2a942d7c19fc5f181e5656f3992b83bf6bb3e6d871cad4fb64130e50"
      }
    },
    "daoyuan.worldbook.人物详情_玄曦": {
      "sourceBinding": {
        "contentHash": "sha256:5f0ac0d9e6ba7c5d697b852412c147ea04ca02b71d585e15b0a082d005d18d45"
      }
    },
    "daoyuan.worldbook.mvu": {
      "sourceBinding": {
        "contentHash": "sha256:57ad87164f02136b66d3c8b9d3d811620952ff1faf4c456ca9032f303493f6ba"
      }
    },
    "daoyuan.worldbook.妖族人物_萝敏": {
      "sourceBinding": {
        "contentHash": "sha256:f45707677b6f73243b1f56fc8cea90276e7682b29748408f6cbdc93db1cddacb",
        "tavernObservableHash": "sha256:2349760d23ec79c8d3fc2d627d9c07c13dc325996397b913b993c30966f11730"
      }
    },
    "daoyuan.worldbook.天道战斗审查": {
      "sourceBinding": {
        "contentHash": "sha256:4d8c497c571aebafb667a13f43d9f38d604fa3905249a649759a90d534b9dd7b",
        "tavernObservableHash": "sha256:0aefd5887dceb1663b2c91d0d321d7222b0d62f8e53101c9a77274335f1a53ab"
      }
    },
    "daoyuan.worldbook.人物详情_尹熙雯": {
      "sourceBinding": {
        "contentHash": "sha256:973bd267882b115fffd98790184a7fa61e765ca0c2107eba36b17fd91438d324",
        "tavernObservableHash": "sha256:6cc030f71b781b8296c1e0714b3caf29a0ea5fb14622754b8b750d503d2addd6"
      }
    },
    "daoyuan.worldbook.人物详情_龙清宛": {
      "sourceBinding": {
        "contentHash": "sha256:ac43e0a41e8404e689d1a6d7fb515e2f6c85cbc583b6494dcd1c40ac3999afaf"
      }
    },
    "daoyuan.worldbook.人物详情_天铭虚": {
      "sourceBinding": {
        "contentHash": "sha256:456bb7fd888c8d9e23d3c7a33ddba554d4ddf149fa6f1c0ae7f45ca48a349b1b",
        "tavernObservableHash": "sha256:46fcf3d811dac6c41c6d2b0dc0575acaf337629bbf8c0724ea11e49a5ce7b952"
      }
    },
    "daoyuan.worldbook.人物详情_文十七": {
      "sourceBinding": {
        "contentHash": "sha256:236afc68b290a1df0989a814779323b5fbbe9199998d03f43b2ae8ecda0abf7c",
        "tavernObservableHash": "sha256:7a6c15e71a66ed79dfa46cc72875b707b21566c9e44ff7c90f8ec92d720541b7"
      }
    },
    "daoyuan.worldbook.玄天界关键人物": {
      "sourceBinding": {
        "contentHash": "sha256:14c534ec0fdf927e2fc534c48feb629c97e792e02ca8aeda128382418d01b3db",
        "tavernObservableHash": "sha256:1f60199e82458e2750b7878461dc0831caefcd22afcc327e6bacad9ca3a0ecf1"
      }
    },
    "daoyuan.worldbook.人物详情_白薇": {
      "sourceBinding": {
        "contentHash": "sha256:25a2883739a620f9efc09051061237270beda55fc9fe40cbf0fc0725594eb0b2"
      }
    },
    "daoyuan.worldbook.人物详情_天妤夫人": {
      "sourceBinding": {
        "contentHash": "sha256:31c9817b8add8511bda2569e51058fbf6fd709e958596b9789423ea660249527"
      }
    },
    "daoyuan.worldbook.人物详情_红绡": {
      "sourceBinding": {
        "contentHash": "sha256:ae222c939c8606a2b7f512981e07635cc56e93a543e4928183aa9006a5d10cb2"
      }
    },
    "daoyuan.worldbook.人物详情_林欣": {
      "sourceBinding": {
        "contentHash": "sha256:b560b9ae0d927215ec49b42b610a9e9f5822a57464490a16aa8248d2c74192db"
      }
    },
    "daoyuan.worldbook.人物详细_萧婉儿": {
      "sourceBinding": {
        "contentHash": "sha256:1accd37d9a4886598bd32adb41418700ec00cd968432293f982cb95945e3044f"
      }
    },
    "daoyuan.worldbook.人物详情_青练": {
      "sourceBinding": {
        "contentHash": "sha256:67fb68a4c496aac79c4b7c5b46e9a11bf0f50fae23cfd148b0d9ff005023efe7",
        "tavernObservableHash": "sha256:ce177e8d1e1b3f2d223ea25a6b2bda5e9cad4f0fd509fbeadb48c7264847e055"
      }
    },
    "daoyuan.worldbook.妖族人物_敖凌霜": {
      "sourceBinding": {
        "contentHash": "sha256:2509f0e04f95aed71f24ea43d89f443eec63907c2e1608188d4e30706171e3e1"
      }
    },
    "daoyuan.regex.不发送_界面占位符": {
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
    "daoyuan.regex.mvu_statusbar": {
      "sourceBinding": {
        "sourceId": "50986036-4b8f-4013-87e9-32b146e8119e",
        "contentHash": "sha256:7d225f917bdce0b2a75526914eec7db97a4f27f3e866c47940e506d0fa7a7ad2",
        "tavernObservableHash": "sha256:ba4af261016f64911af9d526c7a58a03e6b93b429e357ca7a2d8122b3331a4e1"
      }
    },
    "daoyuan.regex.天道战斗判定": {
      "sourceBinding": {
        "sourceId": "059138c3-d685-429b-9328-75f360d9f782",
        "contentHash": "sha256:58f99c7179e6041334b7924f0d9874a3670332564c12e3adae10da67d024c665",
        "tavernObservableHash": "sha256:c69120dc0d8600998071a881de3cc985168f5695cdab675d6c24300efb2927c0"
      }
    },
    "daoyuan.regex.行动选项_修复版": {
      "sourceBinding": {
        "contentHash": "sha256:75bdf3fe517054aed9586239f42de127b8d2ed1c0b28c573235a91cb98722f38",
        "tavernObservableHash": "sha256:50a63eefee8c1f67543ac38e09de55823a0df3d9ce0d50c5c4cefb27316e4600"
      }
    },
    "daoyuan.regex.玄天界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>"
      }
    },
    "daoyuan.regex.玄天界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>"
      }
    },
    "daoyuan.regex.仙界低阶随机npc注入": {
      "sourceBinding": {
        "contentHash": "sha256:276b834407b5a07b98b03eec14e1badf77c32f0a578b835d5c1560c922976958",
        "tavernObservableHash": "sha256:4d673886462b675f5a5519fa465c0149b6870ef773dde2d242c29b70e43e4913"
      },
      "tavernRegex": {
        "findRegex": "\\[RANDOM_FAIRY_LOW\\]"
      }
    },
    "daoyuan.regex.仙界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>"
      }
    },
    "daoyuan.regex.仙界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入1": {
      "sourceBinding": {
        "contentHash": "sha256:986e7a6be66142ecb1b6ae5b0042cc8e672456196e82ec62596f5271eec4715e",
        "tavernObservableHash": "sha256:96cebc6a572ec8684230c981cca17f40ae8a364c5325ef822fdf7dd402d33de3"
      },
      "tavernRegex": {
        "replaceString": "{{random:瑶汐,林雪,苏沐雪,小D,白薇,苏清雪,叶冰,陆雪琪,云舒窈,般若,紫薇,大衍,曦和,许千寻,嫣雨烟,绯月,秦心,秦浅月,幽梦,天妤,红绡,林欣,璃宫花火,幽悦,凌月,晚絮,星宿,凤灵儿,公孙清,万璇玑,小翠,乔梦玉,黑姬结灯,玄璃,林寒绾,朱离,小显示,叶焚渊,江楚楚,叶清,韩月灵,林妙音,慕清弦,九歌,白疏影,欧阳灵,海伊,银月,南宫婉,红蝶,温月清,红莲,宫银叶,侯小妹,温小暖,苏灿灿,灵玥,阴丽华,冰凤,姬紫月,苏媚,萧婉儿,商心慈,苏千媚,苏琉璃,袁琪,孔灵月,蛛心儿,敖凌霜,银黎,青练,青衣,柳青螭,柳舞蝶,长孙镜华,白祈昼,金玉满,姜梦,林素铃,桃幽,颜小落,桃夭诺,百铃,卡斯蒂利亚·哈布斯堡,云初未来,苏清漪,君姝,樊月汐,李溯,姬觅弥,李铭,魏喑,白倾颜,代安池,绯萝,月珑,辛绫,幽姬,霜甄,蜃娆,烬璃,玄曦,顾清清,萝敏,檀虹羽,尹熙雯,岚清影,艾瑟莉雅,谭茜,残无心,毋忘,祈,龙清宛,苏半夏,洛挽心,叶云娇,夜魅魇,古娜扎,苏灵素,白玖,白噗噜,天铭虚,文十七}}"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入2": {
      "sourceBinding": {
        "contentHash": "sha256:72ae66b761021d31039d75139bbf5f064cccac2a723a85ffa607b3adba76b1f2",
        "tavernObservableHash": "sha256:2bc86e423167aa25e3f0034520418bbdd432c55d13fbad01cc5049339f2c5d82"
      },
      "tavernRegex": {
        "replaceString": "{{random:瑶汐,林雪,苏沐雪,小D,白薇,苏清雪,叶冰,陆雪琪,云舒窈,般若,紫薇,大衍,曦和,许千寻,嫣雨烟,绯月,秦心,秦浅月,幽梦,天妤,红绡,林欣,璃宫花火,幽悦,凌月,晚絮,星宿,凤灵儿,公孙清,万璇玑,小翠,乔梦玉,黑姬结灯,玄璃,林寒绾,朱离,小显示,叶焚渊,江楚楚,叶清,韩月灵,林妙音,慕清弦,九歌,白疏影,欧阳灵,海伊,银月,南宫婉,红蝶,温月清,红莲,宫银叶,侯小妹,温小暖,苏灿灿,灵玥,阴丽华,冰凤,姬紫月,苏媚,萧婉儿,商心慈,苏千媚,苏琉璃,袁琪,孔灵月,蛛心儿,敖凌霜,银黎,青练,青衣,柳青螭,柳舞蝶,长孙镜华,白祈昼,金玉满,姜梦,林素铃,桃幽,颜小落,桃夭诺,百铃,卡斯蒂利亚·哈布斯堡,云初未来,苏清漪,君姝,樊月汐,李溯,姬觅弥,李铭,魏喑,白倾颜,代安池,绯萝,月珑,辛绫,幽姬,霜甄,蜃娆,烬璃,玄曦,顾清清,萝敏,檀虹羽,尹熙雯,岚清影,艾瑟莉雅,谭茜,残无心,毋忘,祈,龙清宛,苏半夏,洛挽心,叶云娇,夜魅魇,古娜扎,苏灵素,白玖,白噗噜,天铭虚,文十七}}"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.5', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>"
      }
    },
    "daoyuan.script.mvu": {
      "sourceBinding": {
        "contentHash": "sha256:6b5ec06a8700c2d45c545855638b08c6c7b477e05de764b45e68c69f332828c3"
      }
    },
    "daoyuan.script.mvu_compression": {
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
    "daoyuan.script.phone": {
      "sourceBinding": {
        "sourceId": "1703ab5a-f922-4f05-a692-02a1e6bd521e",
        "sourceName": "道渊小手机",
        "contentHash": "sha256:fabbe1e19b033396c771279d66cd8e09f03030bc2b821944093441674b5e047b"
      }
    }
  }
});

export default manifest;

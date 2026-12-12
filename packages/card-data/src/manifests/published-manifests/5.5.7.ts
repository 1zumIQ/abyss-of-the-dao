/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
import base from './5.5.6';
import { applyManifestDelta } from './_delta';

const manifest: unknown = applyManifestDelta(base, {
  "coreVersion": "5.5.7",
  "source": {
    "formalName": "《道渊》v5.5.7",
    "contentHash": "sha256:31541c55941eed7148a8299fd40a3cf6db682b28457aabf89f42ca852b0835f4"
  },
  "entries": {
    "daoyuan.worldbook.mvu_update": {
      "sourceBinding": {
        "contentHash": "sha256:95d6d95b501c72e048fc990f7388263030e6c450ba060b2f2486ae25b2c71b4b",
        "tavernObservableHash": "sha256:7acdeff62d247c6caa2e6f4a141e85d9a7614873e658821c68b8d11877a8c8ec"
      }
    },
    "daoyuan.regex.玄天界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>"
      }
    },
    "daoyuan.regex.玄天界高阶随机npc注入": {
      "sourceBinding": {
        "contentHash": "sha256:3437f03f5f6ba2e3057cda2f3f8c5ecf9ba053f9826889e7b278c20d5b2cbaef",
        "tavernObservableHash": "sha256:2e19c5439a7e36347d4d89ae54be38226b5eed7a8867df9e1f7ee10d68c58ce7"
      },
      "tavernRegex": {
        "replaceString": "<%= (() => {\n  const names = [\n    '灵玥','温月清','温小暖','慕清弦','苏灿灿','苏辰','龙傲飞','萧婉儿','苏媚','韩立',\n    '南宫婉','银月','白小纯','侯小妹','宋文','古月方源','石昊','商心慈','王林','红蝶',\n    '宫银叶','红莲','公孙清','长孙镜华','晏青','欧阳灵','柳舞蝶','海伊','小翠','代安池',\n    '苏慕渊','燕重微','李溯','百铃','姬觅弥','林素铃','李铭','魏喑','唐弎','苏清漪',\n    '萧衍','萝敏','尹熙雯','岚德','艾瑟莉雅','谭茜','残无心','毋忘','龙清宛','苏半夏',\n    '洛挽心','叶云娇','夜魅魇','古娜扎','苏灵素','白玖','白噗噜','天铭虚','文十七',\n\n    '瑶汐','林雪','苏沐雪','白薇','苏清雪','玄虚','陆雪琪','慧空','般若','希夷',\n    '紫薇','炎帝','曦和','许千寻','绯月','秦心','秦浅月','幽梦','天妤','红绡',\n    '幽悦','凌月','星宿','凤灵儿','万金柝','万璇玑','乔梦玉','元容','黑姬结灯','玄璃',\n    '阳宇','林寒绾','朱离','小显示','叶焚渊','江楚楚','韩月灵','姬昊天','阴丽华','冰凤',\n    '姬紫月','苏千媚','青衣','樊月汐','卡斯蒂利亚·哈布斯堡','君姝','桃幽','颜小落','桃夭诺','姜梦',\n    '云初未来','白倾颜','小D','叶冰','云舒窈','广慧','大衍','烈阳','玄清','嫣雨烟',\n    '构军','噬魂','林欣','璃宫花火','阴罗','晚絮','金玉满','侯景','白祈昼','李牧',\n    '秦无夜','叶清','林妙音','九歌','白疏影','苏琉璃','袁琪','孔灵月','蛛心儿','敖凌霜',\n    '银黎','青练','柳青螭','辟易川','顾清清','袁战天','玄曦','岚清影','祈','檀虹羽'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = `random_npc_${Date.now()}_${Math.random()}`;\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: true });\n\n  return name;\n})() %>"
      }
    },
    "daoyuan.regex.玄天界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>"
      }
    },
    "daoyuan.regex.仙界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>"
      }
    },
    "daoyuan.regex.仙界高阶随机npc注入": {
      "sourceBinding": {
        "contentHash": "sha256:c0be0e3e6f4e0fb7186bfeeeba861b2c714246abb937f9bd60424ce6074461ff",
        "tavernObservableHash": "sha256:95f0ed451a71531f56d0e2611f6c8a95bdb501d4e39a49a32ef8c43422b2e0c2"
      },
      "tavernRegex": {
        "replaceString": "<%= (() => {\n  const names = [\n    '柳依依','上官玥','苏清禾','云糯糯','萧玉寒','桃夭夭','苏珞刹',\n    '冥霜儿','楚玉璃','璃杏','杜月菲','萌梦','秦汐雅','叶婷',\n    '玖柒','南可熙','李未晞','舞弦琴','慕欣心','楚星绾','顾长枫',\n    '林若悠','苏绾影','凌阮阮','叶倾心','汐怡','顾幽梵','霖仙怡',\n    '白玖璃','青木璇','慕容无尘','慕容初袖','慕容落羽','钰仙儿',\n    '青渝','齐天麟','风梧音','凌天辰','凌紫嫣','檀虹羽'\n  ];\n\n  const name = names[Math.floor(Math.random() * names.length)];\n  const id = `random_npc2_high_${Date.now()}_${Math.random()}`;\n\n  window.parent.TavernHelper.injectPrompts([{\n    id,\n    position: 'none',\n    depth: 0,\n    role: 'system',\n    content: name,\n    should_scan: true\n  }], { once: true });\n\n  return name;\n})() %>"
      }
    },
    "daoyuan.regex.仙界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.7', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>"
      }
    }
  }
});

export default manifest;

/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
import base from './5.5.2';
import { applyManifestDelta } from './_delta';

const manifest: unknown = applyManifestDelta(base, {
  "coreVersion": "5.5.3",
  "source": {
    "formalName": "《道渊》v5.5.3",
    "contentHash": "sha256:c5957c222036760e940bc20d5eb49eeba27ab3ced6a724dff8873cece9d9e3c8"
  },
  "entries": {
    "daoyuan.worldbook.时间": {
      "sourceBinding": {
        "contentHash": "sha256:4a2a2cb4dd0aebfce253ec377fed4a97d1b347944e5004b5bc1c955f99f25e74",
        "tavernObservableHash": "sha256:cb5fc04d051be6267a3b7088563b286f61c0e718e83d267547251532cb60d6f2"
      }
    },
    "daoyuan.worldbook.mvu_update": {
      "sourceBinding": {
        "contentHash": "sha256:9f27a90382035b4709fd2f00178a7f20665ac5f64e6c2e633c8eb409c25d0802",
        "tavernObservableHash": "sha256:d04b7a389b2060623bd5c6c29b654bad80ac7afe6944b4bf56671da0966b1713"
      }
    },
    "daoyuan.worldbook.天道战斗审查": {
      "sourceBinding": {
        "contentHash": "sha256:a8cc0887c5eb80325bf3582e8e7ebfa8205e7b56867ae99ba5ce5a06373c5743",
        "tavernObservableHash": "sha256:5b8969345f60be9164e9255cc8659f2a1f5c75e3c8558aab83eb6258fbc538bc"
      }
    },
    "daoyuan.worldbook.人物详情_尹熙雯": {
      "sourceBinding": {
        "contentHash": "sha256:dea6ae4f0c06548a46f4fbfa8d470f364eb79584d1264229514fee867607cdb4",
        "tavernObservableHash": "sha256:fa67fbcdc2affb64c1ce25e1adc080a332e11d0fe7e0aa2a67e1b1f8f1774543"
      }
    },
    "daoyuan.worldbook.人物详情_天铭虚": {
      "sourceBinding": {
        "contentHash": "sha256:7a878a37c0b4156e7133083c8752eb7039f5e0c370547fbcd9d3ed9f28fe6daf",
        "tavernObservableHash": "sha256:a77e06a25f441d57d168bc8764579ef4b18cbbc64afcd4688f85f06ecb84d954"
      }
    },
    "daoyuan.regex.玄天界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>"
      }
    },
    "daoyuan.regex.玄天界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>"
      }
    },
    "daoyuan.regex.仙界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>"
      }
    },
    "daoyuan.regex.仙界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.3', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>"
      }
    }
  }
});

export default manifest;

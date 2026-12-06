/* This file is generated from reviewed built-in identity facts and source.json. */
/* Run the card-data CardManifest generator; do not edit this projection. */
import base from './5.5.1';
import { applyManifestDelta } from './_delta';

const manifest: unknown = applyManifestDelta(base, {
  "coreVersion": "5.5.2",
  "source": {
    "formalName": "《道渊》v5.5.2",
    "contentHash": "sha256:8623c75bb648ec851e459c1fd4ff912c09e50dc53904469a663a35f59c0d922a"
  },
  "entries": {
    "daoyuan.worldbook.玄天界宗门体系": {
      "sourceBinding": {
        "contentHash": "sha256:94790c8d510e0fd79b6ee05e56e4a1a643d10a179d69db6b05fafc7995f658ec"
      }
    },
    "daoyuan.worldbook.势力详情_蜀山剑门": {
      "sourceBinding": {
        "contentHash": "sha256:d01a39b29a5e9d54981c42feab37a60afc3d1b557fbf27bddbea074ba8030863"
      }
    },
    "daoyuan.worldbook.天道战斗审查": {
      "sourceBinding": {
        "contentHash": "sha256:03623ffffc9aea4f50de6eee005524c76a3e2e144a9d469fd4751944f4c25f4d",
        "tavernObservableHash": "sha256:5d95d423f96b91d916a1717bb00a3e9105881dd8264718e0d4f0830143bb7a2b"
      }
    },
    "daoyuan.worldbook.人物详情_白薇": {
      "sourceBinding": {
        "contentHash": "sha256:3a865f28e79a9fa8263ae593e6c807c4e64ac2942f765d07c509a7febc27a490",
        "tavernObservableHash": "sha256:a007a38ee82fb27a976656b0acfc7d4660d21f86be14b6cf9287fd9e2004f898"
      }
    },
    "daoyuan.regex.玄天界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[0] ?? '[RANDOM_NPC]' %>"
      }
    },
    "daoyuan.regex.玄天界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[1] ?? '[RANDOM_NPC_HIGH]' %>"
      }
    },
    "daoyuan.regex.仙界低阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[2] ?? '[RANDOM_FAIRY_LOW]' %>"
      }
    },
    "daoyuan.regex.仙界高阶随机npc注入.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[3] ?? '[RANDOM_FAIRY_HIGH]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[4] ?? '[RANDOM_BEAUTY]' %>"
      }
    },
    "daoyuan.regex.玄天界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[5] ?? '[RANDOM_JUESE]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入1.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[6] ?? '[RANDOM_XUAN]' %>"
      }
    },
    "daoyuan.regex.仙界绝色榜人物注入2.workshop": {
      "tavernRegex": {
        "replaceString": "<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ coreVersion: '5.5.2', chatId, turn: lastMessageId }))?.[7] ?? '[RANDOM_XIAN]' %>"
      }
    }
  }
});

export default manifest;

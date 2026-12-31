import { cardManifestSchemaVersionOf } from './build/reviewed-source-plan';
import fs from 'node:fs';

import { beforeAll, describe, expect, it } from 'vitest';
import * as z from 'zod';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { decodeSourceBookEntries } from '@daoyuan/data/source-json';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { loadPublishedCardManifestSnapshot } from '@daoyuan/card-data/manifests';

import { cardSourceJsonSchema } from './build/source-builder';
import {
  regexFromString,
  renderPromptTemplate,
  runRegexScript,
} from './build/testing/prompt-template-host';

const { coreVersions, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
const NAMES = ['槽位一', '槽位二', '槽位三', '槽位四', '槽位五', '槽位六', '槽位七', '槽位八'];
const PLACEHOLDER = /\[RANDOM_[A-Z_]+\]/gu;

type PromptWindow = Readonly<{
  parent: Readonly<{ __DaoyuanWorkshopRuntime__?: unknown }>;
}>;

const installedRuntime: PromptWindow = {
  parent: {
    __DaoyuanWorkshopRuntime__: {
      characters: { randLegacy: async () => NAMES },
    },
  },
};
const absentRuntime: PromptWindow = { parent: {} };

async function loadGeneratedScripts(coreVersion: string) {
  const { manifest } = await loadPublishedCardManifestSnapshot(coreVersion);
  const byId = new Map(manifest.entries.map((entry) => [entry.entryId, entry] as const));
  return members.map((member) => {
    const entry = byId.get(member.generatedEntryId);
    if (entry?.kind !== 'regex' || entry.provenance !== 'build-generated') {
      throw new Error(`Missing generated character-pool Regex for ${member.slot}`);
    }
    return entry.tavernRegex;
  });
}

function loadPlaceholderEntries(source: unknown) {
  return decodeSourceBookEntries(source).flatMap((entry) => {
    const content = entry.content ?? '';
    const placeholders = content.match(PLACEHOLDER) ?? [];
    return placeholders.length === 0
      ? []
      : [{ id: entry.id, content, placeholders }];
  });
}

describe('SillyTavern find-expression semantics', () => {
  it('reads a find expression without its opening slash as literal pattern text', () => {
    const missingSlash = regexFromString('\\[RANDOM_FAIRY_LOW\\]/g');

    expect('[RANDOM_FAIRY_LOW]'.replace(missingSlash!, 'x')).toBe('[RANDOM_FAIRY_LOW]');
    expect('[RANDOM_FAIRY_LOW]/g'.replace(missingSlash!, 'x')).toBe('x');
  });

  it('replaces only the first match unless the expression is global', () => {
    const text = '[RANDOM_NPC] and [RANDOM_NPC]';

    expect(runRegexScript({ findRegex: '\\[RANDOM_NPC\\]', replaceString: 'x' }, text))
      .toBe('x and [RANDOM_NPC]');
    expect(runRegexScript({ findRegex: '/\\[RANDOM_NPC\\]/g', replaceString: 'x' }, text))
      .toBe('x and x');
  });
});

describe.each(coreVersions.filter(version => cardManifestSchemaVersionOf(version) === 1))('generated character-pool Regex for core %s', (coreVersion) => {
  // Decoded once when the block runs, not while Vitest collects every block.
  let source: unknown;
  let entries: ReturnType<typeof loadPlaceholderEntries>;
  beforeAll(() => {
    source = JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')) as unknown;
    entries = loadPlaceholderEntries(source);
  });

  it('covers entries that repeat a placeholder', () => {
    expect(entries.some(({ placeholders }) => (
      new Set(placeholders).size < placeholders.length
    ))).toBe(true);
  });

  it('uses a replacement the host passes through unchanged', async () => {
    for (const { replaceString } of await loadGeneratedScripts(coreVersion)) {
      // The host expands $n groups and {{macros}} in a replacement before Prompt Template runs.
      expect(replaceString).not.toMatch(/\$|\{\{/u);
    }
  });

  it('replaces every placeholder occurrence with the slot name', async () => {
    const scripts = await loadGeneratedScripts(coreVersion);

    for (const { id, content } of entries) {
      const substituted = scripts.reduce(
        (text, script) => runRegexScript(script, text),
        content,
      );
      const rendered = await renderPromptTemplate(substituted, {
        window: installedRuntime,
        chatId: 'chat-1',
        lastMessageId: 7,
      });
      const expected = members.reduce(
        (text, { slot }, index) => text.replaceAll(`[${slot}]`, NAMES[index]!),
        content,
      );

      expect(rendered, `entry ${id}`).toBe(expected);
      expect(rendered.match(PLACEHOLDER), `entry ${id}`).toBeNull();
    }
  });

  it('keeps the entry text with its placeholders while the Runtime is absent', async () => {
    const scripts = await loadGeneratedScripts(coreVersion);

    for (const { id, content } of entries) {
      const substituted = scripts.reduce(
        (text, script) => runRegexScript(script, text),
        content,
      );

      await expect(renderPromptTemplate(substituted, {
        window: absentRuntime,
        chatId: 'chat-1',
        lastMessageId: 7,
      }), `entry ${id}`).resolves.toBe(content);
    }
  });

  it('preserves the authored source Regex match scope', async () => {
    const [npc] = members;
    const { manifest } = await loadPublishedCardManifestSnapshot(coreVersion);
    const publishedNpc = manifest.entries.find(({ entryId }) => entryId === npc.sourceEntryId);
    if (publishedNpc?.kind !== 'regex' || publishedNpc.provenance !== 'source-backed' || !publishedNpc.tavernRegex) {
      throw new Error(`Missing source character-pool Regex for ${npc.slot}`);
    }
    const authoredNpc = cardSourceJsonSchema.parse(source).data.extensions.regex_scripts
      .find(({ id }) => id === publishedNpc.sourceBinding.sourceId);
    const { findRegex } = z.object({ findRegex: z.string() }).parse(authoredNpc);
    const prompt = `[${npc.slot}] and [${npc.slot}]`;
    const replaceString = 'matched name';

    expect(runRegexScript({ findRegex: publishedNpc.tavernRegex.findRegex, replaceString }, prompt))
      .toBe(runRegexScript({ findRegex, replaceString }, prompt));
  });
});

import fs from 'node:fs';

import { describe, expect, it } from 'vitest';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { decodeSourceBookEntries } from '@daoyuan/data/source-json';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { loadPublishedCardManifestSnapshot } from '@daoyuan/card-data/manifests';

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

async function loadScripts(coreVersion: string, provenance: 'build-generated' | 'source-backed') {
  const { manifest } = await loadPublishedCardManifestSnapshot(coreVersion);
  const byId = new Map(manifest.entries.map((entry) => [entry.entryId, entry] as const));
  return members.map((member) => {
    const entry = byId.get(
      provenance === 'build-generated' ? member.generatedEntryId : member.sourceEntryId,
    );
    if (entry?.kind !== 'regex' || entry.provenance !== provenance || !entry.tavernRegex) {
      throw new Error(`Missing ${provenance} character-pool Regex for ${member.slot}`);
    }
    return entry.tavernRegex;
  });
}

function loadPlaceholderEntries(coreVersion: string) {
  return decodeSourceBookEntries(
    JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')) as unknown,
  ).flatMap((entry) => {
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

describe.each(coreVersions)('generated character-pool Regex for core %s', (coreVersion) => {
  const entries = loadPlaceholderEntries(coreVersion);

  it('covers entries that repeat a placeholder', () => {
    expect(entries.some(({ placeholders }) => (
      new Set(placeholders).size < placeholders.length
    ))).toBe(true);
  });

  it('uses a replacement the host passes through unchanged', async () => {
    for (const { replaceString } of await loadScripts(coreVersion, 'build-generated')) {
      // The host expands $n groups and {{macros}} in a replacement before Prompt Template runs.
      expect(replaceString).not.toMatch(/\$|\{\{/u);
    }
  });

  it('replaces every placeholder occurrence with the slot name', async () => {
    const scripts = await loadScripts(coreVersion, 'build-generated');

    for (const { id, content, placeholders } of entries) {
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
      expect(placeholders.length).toBeGreaterThan(0);
    }
  });

  it('keeps the entry text with its placeholders while the Runtime is absent', async () => {
    const scripts = await loadScripts(coreVersion, 'build-generated');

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

  it('finds every placeholder where the authored source Regex leaves some behind', async () => {
    const [sourceNpc] = await loadScripts(coreVersion, 'source-backed');
    const repeated = entries.find(({ placeholders }) => (
      placeholders.filter((placeholder) => placeholder === '[RANDOM_NPC]').length > 1
    ));

    expect(sourceNpc).toBeDefined();
    expect(repeated).toBeDefined();
    const sourceResult = runRegexScript(sourceNpc!, repeated!.content);
    expect(sourceResult.match(/\[RANDOM_NPC\]/gu)).toHaveLength(1);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
import { getApplauseCharacterById } from '@daoyuan/content/character/registry';
import { characterPoolCandidates } from '@daoyuan/domain/tavern/character-pool';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { decodeSourceBookEntries } from '@daoyuan/data/source-json';
import { evaluateWorkshopEntryPatch, workshopTextBody } from '@daoyuan/domain/entry-patch';
import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { deriveRegisteredCardSourceOriginals } from '@daoyuan/card-data/source-originals';
import { renderPromptTemplate } from './build/testing/prompt-template-host';
import { builtinDlcs, compileDirectory, directoryChanged, directoryRowIssues } from '@daoyuan/card-data/bundles';

const version = '5.7.0';
const source: unknown = JSON.parse(readFileSync(catalogDataCardSourcePath(version), 'utf8'));
const entries = decodeSourceBookEntries(source);
const body = (uid: number) => entries.find(entry => entry.id === uid)!.content!;
const factions = compileDirectory('factions', body(24))!;
const immortalCharacters = compileDirectory('immortalCharacters', body(5))!;
const characters = compileDirectory('characters', body(36))!;

describe('5.7.0 Workshop Injection', () => {
  it('filters the faction bundles across every install and entry combination', () => {
    // Independent source coordinates, including the shared commerce heading.
    const factionRows = new Map([[5, 273], [6, 274], [7, 238], [13, 302]]);
    const characterRows = new Map([
      [46, 293], [47, 294], [48, 295], [75, 232], [76, 236], [77, 237],
      [82, 278], [83, 279], [84, 277], [87, 276], [88, 288], [89, 341],
    ]);
    const headings = new Map([
      [45, [293, 294, 295]], [74, [232, 236, 237]],
      [79, [278, 279, 277, 276, 288, 341]], [81, [278, 279, 277]], [86, [276, 288, 341]],
    ]);
    const lines = [body(24).split('\n'), body(36).split('\n')] as const;
    const uids = [...factionRows.values(), ...characterRows.values()];
    const owners = builtinDlcs.filter(bundle => bundle.uids.some(uid => uids.includes(uid)));
    const all = builtinDlcs.flatMap(bundle => bundle.uids);
    const otherUids = all.filter(uid => !uids.includes(uid));
    for (let mask = 0; mask < 2 ** owners.length; mask++) {
      const removed = owners.filter((_, i) => !(mask & (1 << i)));
      const installed = new Set(builtinDlcs.filter(bundle => !removed.includes(bundle)).map(b => b.packageId));
      const absent = new Set(removed.flatMap(bundle => bundle.uids));
      for (let bits = 0; bits < 2 ** uids.length; bits++) {
        const active = new Set([...otherUids, ...uids.filter((_, i) => bits & (1 << i))]);
        const changed = directoryChanged(version, installed, active);
        for (const uid of absent) active.delete(uid);
        if (changed !== (active.size !== all.length)) throw new Error('Incorrect injection plan');
        const actualFactions = factions(active);
        const actualCharacters = characters(active);
        const expectedFactions = lines[0].filter((_, i) => !factionRows.has(i) || active.has(factionRows.get(i)!)).join('\n');
        const expectedCharacters = lines[1].filter((_, i) => headings.get(i)?.some(uid => active.has(uid))
          ?? (!characterRows.has(i) || active.has(characterRows.get(i)!))).join('\n');
        if (actualFactions !== expectedFactions || actualCharacters !== expectedCharacters) {
          throw new Error('Unexpected directory for owners ' + mask + ' and switches ' + bits);
        }
      }
    }
  }, 60000);

  it('accepts spacing edits after a role without matching a different name with the same suffix', () => {
    const edited = body(36).replace('长老· 颜小落', '长老·  \t颜小落') + '\n- 林颜小落：Local addition';
    const render = compileDirectory('characters', edited)!;
    expect(render(new Set([294]))).toContain('长老·  \t颜小落');
    expect(render(new Set())).not.toContain('长老·  \t颜小落');
    expect(render(new Set())).toContain('- 林颜小落：Local addition');
  });

  it.each(['\r\n', '\r', '\u2028', '\u2029'])('preserves mixed %j line breaks and local text when filtering', separator => {
    const lines = body(36).split('\n');
    const all = new Set(builtinDlcs.flatMap(bundle => bundle.uids));
    // The original character at line 47 is UID 293.
    lines[46] = '\u200b\t' + lines[46]!;
    const edited = '\nLocal note\n' + lines.join(separator) + '\r\nEnd';
    const render = compileDirectory('characters', edited)!;
    expect(render(all)).toBe(edited);
    all.delete(293);
    expect(render(all)).toBe(edited.replace(lines[46]! + separator, ''));
  });

  it('names each missing or repeated row with its lines and refuses to filter', () => {
    const lines = body(36).split('\n');
    // Independent source coordinates: 小D on line 9 and 姜梦 on line 15.
    const edited = [...lines.filter((_, index) => index !== 8), lines[14]!].join('\n');
    expect(directoryRowIssues('characters', edited)).toEqual([
      { name: '小D', lines: [] },
      { name: '姜梦', lines: [14, lines.length] },
    ]);
    expect(compileDirectory('characters', edited)).toBeNull();
  });

  it('filters individual character rows across realms without rewriting other entries', () => {
    const all = builtinDlcs.flatMap(bundle => bundle.uids);
    const installed = new Set(builtinDlcs.map(bundle => bundle.packageId));
    const rows = (text: string) => text.split('\n').filter(line => line.trimStart().startsWith('-'));
    for (const uid of all) {
      const name = getApplauseCharacterById(uid)?.name;
      if (!name) continue;
      const active = new Set(all);
      active.delete(uid);
      let listed = false;
      for (const [original, rendered] of [[body(36), characters(active)], [body(5), immortalCharacters(active)]] as const) {
        const lines = rows(original);
        const expected = lines.filter(line => !line.split(/[（(:：]/u)[0]!.trimEnd().endsWith(name));
        listed ||= expected.length !== lines.length;
        expect(rows(rendered), name).toEqual(expected);
      }
      expect(directoryChanged(version, installed, active), name).toBe(listed);
    }
  });

  it('preserves cross-references and unowned content when a section loses its last member', () => {
    const all = builtinDlcs.flatMap(bundle => bundle.uids);
    const installed = new Set(builtinDlcs.map(bundle => bundle.packageId));
    const active = new Set(all.filter(uid => uid !== 250));
    expect(directoryChanged(version, installed, active)).toBe(false);
    expect(factions(active)).toBe(body(24));
    active.delete(305);
    expect(characters(active)).not.toContain('## 戮血门');
    const edited = body(36).replace('## 戮血门', '## 戮血门\n- Local addition');
    expect(compileDirectory('characters', edited)!(active)).toContain('## 戮血门\n- Local addition');
  });

  it('retains the original slot memberships across all bundle selections', () => {
    const pools = getWorkshopLegacyCharacterPools(version)!;
    for (let mask = 0; mask < 2 ** builtinDlcs.length; mask++) {
      const disabled = builtinDlcs.filter((_, i) => !(mask & (1 << i)));
      const missingIds = new Set(disabled.flatMap(bundle => bundle.uids));
      const missingNames = new Set([...missingIds].map(uid => getApplauseCharacterById(uid)?.name));
      const builtins = new Map(entries.flatMap(({ id }) => id !== undefined && !missingIds.has(id) ? [[id, {}] as const] : []));
      expect(characterPoolCandidates(pools, builtins, [])).toEqual(
        pools.map(slot => [...new Set(slot.filter(name => !missingNames.has(name)))].sort()),
      );
    }
  });

  it.each([93, 155])('executes UID %i and preserves other reads, fallback and empty results', async uid => {
    const core = await loadPublishedCardCoreSnapshot(version);
    const release = buildWorkshopCharacterPoolDlcRelease(version);
    const entryId = core.card.entries.find(({ sourceBinding }) =>
      sourceBinding.sourceType === 'worldbook' && sourceBinding.sourceId === uid)!.entryId;
    const edit = release.entries.find(entry => entry.target.entryId === entryId);
    if (edit?.type !== 'worldbook') throw new Error('Missing controller patch');
    const original = deriveRegisteredCardSourceOriginals(core, source).original(edit.target.entryId);
    if (original?.status !== 'available') throw new Error('Missing controller original');
    const evaluation = evaluateWorkshopEntryPatch({
      original: original.content, textPatch: edit.textPatch, authoringVersion: version,
      identityPointers: workshopEntryIdentityPointers('worldbook'),
      contentSchema: workshopPatchedEntryContentSchema('worldbook', 'published'),
    });
    if (!evaluation.ok) throw new Error(JSON.stringify(evaluation.failure));
    const template = workshopTextBody(evaluation.content)!;
    const getwi = (_: unknown, name: string) => '[' + name + ']';
    const standalone = await renderPromptTemplate(body(uid), { getwi });
    const warning = vi.fn();
    expect(await renderPromptTemplate(template, { getwi, window: { parent: { toastr: { warning } } } })).toEqual(standalone);
    expect(warning).toHaveBeenCalled();
    const enabled = new Set([273, 341]);
    const directories = {
      factions: () => factions(enabled), characters: () => characters(enabled),
      immortalCharacters: () => immortalCharacters(enabled),
    };
    const render = (text = template) => renderPromptTemplate(text, { getwi, window: { parent: { __DaoyuanWorkshopRuntime__: { directories } } } });
    if (uid === 155) {
      enabled.add(264);
      enabled.add(335);
      const wrapped = template.replace(' ?? ', ' ??\r\n\t').replace("getwi(null, '仙界关键人物')", 'getwi( null, "仙界关键人物" )');
      const prompt = await render(wrapped);
      expect(prompt).toEqual(standalone.replace('[仙界关键人物]', immortalCharacters(enabled)));
      expect(prompt).toEqual(await render());
      expect(body(5)).toContain('南可熙');
      expect(prompt).not.toContain('南可熙');
      expect(prompt.match(/李未晞/gu)).toHaveLength(1);
      directories.immortalCharacters = () => '';
      expect(await render()).toEqual(standalone.replace('[仙界关键人物]', ''));
      return;
    }
    const expected = standalone.replace('[玄天界主要势力与组织]', factions(enabled));
    expect(await render()).toEqual(expected.replace('[玄天界关键人物]', characters(enabled)));
    directories.characters = () => '';
    expect(await render()).toEqual(expected.replace('[玄天界关键人物]', ''));
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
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
import { bundledReleases, compileDirectory, directoryChanged } from '@daoyuan/card-data/bundles';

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
    const otherUids = bundledReleases.filter(bundle => !bundle.factions.length).flatMap(bundle => bundle.uids);
    const owners = uids.map(uid => bundledReleases.findIndex(bundle => bundle.uids.includes(uid)));
    for (let mask = 0; mask < 8; mask++) {
      const installed = new Set<string>(bundledReleases.filter((bundle, i) => bundle.characters || mask & (1 << i)).map(b => b.packageId));
      for (let bits = 0; bits < 65536; bits++) {
        const switches = new Set(uids.filter((_, i) => bits & (1 << i)));
        const active = new Set(uids.filter((uid, i) => switches.has(uid) && (mask & (1 << owners[i]!))));
        const expected = uids.reduce((value, uid, i) => active.has(uid) ? value | (1 << i) : value, 0);
        if (directoryChanged(version, installed, new Set([...switches, ...otherUids])) !== (expected !== 65535)) throw new Error('Incorrect injection plan');
        for (const uid of otherUids) active.add(uid);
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

  it('retains the original slot memberships across all bundle selections', () => {
    const pools = getWorkshopLegacyCharacterPools(version)!;
    for (let mask = 0; mask < 2 ** bundledReleases.length; mask++) {
      const disabled = bundledReleases.filter((_, i) => !(mask & (1 << i)));
      const missingIds = new Set(disabled.flatMap(bundle => bundle.uids));
      const missingNames = new Set(disabled.flatMap(bundle => bundle.characters
        ? [
          ...Object.keys(bundle.characters),
          ...(bundle.immortalCharacters ? Object.keys(bundle.immortalCharacters) : []),
          ...(bundle.unlisted ? Object.keys(bundle.unlisted) : []),
        ] : bundle.factions.flatMap(faction => Object.keys(faction.characters))));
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
    const render = () => renderPromptTemplate(template, { getwi, window: { parent: { __DaoyuanWorkshopRuntime__: { directories } } } });
    if (uid === 155) {
      expect(await render()).toEqual(standalone.replace('[仙界关键人物]', immortalCharacters(enabled)));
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

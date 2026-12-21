import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { projectWorkshopTavernWorldbookObservableV2, type WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import { projectTavernOriginalToWorkshopEntryContent } from '@daoyuan/rules/tavern-projection';
import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopTavernHostWorldbookEntry } from '../../domain';
import type { WorkshopTavernPinnedCard } from '../bundle-bindings';

import { MaintenanceAdapter, binding, connect, ids, ledger, names } from './__fixtures__/maintenance-host';

const coreVersion = '5.6.0';
const primaryName = 'Alice Book';
const marker = '[MOD][Example][1.0.0][mod:publisher.example#0123456789abcdef][entry]';

function uuid(index: number): string {
  return `0b9cf35f-0a1e-4bb4-9e2d-${index.toString(16).padStart(12, '0')}`;
}

const regexIds = {
  core: uuid(1),
  exclusive: uuid(2),
  shared: uuid(3),
  marker: uuid(4),
  malformedMarker: uuid(5),
  thirdParty: uuid(6),
  lookalike: uuid(7),
  unclaimedMarkerSyntax: uuid(8),
  foreignNamespace: uuid(9),
} as const;
const scriptIds = {
  core: uuid(0x11),
  exclusive: uuid(0x12),
  shared: uuid(0x13),
  thirdParty: uuid(0x14),
  lookalike: uuid(0x15),
} as const;

function regex(id: string, scriptName: string, overrides: Partial<WorkshopTavernObservedRegexV1> = {}): WorkshopTavernObservedRegexV1 {
  return {
    id,
    scriptName,
    enabled: true,
    findRegex: '/\\[STATUS\\]/u',
    replaceString: `${scriptName} output`,
    trimStrings: [],
    source: { userInput: true, aiOutput: true, slashCommand: false, worldInfo: true, reasoning: false },
    destination: { display: true, prompt: true },
    runOnEdit: false,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    ...overrides,
  };
}

function scriptBody(name: string, content = `globalThis.${name.replace(/\W/gu, '')} = true;`) {
  return {
    name,
    enabled: true,
    content,
    info: `${name} info`,
    button: { enabled: true, buttons: [{ name: 'Refresh', visible: true }] },
    data: { layout: { columns: 1 } },
    export_with: { data: true, button: true },
  };
}

function script(id: string, name: string, overrides: Readonly<Record<string, unknown>> = {}) {
  return { type: 'script', id, ...scriptBody(name), ...overrides };
}

/** The card's built-in Worldbook entry as the card ships it, switched off by default. */
const coreEntry: WorkshopTavernHostWorldbookEntry = {
  uid: 7,
  name: 'Xuantian resource',
  enabled: false,
  strategy: { type: 'constant', keys: [], keysSecondary: { logic: 'and_any', keys: [] }, scanDepth: 'same_as_global' },
  position: { type: 'at_depth', role: 'system', depth: 4, order: 100 },
  content: 'original resource',
  probability: 100,
  recursion: { preventIncoming: false, preventOutgoing: false, delayUntil: null },
  effect: { sticky: null, cooldown: null, delay: null },
  group: '',
  groupOverride: false,
  groupWeight: 100,
  useGroupScoring: false,
  outletName: '',
  matchWholeWords: null,
  caseSensitive: null,
  automationId: '',
  matchPersonaDescription: false,
  matchCharacterDescription: false,
  matchCharacterPersonality: false,
  matchCharacterDepthPrompt: false,
  matchScenario: false,
  matchCreatorNotes: false,
  triggers: [],
  ignoreBudget: false,
};
const coreRegex = regex(regexIds.core, 'Status bar core');
const coreScript = scriptBody('Status panel core');

const entryIds = {
  worldbook: 'daoyuan.worldbook.xuantian_resource',
  regex: 'daoyuan.regex.status_bar',
  script: 'daoyuan.script.status_panel',
} as const;

function worldbookOriginal() {
  const { extra: _extra, ...observed } = coreEntry;
  const observable = projectWorkshopTavernWorldbookObservableV2(observed);
  if (observable.kind !== 'worldbook') throw new TypeError('Expected a Worldbook observable');
  return projectTavernOriginalToWorkshopEntryContent({
    kind: 'worldbook',
    observable,
    identity: { id: coreEntry.uid, comment: coreEntry.name, enabled: false, displayName: coreEntry.name },
  });
}

function regexOriginal() {
  const { substituteRegex: _substituteRegex, ...tavernRegex } = coreRegex;
  return projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex });
}

/** The pinned card: its three built-in records with their published originals. */
function pinnedCard(): WorkshopTavernPinnedCard {
  const contentHash = `sha256:${'0'.repeat(64)}`;
  const entries: CardBuiltinEntry[] = [
    {
      entryId: entryIds.worldbook,
      kind: 'worldbook',
      provenance: 'source-backed',
      defaultEnabled: false,
      sourceBinding: { sourceType: 'worldbook', sourceId: coreEntry.uid, sourceName: coreEntry.name, contentHash },
    },
    {
      entryId: entryIds.regex,
      kind: 'regex',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: { sourceType: 'regex', sourceId: coreRegex.id, sourceName: coreRegex.scriptName, contentHash },
    },
    {
      entryId: entryIds.script,
      kind: 'script',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: { sourceType: 'script', sourceId: scriptIds.core, sourceName: coreScript.name, contentHash },
    },
  ];
  return {
    coreVersion,
    entries,
    originals: new Map<string, never>([
      [entryIds.worldbook, worldbookOriginal() as never],
      [entryIds.regex, regexOriginal() as never],
      [entryIds.script, coreScript as never],
    ]),
  };
}

const cardSource = (card: WorkshopTavernPinnedCard | null) => ({ coreCardSource: { resolve: () => Effect.succeed(card) } });

/**
 * Alice's card: its built-in records changed in place by an installation,
 * whose book records an exclusive and a shared Regex and Script. Bob's book
 * records the shared ones. The card also holds a Workshop Regex no Ledger
 * records, and third-party extensions, some named like Workshop's.
 */
function resetHost(): MaintenanceAdapter {
  const adapter = new MaintenanceAdapter();
  adapter.bindings = { primary: primaryName, additional: ['Personal notes', names.a] };
  // Live switches differ from the card defaults; reset keeps them.
  adapter.primaryBooks.set(primaryName, [{ ...coreEntry, enabled: true, content: 'patched resource' }]);
  adapter.books.set(names.a, [
    binding(ids.a, 'alice.png'),
    ledger(ids.a, {
      regexIds: [regexIds.exclusive, regexIds.shared],
      scriptIds: [scriptIds.exclusive, scriptIds.shared],
      replacements: [{
        target: { packageId: 'daoyuan.core', entryId: entryIds.worldbook },
        kind: 'worldbook',
        ownerVersion: coreVersion,
        declarations: [{ packageId: 'mod:publisher.example', version: '1.0.0', entryId: 'patch-0' }],
      }],
    }),
  ]);
  adapter.books.set(names.b, [
    binding(ids.b, 'bob.png'),
    ledger(ids.b, { regexIds: [regexIds.shared], scriptIds: [scriptIds.shared] }),
  ]);
  adapter.cards.set('bob.png', { name: 'Bob', links: [names.b] });
  adapter.regexes = [
    { ...coreRegex, enabled: false, replaceString: 'patched status' },
    regex(regexIds.exclusive, 'Example status'),
    regex(regexIds.shared, marker.replace('[entry]', '[shared]')),
    regex(regexIds.marker, marker),
    regex(regexIds.malformedMarker, '[MOD][Example][not-a-version][mod:publisher.example#zz][entry]'),
    regex(regexIds.thirdParty, 'Status bar'),
    regex(regexIds.lookalike, '[MOD] Status helper'),
    regex(regexIds.unclaimedMarkerSyntax, '[MOD][Example][1.0.0][mod:publisher.example][entry]'),
    regex(regexIds.foreignNamespace, '[LOCAL][Example][1.0.0][local:mine#0123456789abcdef][entry]'),
  ];
  adapter.scripts = [
    script(scriptIds.core, coreScript.name, { enabled: false, content: 'globalThis.patched = true;' }),
    script(scriptIds.exclusive, 'Example panel'),
    script(scriptIds.shared, 'Shared panel'),
    script(scriptIds.thirdParty, 'Status panel'),
    script(scriptIds.lookalike, '[MOD] Status panel'),
  ];
  return adapter;
}

async function cardManifest() {
  return (await loadPublishedCardCoreSnapshot(coreVersion)).published.data;
}

/** Inspects, prepares a reset with `manifest` and returns its preparation and the harness. */
async function prepareReset(
  adapter: MaintenanceAdapter,
  card: WorkshopTavernPinnedCard | null,
  manifest: 'send' | 'omit' = 'send',
) {
  const harness = await connect(adapter, cardSource(card));
  const inspection = await harness.inspect();
  const prepared = await harness.send({
    type: 'prepare-reset',
    actionId: 'action_reset_prepare_0001',
    inspectionId: inspection.inspectionId,
    ...(manifest === 'send' && { cardManifest: await cardManifest() }),
  });
  if (prepared.type !== 'reset-prepared') throw new TypeError(`Expected reset-prepared, got ${JSON.stringify(prepared)}`);
  return { harness, prepared };
}

async function reset(adapter: MaintenanceAdapter, card: WorkshopTavernPinnedCard | null = pinnedCard(), manifest?: 'send' | 'omit') {
  const { harness, prepared } = await prepareReset(adapter, card, manifest);
  const result = await harness.apply(prepared, 'action_reset_apply_0001');
  return { prepared, result };
}

const regexIdsOf = (adapter: MaintenanceAdapter) => adapter.regexes.map(({ id }) => id);
const scriptIdsOf = (adapter: MaintenanceAdapter) => (adapter.scripts ?? []).map((item) => (item as { id: string }).id);
const storedScript = (adapter: MaintenanceAdapter, id: string) => (adapter.scripts ?? []).find((item) => (item as { id: string }).id === id);

describe('current-character reset', () => {
  it('restores core Worldbook, Regex and Script bodies from Card Manifest originals and keeps their live switches', async () => {
    const adapter = resetHost();

    const { result } = await reset(adapter);

    expect(result).toMatchObject({ type: 'maintenance-result' });
    expect(adapter.primaryBooks.get(primaryName)).toMatchObject([{ uid: coreEntry.uid, content: 'original resource', enabled: true }]);
    expect(adapter.regexes.find(({ id }) => id === regexIds.core)).toEqual({ ...coreRegex, enabled: false });
    expect(storedScript(adapter, scriptIds.core)).toEqual({ type: 'script', id: scriptIds.core, ...coreScript, enabled: false });
  });

  it('counts the restores, removals and replacements it prepares', async () => {
    const { prepared } = await prepareReset(resetHost(), pinnedCard());

    expect(prepared.summary).toEqual({
      worldbooks: 1,
      coreWorldbookEntries: 1,
      coreRegexes: 1,
      coreScripts: 1,
      regexes: 3,
      scripts: 1,
      replacements: 1,
      coreRestore: true,
    });
  });

  it('removes every current-character Workshop worldbook and unlinks it', async () => {
    const adapter = resetHost();
    // An unlinked second claimant of Alice is hers too.
    adapter.books.set(names.c, [binding(ids.c, 'alice.png'), ledger(ids.c)]);

    await reset(adapter);

    expect([...adapter.books.keys()]).toEqual([names.b]);
    expect(adapter.bindings).toEqual({ primary: primaryName, additional: ['Personal notes'] });
  });

  it('removes the Regexes and Scripts only its Ledger records, and Regexes under a Workshop marker', async () => {
    const adapter = resetHost();

    await reset(adapter);

    expect(regexIdsOf(adapter)).not.toContain(regexIds.exclusive);
    expect(regexIdsOf(adapter)).not.toContain(regexIds.marker);
    expect(scriptIdsOf(adapter)).not.toContain(scriptIds.exclusive);
  });

  it('deletes a recognized Workshop Regex whose marker has malformed optional segments', async () => {
    const adapter = resetHost();

    await reset(adapter);

    expect(regexIdsOf(adapter)).not.toContain(regexIds.malformedMarker);
  });

  it('preserves third-party Regexes and Scripts, including ones named like Workshop items', async () => {
    const adapter = resetHost();

    await reset(adapter);

    expect(regexIdsOf(adapter)).toEqual(expect.arrayContaining([
      regexIds.thirdParty, regexIds.lookalike, regexIds.unclaimedMarkerSyntax, regexIds.foreignNamespace,
    ]));
    expect(scriptIdsOf(adapter)).toEqual(expect.arrayContaining([scriptIds.thirdParty, scriptIds.lookalike]));
  });

  it('preserves a marker-named Regex and a Script that another card\'s retained installation records', async () => {
    const adapter = resetHost();

    await reset(adapter);

    expect(regexIdsOf(adapter)).toContain(regexIds.shared);
    expect(scriptIdsOf(adapter)).toContain(scriptIds.shared);
  });

  it('keeps another character\'s Workshop worldbook outside the reset set', async () => {
    const adapter = resetHost();

    const { prepared } = await reset(adapter);

    expect(prepared.summary).toMatchObject({ worldbooks: 1 });
    expect(adapter.books.has(names.b)).toBe(true);
    expect(adapter.calls).not.toContain(`delete:${names.b}`);
  });

  it('writes only the card core, its extensions, its links and its books, in order', async () => {
    const adapter = resetHost();

    await reset(adapter);

    // The host offers no chat or variable API; these are every call reset makes.
    expect(adapter.calls).toEqual([`entries:${primaryName}`, 'regexes', 'scripts', 'rebind', `delete:${names.a}`]);
  });

  it.each([
    { name: 'the page sends no Card Manifest', card: pinnedCard(), manifest: 'omit' as const },
    { name: 'the card source cannot pin the Card Manifest', card: null, manifest: 'send' as const },
  ])('continues artifact cleanup without core restore when $name', async ({ card, manifest }) => {
    const adapter = resetHost();

    const { prepared, result } = await reset(adapter, card, manifest);

    expect(prepared.summary).toMatchObject({ coreRestore: false, coreRegexes: 0, worldbooks: 1, regexes: 3 });
    expect(result).toMatchObject({ type: 'maintenance-result' });
    expect(adapter.books.has(names.a)).toBe(false);
    expect(adapter.regexes.find(({ id }) => id === regexIds.core)).toMatchObject({ replaceString: 'patched status' });
  });

  it.each([
    { name: 'missing', controls: () => [binding(ids.a, 'alice.png')] },
    {
      name: 'malformed',
      controls: () => [binding(ids.a, 'alice.png'), { ...ledger(ids.a), extra: { daoyuanWorkshop: { schemaVersion: 99, data: {} } } }],
    },
  ])('continues artifact cleanup when the Ledger is $name', async ({ controls }) => {
    const adapter = resetHost();
    adapter.books.set(names.a, controls() as WorkshopTavernHostWorldbookEntry[]);

    const { prepared, result } = await reset(adapter);

    expect(result).toMatchObject({ type: 'maintenance-result' });
    expect(prepared.summary).toMatchObject({ worldbooks: 1, scripts: 0, replacements: 0 });
    expect(adapter.books.has(names.a)).toBe(false);
    expect(regexIdsOf(adapter)).not.toContain(regexIds.marker);
  });

  it('rejects a final core readback mismatch as a partial failure', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const adapter = resetHost();
    // The host acknowledges each content rewrite but keeps the stored body.
    adapter.keepsContentOnRewrite = true;

    const { result } = await reset(adapter);

    expect(result).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: true,
      diagnostic: { stage: 'apply-final-verification' },
    });
    expect(errors).toHaveBeenCalledOnce();
  });

  it('refuses a Card Manifest that does not decode, before reading or writing', async () => {
    const adapter = resetHost();
    const harness = await connect(adapter, cardSource(pinnedCard()));
    const inspection = await harness.inspect();
    const result = await harness.send({
      type: 'prepare-reset',
      actionId: 'action_reset_prepare_0001',
      inspectionId: inspection.inspectionId,
      cardManifest: { coreVersion: 'not a manifest' },
    });
    expect(result).toMatchObject({ type: 'failure', code: 'input-invalid', partial: false });
    expect(adapter.calls).toEqual([]);
  });

  it('fails stale without writing when the card changes between preparation and apply', async () => {
    const adapter = resetHost();
    const { harness, prepared } = await prepareReset(adapter, pinnedCard());
    adapter.regexes = adapter.regexes.map((item) => (item.id === regexIds.thirdParty ? { ...item, replaceString: 'edited' } : item));

    const result = await harness.apply(prepared, 'action_reset_apply_0001');

    expect(result).toMatchObject({ type: 'failure', code: 'stale', partial: false });
    expect(adapter.calls).toEqual([]);
  });
});

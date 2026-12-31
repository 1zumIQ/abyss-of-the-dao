import { FakeAdapter } from './__fixtures__/fake-adapter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSillyTavernWorkshopAdapter } from '../adapters';
import { createTavernHelperHostFixture } from '../entrypoint/__fixtures__/tavern-helper-host';
import { createWorkshopTavernOwnerBridge } from '../entrypoint/owner-bridge';
import {
  installationId,
  indexSha256,
  packageId,
  upgradedArtifactSha256,
  upgradedReleaseDocumentSha256,
  registrySnapshotTransfer,
  failureReports,
  resetControllerFixtures,
  reportedOperations,
  createHarness,
  frameBase,
  applyOutdated,
  applyPreparedMessage,
  currentPlan,
  artifactTransfer,
  characterPlan,
  capture,
  removalPlan,
  prepare,
  apply,
  managedLedger,
  scriptEntryIds,
  managedScriptIds,
  signedScript,
  scriptPlan,
  scriptHarness,
  storedScripts,
  editCharacterScripts,
} from './__fixtures__/controller';

const managedWorldbookName = `DaoYuan Workshop · ${installationId}`;

/** A native script exactly as Tavern Helper stores it. */
function nativeScript(
  id: string,
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    type: 'script',
    enabled: true,
    name: 'Player notes',
    id,
    content: 'console.info("notes");',
    info: '',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true },
    ...overrides,
  };
}

function signedNativeScript(index: 0 | 1, version: string, id: string, enabled = true) {
  return { type: 'script', id, ...signedScript(index, version), enabled };
}

beforeEach(resetControllerFixtures);

describe('Workshop Tavern controller character scripts', () => {
  const unrelatedId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5e';
  const foldedId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5f';
  const unrelated = nativeScript(unrelatedId, {
    data: { notes: ['keep'] },
    // A field this Helper build does not know; the write keeps it as stored.
    future_field: { keep: true },
  });
  const folder = {
    type: 'folder',
    enabled: true,
    name: 'Tools',
    id: 'folder-tools',
    icon: 'fa-solid fa-folder',
    color: '#e18a24',
    scripts: [nativeScript(foldedId, { name: 'Folded tool' })],
  };
  const unrelatedSettings = { scripts: [unrelated, folder], variables: { affection: 3 } };
  // Helper's own next save stores what its schema keeps.
  const { future_field: _futureField, ...helperSavedUnrelated } = unrelated;

  afterEach(() => { vi.restoreAllMocks(); });

  it('retains valid scripts and applies unrelated content while accounting for one invalid item', async () => {
    const raw = [nativeScript(unrelatedId), nativeScript('broken', { name: 'Broken tool', enabled: 'yes' }), nativeScript(foldedId)];
    const { host, harness } = scriptHarness({ tavernHelper: { scripts: raw } });
    const snapshot = await capture(harness);
    expect(snapshot.coverage.characterScripts).toBe(true);
    expect(snapshot.scripts.map(({ script }) => script.id)).toEqual([unrelatedId, foldedId]);
    expect(snapshot.diagnostics).toContainEqual({ code: 'third-party-scripts-unreadable', position: 2,
      id: 'broken', name: 'Broken tool', enabled: null });
    await apply(harness, characterPlan(snapshot.snapshotId), 'install-with-unparseable-script');
    expect(storedScripts(host)).toEqual(raw);
  });

  it('keeps an unrepresentable ID from breaking a v6 snapshot', async () => {
    const { harness } = scriptHarness({ tavernHelper: { scripts: [
      nativeScript(unrelatedId), nativeScript('bad\ud800'),
    ] } });
    const snapshot = await capture(harness);
    expect(snapshot.scripts.map(({ script }) => script.id)).toEqual([unrelatedId]);
    expect(snapshot.diagnostics).toContainEqual(expect.objectContaining({
      code: 'third-party-scripts-unreadable', position: 2, id: null,
    }));
  });

  it('installs a mixed package, persisting scripts before Helper runs them', async () => {
    const { adapter, host, harness } = scriptHarness({
      tavernHelper: unrelatedSettings,
      globalScripts: [nativeScript(managedScriptIds[0], { name: 'Global helper' })],
    });
    const initial = await capture(harness);
    expect(initial.coverage).toMatchObject({ characterScripts: true, scriptExecution: true });
    expect(initial.environment.scriptExecution).toEqual({ characterEnabled: true });
    expect(initial.scripts).toEqual([
      expect.objectContaining({ managed: null, script: expect.objectContaining({ id: unrelatedId }) }),
    ]);
    const runningAtWrite: unknown[] = [];
    host.server.afterMerge = () => { runningAtWrite.push(host.helper.runningScripts()); };

    const result = await apply(
      harness,
      scriptPlan(initial.snapshotId, [{ index: 0 }, { index: 1, enabled: false }], {
        worldbook: true,
        regex: true,
      }),
      'action_scripts_install_01',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(adapter.calls).toEqual([
      'regex', 'scripts', `worldbook:${managedWorldbookName}`, 'rebind',
    ]);
    // The global script holds the first candidate, so Helper would rewrite it.
    const [installedId, disabledId] = [managedScriptIds[1], managedScriptIds[2]];
    expect(host.merges).toEqual([{
      avatar: host.avatar,
      data: { extensions: { tavern_helper: { scripts: [
        unrelated,
        folder,
        signedNativeScript(0, '1.0.0', installedId),
        signedNativeScript(1, '1.0.0', disabledId, false),
      ] } } },
    }]);
    // Persisted and read back before Helper's store received anything.
    expect(runningAtWrite).toEqual([[
      { id: foldedId, content: 'console.info("notes");' },
      { id: unrelatedId, content: 'console.info("notes");' },
    ].sort((left, right) => left.id.localeCompare(right.id))]);
    expect(host.helper.runningScripts().map(({ id }) => id)).toContain(installedId);
    expect(host.helper.runningScripts().map(({ id }) => id)).not.toContain(disabledId);
    await host.helper.settle();
    expect(host.server.read().data.extensions.tavern_helper).toMatchObject({
      variables: { affection: 3 },
    });
    expect(managedLedger(adapter).packages[0]!.entries).toEqual(expect.arrayContaining([
      { entryId: scriptEntryIds[0], kind: 'script', scriptId: installedId },
      { entryId: scriptEntryIds[1], kind: 'script', scriptId: disabledId },
    ]));

    const installed = await capture(harness);
    expect(installed.scripts.map(({ managed, script }) => [script.id, managed?.entryId ?? null]))
      .toEqual([
        [unrelatedId, null],
        [installedId, scriptEntryIds[0]],
        [disabledId, scriptEntryIds[1]],
      ]);
  });

  it('switches an original card script without adopting it or changing its body', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: { ...unrelatedSettings, scripts: [helperSavedUnrelated, folder] } });
    for (const enabled of [false, true]) {
      const snapshot = await capture(harness);
      const source = snapshot.scripts.find(({ script }) => script.id === unrelatedId)!;
      const selectedPlan = currentPlan({
        kind: 'source-target', snapshotId: snapshot.snapshotId,
        registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
        source: { packages: [], cardRegexes: [], primaryWorldbooks: [],
          cardScripts: [{ sourceId: source.sourceId, enabled: source.script.enabled }] },
        target: { packages: [], cardRegexes: [], primaryWorldbooks: [],
          cardScripts: [{ sourceId: source.sourceId, enabled }] },
      });
      await apply(harness, selectedPlan, `action_card_script_${enabled ? 'on' : 'off'}`);
      expect(storedScripts(host)).toEqual([{ ...helperSavedUnrelated, enabled }, folder]);
      expect(managedLedger(adapter).packages).toEqual([]);
    }
  });

  describe('Helper activation after a script write with an unknown outcome (#1102)', () => {
    const cardSettings = { ...unrelatedSettings, scripts: [helperSavedUnrelated, folder] };
    const scriptCalls = (adapter: FakeAdapter) => adapter.calls.filter((call) => call === 'scripts');
    const scriptMerges = (host: ReturnType<typeof scriptHarness>['host']) => (
      host.merges.filter((body) => JSON.stringify(body).includes('"tavern_helper"'))
    );

    /** Switches the card script, or changes nothing when it already has `enabled`. */
    function cardScriptPlan(snapshot: Awaited<ReturnType<typeof capture>>, enabled: boolean) {
      const source = snapshot.scripts.find(({ script }) => script.id === unrelatedId)!;
      const switched = source.script.enabled !== enabled;
      return currentPlan({
        kind: 'source-target', snapshotId: snapshot.snapshotId,
        registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
        source: { packages: [], cardRegexes: [], primaryWorldbooks: [],
          cardScripts: switched ? [{ sourceId: source.sourceId, enabled: source.script.enabled }] : [] },
        target: { packages: [], cardRegexes: [], primaryWorldbooks: [],
          cardScripts: switched ? [{ sourceId: source.sourceId, enabled }] : [] },
      });
    }

    /**
     * Disables the card script; its write stores the target, then the write
     * deadline refuses Helper activation. Records each capture's options.
     */
    async function disabledButStillRunning() {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: cardSettings });
      const owner = adapter.scriptHost!;
      const captureOptions: unknown[] = [];
      let expired = false;
      adapter.scriptHost = {
        ...owner,
        captureCharacterScripts: (options) => {
          captureOptions.push(options);
          return owner.captureCharacterScripts(options);
        },
        mutateCharacterScripts: (mutation) => owner.mutateCharacterScripts(mutation, () => {
          if (expired) throw new TypeError('Host write deadline expired before submission');
        }),
      };
      const initial = await capture(harness);
      host.server.afterMerge = () => { expired = true; };
      const prepared = await prepare(harness, cardScriptPlan(initial, false));
      await harness.send(applyPreparedMessage(prepared.previewId, 'action_activation_01'));
      host.server.afterMerge = null;
      expired = false;
      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        evidence: { persistence: { writes: [{ target: 'character-scripts', outcome: 'unknown' }] } },
      });
      expect(storedScripts(host)).toEqual([{ ...helperSavedUnrelated, enabled: false }, folder]);
      expect(host.helper.runningScripts().map(({ id }) => id)).toContain(unrelatedId);
      return { adapter, host, harness, captureOptions };
    }

    it('warns while Helper runs the earlier scripts and has the next apply load the stored ones', async () => {
      const { adapter, host, harness, captureOptions } = await disabledButStillRunning();
      // Before the unknown outcome: the initial capture and the apply's preflight.
      expect(captureOptions).toEqual([undefined, undefined]);

      const stale = await capture(harness);
      expect(captureOptions.at(-1)).toEqual({ compareActive: true });
      expect(stale.diagnostics).toContainEqual({ code: 'script-activation-unconfirmed' });
      // The stored change is shown, so it is not planned again.
      expect(stale.scripts.find(({ script }) => script.id === unrelatedId)?.script.enabled).toBe(false);

      expect(scriptMerges(host)).toHaveLength(1);
      const result = await apply(harness, cardScriptPlan(stale, false), 'action_activation_02');

      expect(result).toMatchObject({ type: 'result', partial: false });
      expect(scriptCalls(adapter)).toHaveLength(2);
      expect(scriptMerges(host)).toHaveLength(1);
      expect(host.helper.runningScripts().map(({ id }) => id)).not.toContain(unrelatedId);
      const confirmed = await capture(harness);
      expect(confirmed.diagnostics).not.toContainEqual({ code: 'script-activation-unconfirmed' });
      expect(captureOptions.at(-1)).toBeUndefined();
    });

    it('keeps the warning when unsaved edits refuse the activation, until a capture confirms Helper', async () => {
      const { adapter, host, harness } = await disabledButStillRunning();
      // A running script saves its data: Helper's save carries its whole, earlier collection.
      const release = host.helper.holdSaves();
      host.helper.replaceScriptData(unrelatedId, { notes: ['unsaved'] });
      await host.helper.nextHeldSave();
      const stale = await capture(harness);
      expect(stale.diagnostics).toContainEqual({ code: 'script-activation-unconfirmed' });

      const prepared = await prepare(harness, cardScriptPlan(stale, false));
      await harness.send(applyPreparedMessage(prepared.previewId, 'action_activation_03'));

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'stale', partial: false, diagnostic: { reason: 'conflict-cache-diverged' },
      });
      expect(scriptCalls(adapter)).toHaveLength(2);
      expect(scriptMerges(host)).toHaveLength(1);
      expect(host.helper.runningScripts().map(({ id }) => id)).toContain(unrelatedId);
      expect((await capture(harness)).diagnostics).toContainEqual({ code: 'script-activation-unconfirmed' });

      // Helper's save lands and stores the collection Helper runs.
      release();
      await host.helper.settle();
      const settled = await capture(harness);
      expect(settled.diagnostics).not.toContainEqual({ code: 'script-activation-unconfirmed' });
      expect(settled.scripts.find(({ script }) => script.id === unrelatedId)?.script.enabled).toBe(true);
    });

    it('raises no warning when the failed write stored nothing', async () => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: cardSettings });
      const initial = await capture(harness);
      host.server.nextMerge = 'http-error';
      const prepared = await prepare(harness, cardScriptPlan(initial, false));
      await harness.send(applyPreparedMessage(prepared.previewId, 'action_activation_04'));
      expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'partial-apply' });

      const next = await capture(harness);

      expect(next.diagnostics).not.toContainEqual({ code: 'script-activation-unconfirmed' });
      expect(next.scripts.find(({ script }) => script.id === unrelatedId)?.script.enabled).toBe(true);
      const result = await apply(harness, cardScriptPlan(next, true), 'action_activation_05');
      expect(result).toMatchObject({ type: 'result', partial: false });
      // Nothing changed and Helper already runs the stored collection: only the failed write.
      expect(scriptCalls(adapter)).toHaveLength(1);
      expect(scriptMerges(host)).toHaveLength(1);
    });
  });

  // #1401: the character read after the script save failed, before any Ledger was written.
  describe('a first install interrupted at its script write', () => {
    /** Runs the install up to its script write, then reopens Tavern on what was stored. */
    async function interruptedInstall(saved: boolean, changes: Readonly<Record<string, unknown>> = {}) {
      const { adapter, host } = scriptHarness({ tavernHelper: unrelatedSettings });
      const first = createHarness(adapter);
      const initial = await capture(first);
      const prepared = await prepare(first, scriptPlan(initial.snapshotId, [{ index: 0 }], { worldbook: true, regex: true }));
      if (saved) {
        const { window } = host;
        const { fetch } = window;
        host.server.afterMerge = () => {
          window.fetch = (input, init) => input === '/api/characters/get'
            ? Promise.reject(new TypeError('Failed to fetch'))
            : fetch(input, init);
        };
      } else host.server.nextMerge = 'http-error';

      await first.send(applyPreparedMessage(prepared.previewId, 'action_scripts_interrupted_01'));

      expect(first.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'partial-apply', diagnostic: { stage: 'apply-write', field: 'character-scripts' },
        evidence: {
          ledger: { status: 'no-installation' },
          persistence: { completion: 'partial-unknown', writes: [
            { target: 'character-regexes', outcome: 'confirmed' },
            { target: 'character-scripts', outcome: 'unknown' },
          ] },
        },
      });
      const stored = (storedScripts(host) as Record<string, unknown>[]).slice(2);
      expect(stored).toHaveLength(saved ? 1 : 0);
      const reopened = createTavernHelperHostFixture({
        avatar: adapter.state.characterId,
        tavernHelper: { ...unrelatedSettings, scripts: [helperSavedUnrelated, folder, ...stored.map((script) => ({ ...script, ...changes }))] },
      });
      adapter.scriptHost = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(reopened.window));
      adapter.calls.length = 0;
      return { adapter, host: reopened, harness: createHarness(adapter), stored };
    }

    /** The page proves the stored Regex by its marker, so its plan names it as the source and keeps its body. */
    async function retryPlan(harness: ReturnType<typeof createHarness>) {
      const snapshot = await capture(harness);
      expect(snapshot.installation).toBeNull();
      const install = scriptPlan(snapshot.snapshotId, [{ index: 0 }], { worldbook: true, regex: true });
      const pkg = install.target.packages[0]!;
      return currentPlan({
        ...install,
        source: { ...install.source, packages: [{
          release: pkg.release,
          entries: pkg.entries.filter(({ kind }) => kind === 'regex')
            .map(({ entryId, kind, enabled }) => ({ entryId, kind, enabled })),
        }] },
        target: { ...install.target, packages: [{ ...pkg, entries: pkg.entries.map((entry) => (
          entry.kind === 'regex' ? { ...entry, body: { mode: 'preserve-current' } } : entry
        )) }] },
      });
    }
    const retry = async (harness: ReturnType<typeof createHarness>) => (
      apply(harness, await retryPlan(harness), 'action_scripts_interrupted_02')
    );

    const recordedScript = (adapter: FakeAdapter) => (
      managedLedger(adapter).packages[0]!.entries.find(({ kind }) => kind === 'script')
    );

    it.each([
      ['takes over the script it had stored', true],
      ['installs the script it had not stored', false],
    ] as const)('%s', async (_title, saved) => {
      const { adapter, host, harness, stored } = await interruptedInstall(saved);

      expect(await retry(harness)).toMatchObject({ type: 'result', partial: false });

      const scripts = storedScripts(host) as Record<string, unknown>[];
      expect(scripts).toEqual([
        helperSavedUnrelated, folder, signedNativeScript(0, '1.0.0', String(scripts[2]?.id)),
      ]);
      if (saved) expect(scripts[2]?.id).toBe(stored[0]?.id);
      expect(recordedScript(adapter)).toMatchObject({ scriptId: scripts[2]?.id });
      // The confirmed Regex is not written again.
      expect(adapter.state.regexes).toHaveLength(1);
      expect(adapter.calls).toContain('scripts');
      expect(adapter.calls).not.toContain('regex');
    });

    it('takes over a script that changed its own data after Tavern reopened', async () => {
      const { adapter, host, harness, stored } = await interruptedInstall(true, { data: { started: true } });

      await retry(harness);

      expect(storedScripts(host)).toEqual([
        helperSavedUnrelated, folder, signedNativeScript(0, '1.0.0', String(stored[0]?.id)),
      ]);
      expect(recordedScript(adapter)).toMatchObject({ scriptId: stored[0]?.id });
    });

    it.each([
      ['name', { name: 'Renamed by the player' }],
      ['code', { content: 'console.info("mine");' }],
      ['button switch', { button: { enabled: false, buttons: [] } }],
      ['export options', { export_with: { data: false, button: true } }],
    ])('refuses to replace the stored script or add a second one after its %s changed', async (_title, changes) => {
      const { adapter, host, harness } = await interruptedInstall(true, changes);
      const before = storedScripts(host);

      await expect(retry(harness)).rejects.toThrow();

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', partial: false,
        diagnostic: { field: 'character-scripts', reason: 'source-script-ledger-mismatch', entryId: scriptEntryIds[0] },
      });
      expect(storedScripts(host)).toEqual(before);
      expect(adapter.calls).toEqual([]);
    });

    it.each([
      ['renamed', { name: 'Renamed by the player' }],
      ['disabled', { enabled: false }],
      ['given other export options', { export_with: { data: false, button: true } }],
    ])('refuses a prepared retry as stale once the stored script is %s', async (_title, changes) => {
      const { adapter, host, harness, stored } = await interruptedInstall(true);
      const prepared = await prepare(harness, await retryPlan(harness));
      host.helper.editScript(String(stored[0]?.id), changes);
      await host.helper.settle();

      expect(await applyOutdated(harness, prepared.previewId, 'action_scripts_interrupted_02')).toMatchObject({ reason: 'target-script-changed' });

      expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale', partial: false });
      expect(storedScripts(host)[2]).toMatchObject({ id: stored[0]?.id, ...changes });
      expect(adapter.calls).toEqual([]);
    });
  });

  it('changes a same-release switch with preserve-current, keeping code and data', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_switch_01');
    const id = managedScriptIds[0];
    host.helper.replaceScriptData(id, { visits: 2 });
    host.helper.replaceScriptButtons(id, [{ name: 'Visited', visible: true }]);
    await host.helper.settle();

    const installed = await capture(harness);
    const result = await apply(
      harness,
      scriptPlan(installed.snapshotId, [{ index: 0, enabled: false, bodyMode: 'preserve-current' }]),
      'action_scripts_switch_02',
    );

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(storedScripts(host).at(-1)).toEqual({
      ...signedNativeScript(0, '1.0.0', id, false),
      button: { enabled: true, buttons: [{ name: 'Visited', visible: true }] },
      data: { visits: 2 },
    });
    expect(storedScripts(host).slice(0, 2)).toEqual([helperSavedUnrelated, folder]);
    expect(host.helper.runningScripts().map(({ id: running }) => running)).not.toContain(id);
  });

  it('replaces code, buttons and data on upgrade, downgrade and explicit restore', async () => {
    const { host, harness } = scriptHarness();
    const id = managedScriptIds[0];
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_upgrade_01');
    host.helper.replaceScriptData(id, { visits: 7 });
    await host.helper.settle();

    const upgradeSnapshot = await capture(harness);
    await apply(harness, scriptPlan(upgradeSnapshot.snapshotId, [{ index: 0 }], {
      version: '1.1.0',
      sha256: upgradedArtifactSha256,
      documentSha256: upgradedReleaseDocumentSha256,
    }), 'action_scripts_upgrade_02');
    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.1.0', id)]);
    expect(host.helper.runningScripts()).toEqual([
      { id, content: signedScript(0, '1.1.0').content },
    ]);

    const downgradeSnapshot = await capture(harness);
    expect(downgradeSnapshot.scripts[0]?.managed).toMatchObject({ version: '1.1.0', scriptId: id });
    await apply(harness, scriptPlan(downgradeSnapshot.snapshotId, [{ index: 0 }]), 'action_scripts_upgrade_03');
    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.0.0', id)]);

    editCharacterScripts(host, (trees) => { trees[0]!.content = 'globalThis.statusPanel = "edited";'; });
    await host.helper.settle();
    const editedSnapshot = await capture(harness);
    expect(editedSnapshot.scripts[0]?.script.content).toBe('globalThis.statusPanel = "edited";');
    await apply(harness, scriptPlan(editedSnapshot.snapshotId, [{ index: 0 }]), 'action_scripts_upgrade_04');
    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.0.0', id)]);
    expect(host.helper.runningScripts()).toEqual([
      { id, content: signedScript(0, '1.0.0').content },
    ]);
  });

  it('uninstalls only managed scripts', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }, { index: 1 }]), 'action_scripts_remove_01');
    expect(storedScripts(host)).toHaveLength(4);

    const installed = await capture(harness);
    const result = await apply(harness, removalPlan(installed.snapshotId, [packageId]), 'action_scripts_remove_02');

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(host.merges.at(-1)).toEqual({
      avatar: host.avatar,
      data: { extensions: { tavern_helper: { scripts: [helperSavedUnrelated, folder] } } },
    });
    expect(host.helper.runningScripts().map(({ id }) => id).sort())
      .toEqual([foldedId, unrelatedId].sort());
  });

  it('never adopts a foreign script with the same name and code', async () => {
    const foreign = signedNativeScript(0, '1.0.0', managedScriptIds[2]);
    const installedId = managedScriptIds[0];
    const { adapter, host, harness } = scriptHarness({ tavernHelper: { scripts: [foreign] } });
    const initial = await capture(harness);
    expect(initial.scripts).toEqual([expect.objectContaining({ managed: null })]);

    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_foreign_01');

    expect(storedScripts(host)).toEqual([
      foreign,
      signedNativeScript(0, '1.0.0', installedId),
    ]);
    expect(managedLedger(adapter).packages[0]!.entries).toEqual([
      { entryId: scriptEntryIds[0], kind: 'script', scriptId: installedId },
    ]);
    const removed = await capture(harness);
    expect(removed.scripts.map(({ managed }) => managed?.scriptId ?? null))
      .toEqual([null, installedId]);
    await apply(harness, removalPlan(removed.snapshotId, [packageId]), 'action_scripts_foreign_02');
    expect(storedScripts(host)).toEqual([foreign]);
  });

  it('treats an ID Helper rewrote as drift, never adopting or deleting the replacement', async () => {
    const { adapter, host, harness } = scriptHarness();
    const initial = await capture(harness);
    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_rewrite_01');
    // A global script with the same ID arrives; Helper renames the character copy.
    host.helper.addGlobalScript(nativeScript(managedScriptIds[0], { name: 'Imported global' }));
    host.helper.reloadCharacter();
    await host.helper.settle();
    const [rewritten] = storedScripts(host) as Record<string, unknown>[];
    expect(rewritten?.id).not.toBe(managedScriptIds[0]);

    const drifted = await capture(harness);
    expect(drifted.diagnostics).toContainEqual({ code: 'installation-recovery-required' });
    expect(drifted.scripts).toEqual([expect.objectContaining({ managed: null })]);

    const result = await apply(harness, scriptPlan(drifted.snapshotId, [{ index: 0 }]), 'action_scripts_rewrite_02');

    expect(result).toMatchObject({ type: 'result', partial: false });
    // The rewritten copy stays local; the restored entry gets a free ID.
    expect(storedScripts(host)).toEqual([
      rewritten,
      signedNativeScript(0, '1.0.0', managedScriptIds[1]),
    ]);
    expect(managedLedger(adapter).packages[0]!.entries).toEqual([
      { entryId: scriptEntryIds[0], kind: 'script', scriptId: managedScriptIds[1] },
    ]);
  });

  it.each(['http-error', 'ignore'] as const)(
    'never activates scripts whose persistence is unconfirmed (%s)',
    async (outcome) => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
      const initial = await capture(harness);
      const runningBefore = host.helper.runningScripts();
      const treesBefore = host.helper.characterTrees();
      host.server.nextMerge = outcome;

      await harness.send({
        ...frameBase(),
        type: 'apply-prepared',
        actionId: 'action_scripts_unconfirmed_01',
        previewId: (await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }], {
          worldbook: true,
        }))).previewId,
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: {
          stage: 'apply-write',
          field: 'character-scripts',
          reason: outcome === 'http-error' ? 'host-http-error' : 'readback-mismatch',
        },
        evidence: {
          ...(outcome === 'ignore' ? { hostCheck: { status: 'recorded', checkpoint: 'script-persistence' } } : {}),
          persistence: {
            writes: [{ target: 'character-scripts', outcome: 'unknown' }],
          },
        },
      });
      expect(adapter.calls).toEqual(['scripts']);
      expect(host.context.getOneCharacter).not.toHaveBeenCalled();
      expect(host.helper.runningScripts()).toEqual(runningBefore);
      expect(host.helper.characterTrees()).toEqual(treesBefore);
    },
  );

  it('accepts script startup changes to data and buttons after the host write', async () => {
    const { adapter, host, harness } = scriptHarness();
    const initial = await capture(harness);
    const id = managedScriptIds[0];
    let release: (() => void) | null = null;
    adapter.afterScriptMutation = () => {
      // The new iframe starts, rewrites its own state and Helper's save is still in flight.
      release = host.helper.holdSaves();
      host.helper.replaceScriptData(id, { started: true });
      host.helper.replaceScriptButtons(id, [{ name: 'Started', visible: false }]);
    };

    const result = await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_startup_01');
    release!();
    await host.helper.settle();

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(storedScripts(host)).toEqual([{
      ...signedNativeScript(0, '1.0.0', id),
      button: { enabled: true, buttons: [{ name: 'Started', visible: false }] },
      data: { started: true },
    }]);
  });

  /**
   * Makes a change in Helper and waits until its settings watcher has put the
   * change into the loaded card, whose save request then stays in flight.
   */
  async function changeLoadedCard(host: ReturnType<typeof scriptHarness>['host'], change: () => void) {
    const loaded = host.editor.field.value;
    change();
    await vi.waitFor(() => expect(host.editor.field.value).not.toBe(loaded));
  }

  it('refuses to write over an unsaved Helper change and reports it as stale', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const release = host.helper.holdSaves();
    await changeLoadedCard(host, () => host.helper.replaceScriptData(unrelatedId, { notes: ['unsaved'] }));

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_scripts_unsaved_01'));
    release();
    await host.helper.settle();

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale', partial: false });
    expect(adapter.calls).toEqual(['scripts']);
    expect(host.merges).toEqual([]);
    expect(storedScripts(host)[0]).toMatchObject({ id: unrelatedId, data: { notes: ['unsaved'] } });
  });

  it('refuses a script write over a switch Helper has not saved, naming the difference only in its report', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const release = host.helper.holdSaves();
    await changeLoadedCard(host, () => host.helper.setEnabled(unrelatedId, false));

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_scripts_unsynchronized_01'));
    const terminal = harness.emitted.at(-1);
    release();
    await host.helper.settle();

    expect(terminal).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { field: 'character-scripts', reason: 'character-scripts-unsynchronized' },
    });
    expect(JSON.stringify(terminal)).not.toContain('script-synchronization');
    expect(failureReports.at(-1)?.error).toMatchObject({
      evidence: {
        kind: 'script-synchronization',
        loaded: 'compared',
        storedItemCount: 2,
        loadedItemCount: 2,
        differingItemCount: 1,
        differences: ['enabled'],
        helperSavesCurrentCard: true,
      },
    });
    // Nothing was written: Helper's own save keeps the user's switch.
    expect(host.merges).toEqual([]);
    expect(storedScripts(host)[0]).toMatchObject({ id: unrelatedId, enabled: false });
  });

  /** Applies a prepared script plan and returns its terminal and the failure it reported. */
  async function applyPrepared(harness: ReturnType<typeof createHarness>, previewId: string, actionId: string) {
    await harness.send(applyPreparedMessage(previewId, actionId));
    return { terminal: harness.emitted.at(-1), reported: failureReports.at(-1)?.error };
  }
  const unsynchronized = {
    type: 'failure',
    partial: false,
    diagnostic: { field: 'character-scripts', reason: 'character-scripts-unsynchronized' },
  };

  it('refuses a script write when Helper cannot load the scripts SillyTavern holds', async () => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    (host.context.characters[0] as unknown as { data: { extensions: Record<string, unknown> } })
      .data.extensions.tavern_helper = { scripts: 'none' };

    const { terminal, reported } = await applyPrepared(harness, prepared.previewId, 'action_scripts_unreadable_01');

    expect(terminal).toMatchObject({
      ...unsynchronized,
      evidence: {
        hostCheck: {
          status: 'recorded', checkpoint: 'script-comparison',
          comparison: { loaded: 'invalid', storedItemCount: 2 },
        },
      },
    });
    expect(reported).toMatchObject({
      message: expect.stringContaining('unreadable'),
      evidence: { kind: 'script-synchronization', loaded: 'invalid', storedItemCount: 2 },
    });
    expect(host.merges).toEqual([]);
  });

  it('refuses a script write without evidence from an owner bridge that predates it', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    const bridge = createWorkshopTavernOwnerBridge(host.window) as Record<string, unknown>;
    const captureScripts = bridge.captureWorkshopCharacterScripts as (options?: unknown) => Promise<Record<string, unknown>>;
    adapter.scriptHost = createSillyTavernWorkshopAdapter({
      ...bridge,
      captureWorkshopCharacterScripts: async (options?: unknown) => {
        const { synchronization: _synchronization, ...earlier } = await captureScripts(options);
        return earlier;
      },
    } as never);
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const release = host.helper.holdSaves();
    await changeLoadedCard(host, () => host.helper.setEnabled(unrelatedId, false));

    const { terminal, reported } = await applyPrepared(harness, prepared.previewId, 'action_scripts_no_evidence_01');
    release();
    await host.helper.settle();

    expect(terminal).toMatchObject(unsynchronized);
    expect(reported).toMatchObject({ reason: 'character-scripts-unsynchronized', evidence: undefined });
    expect(host.merges).toEqual([]);
  });

  const namesakeRefusal = {
    field: 'character-scripts',
    reason: 'character-scripts-namesake',
  };

  it('refuses to prepare a script change that Helper 4.9 could save into a namesake', async () => {
    const { host, harness } = scriptHarness({
      tavernHelper: unrelatedSettings,
      helperVersion: '4.9.3',
      otherCharacters: [{ name: 'Character', avatar: 'character-namesake.png' }],
    });
    const initial = await capture(harness);
    const selected = scriptPlan(initial.snapshotId, [{ index: 0 }]);

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_scripts_namesake_01',
      plan: selected,
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: selected.evidence.map((release) => ({
        release: structuredClone(release),
        releaseDocumentBytes: new Uint8Array([1, 2, 3]),
        artifactBytes: new Uint8Array([4, 5, 6, 7]),
      })),
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { stage: 'target-materialization', ...namesakeRefusal },
    });
    expect(host.merges).toEqual([]);
  });

  // #1295: the refusal is the user's to resolve, so it is not reported and a rename recovers.
  it('refuses before any write when a namesake appears after preparation, and applies once renamed', async () => {
    const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings, helperVersion: '4.9.3' });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    const characters = host.context.characters as unknown as Record<string, unknown>[];
    characters.push({ ...characters[0], avatar: 'character-namesake.png' });

    const { terminal, reported } = await applyPrepared(harness, prepared.previewId, 'action_scripts_namesake_02');

    expect(terminal).toMatchObject({
      type: 'failure',
      code: 'write-failed',
      partial: false,
      diagnostic: { stage: 'apply-preflight', ...namesakeRefusal },
    });
    expect(reported).toBeUndefined();
    expect(adapter.calls).toEqual([]);
    expect(host.merges).toEqual([]);

    characters[1] = { ...characters[1], name: 'Renamed namesake' };
    const renamed = await capture(harness);
    await apply(harness, scriptPlan(renamed.snapshotId, [{ index: 0 }]), 'action_scripts_namesake_03');
    expect(host.merges).toHaveLength(1);
  });

  it('reports a switch Helper 4.10 saved into another file as never reaching the card', async () => {
    // The card's display name is "Character"; Helper 4.10 saves to "Character.png".
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings, helperVersion: '4.10.0' });
    const initial = await capture(harness);
    const prepared = await prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]));
    host.helper.setEnabled(unrelatedId, false);
    await host.helper.settle();

    const { terminal, reported } = await applyPrepared(harness, prepared.previewId, 'action_scripts_save_target_01');

    expect(terminal).toMatchObject(unsynchronized);
    expect(reported).toMatchObject({
      evidence: { kind: 'script-synchronization', differences: ['enabled'], helperSavesCurrentCard: false },
    });
    expect(host.merges).toEqual([]);
    expect(storedScripts(host)[0]).toMatchObject({ id: unrelatedId, enabled: true });
  });

  it.each([
    ['an undefined value', { notes: ['keep'], pending: undefined }],
    ['a non-finite number', { notes: ['keep'], ratio: Number.NaN }],
  ])('installs scripts beside a running script that keeps %s JSON cannot store', async (_case, data) => {
    const { host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
    // Helper's save lands; only the loaded card still holds the value.
    host.helper.replaceScriptData(unrelatedId, data);
    await host.helper.settle();
    const initial = await capture(harness);

    const result = await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_json_01');

    expect(result).toMatchObject({ type: 'result', partial: false });
    expect(storedScripts(host).map(tree => (tree as { id: string }).id))
      .toEqual([unrelatedId, folder.id, managedScriptIds[0]]);
  });

  it('records Helper\'s character switch without changing it', async () => {
    const { host, harness } = scriptHarness({ characterScriptsEnabled: false });
    const initial = await capture(harness);
    expect(initial.environment.scriptExecution).toEqual({ characterEnabled: false });

    await apply(harness, scriptPlan(initial.snapshotId, [{ index: 0 }]), 'action_scripts_switch_off_01');

    expect(storedScripts(host)).toEqual([signedNativeScript(0, '1.0.0', managedScriptIds[0])]);
    expect(host.helper.runningScripts()).toEqual([]);
    expect(host.context.extensionSettings).toEqual({
      tavern_helper: { script: { enabled: { global: true, presets: [], characters: [] } } },
    });
  });

  it('rejects a script plan before any write when the host cannot install scripts', async () => {
    const adapter = new FakeAdapter();
    const harness = createHarness(adapter);
    const initial = await capture(harness);
    expect(initial.coverage).toMatchObject({ characterScripts: false });

    await harness.send({
      ...frameBase(),
      type: 'prepare-apply',
      actionId: 'action_scripts_unsupported_01',
      plan: scriptPlan(initial.snapshotId, [{ index: 0 }]),
      registrySnapshot: registrySnapshotTransfer(),
      artifacts: [artifactTransfer(scriptPlan(initial.snapshotId, [{ index: 0 }]))],
    });

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { field: 'character-scripts', reason: 'target-scripts-not-writable' },
    });
    expect(adapter.calls).toEqual([]);
    expect(reportedOperations()).toContain('apply preparation');
  });

  describe('with Helper settings stored as an entry list', () => {
    // Helper reads this form through Object.fromEntries; a `{ scripts }`
    // merge would replace the whole list, character variables included.
    const entryList = Object.entries(unrelatedSettings);
    const mixedPlan = (snapshotId: string) => scriptPlan(snapshotId, [{ index: 0 }], { regex: true });
    const notWritable = { field: 'character-scripts', reason: 'target-scripts-not-writable' };

    it('refuses a script change while preparing, before the character Regex write', async () => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: entryList });
      const initial = await capture(harness);
      expect(initial.coverage).toMatchObject({ characterScripts: true });
      const selected = mixedPlan(initial.snapshotId);

      await harness.send({
        ...frameBase(),
        type: 'prepare-apply',
        actionId: 'action_scripts_entry_list_01',
        plan: selected,
        registrySnapshot: registrySnapshotTransfer(),
        artifacts: selected.evidence.map((release) => ({
          release: structuredClone(release),
          releaseDocumentBytes: new Uint8Array([1, 2, 3]),
          artifactBytes: new Uint8Array([4, 5, 6, 7]),
        })),
      });

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure',
        partial: false,
        diagnostic: { stage: 'target-materialization', ...notWritable },
      });
      expect(adapter.calls).toEqual([]);
      expect(adapter.regexMutations).toEqual([]);
      expect(host.merges).toEqual([]);
      expect(host.server.read().data.extensions.tavern_helper).toEqual(entryList);
    });

    it('applies a plan that leaves scripts alone', async () => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: entryList });
      const initial = await capture(harness);

      const result = await apply(harness, scriptPlan(initial.snapshotId, [], { regex: true }), 'action_scripts_entry_list_02');

      expect(result).toMatchObject({ type: 'result', partial: false });
      expect(adapter.calls).toContain('regex');
      expect(adapter.calls).not.toContain('scripts');
      expect(host.merges).toEqual([]);
      expect(host.server.read().data.extensions.tavern_helper).toEqual(entryList);
    });

    it('completes the same mixed update when the field is an object', async () => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
      const initial = await capture(harness);

      const result = await apply(harness, mixedPlan(initial.snapshotId), 'action_scripts_entry_list_03');

      expect(result).toMatchObject({ type: 'result', partial: false });
      expect(adapter.calls.slice(0, 2)).toEqual(['regex', 'scripts']);
      expect(host.merges).toHaveLength(1);
      await host.helper.settle();
      expect(host.server.read().data.extensions.tavern_helper).toMatchObject({ variables: { affection: 3 } });
    });

    it('refuses before any write when the field becomes an entry list after preparation', async () => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
      const initial = await capture(harness);
      const prepared = await prepare(harness, mixedPlan(initial.snapshotId));
      host.server.replaceHelperField(entryList);

      const { terminal } = await applyPrepared(harness, prepared.previewId, 'action_scripts_entry_list_04');

      expect(terminal).toMatchObject({
        type: 'failure',
        partial: false,
        diagnostic: { stage: 'apply-preflight', ...notWritable },
      });
      expect(adapter.calls).toEqual([]);
      expect(host.merges).toEqual([]);
    });

    it('keeps the writer\'s refusal for a field that changes once writing has begun', async () => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: unrelatedSettings });
      const initial = await capture(harness);
      const prepared = await prepare(harness, mixedPlan(initial.snapshotId));
      adapter.beforeRegexMutation = () => host.server.replaceHelperField(entryList);

      const { terminal } = await applyPrepared(harness, prepared.previewId, 'action_scripts_entry_list_05');

      expect(terminal).toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
        diagnostic: { stage: 'apply-write', ...notWritable },
      });
      expect(adapter.calls).toEqual(['regex', 'scripts']);
      expect(host.merges).toEqual([]);
      expect(host.server.read().data.extensions.tavern_helper).toEqual(entryList);
    });

    it('leaves the refusal to the writer of an owner bridge that predates the capture field', async () => {
      const { adapter, host, harness } = scriptHarness({ tavernHelper: entryList });
      const bridge = createWorkshopTavernOwnerBridge(host.window) as Record<string, unknown>;
      const captureScripts = bridge.captureWorkshopCharacterScripts as (options?: unknown) => Promise<Record<string, unknown>>;
      adapter.scriptHost = createSillyTavernWorkshopAdapter({
        ...bridge,
        captureWorkshopCharacterScripts: async (options?: unknown) => {
          const { containerWritable: _containerWritable, ...earlier } = await captureScripts(options);
          return earlier;
        },
      } as never);
      const initial = await capture(harness);
      const prepared = await prepare(harness, mixedPlan(initial.snapshotId));

      const { terminal } = await applyPrepared(harness, prepared.previewId, 'action_scripts_entry_list_06');

      expect(terminal).toMatchObject({
        type: 'failure',
        partial: true,
        diagnostic: { stage: 'apply-write', ...notWritable },
      });
      expect(host.merges).toEqual([]);
      expect(host.server.read().data.extensions.tavern_helper).toEqual(entryList);
    });
  });
});

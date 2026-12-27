// Local review fixture: the Settings dialog with the Migration section over a fake Tavern bridge.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { ArrowRightLeft } from 'lucide-react';

import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
  WorkshopTavernMaintenanceRepairV1,
} from '@daoyuan/domain/tavern';
import { LocaleProvider, useTranslations } from '@daoyuan/i18n/react';
import { AccountSettingsDialog } from '@daoyuan/ui/account-settings-dialog';
import { Button } from '@daoyuan/ui/button';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { ToastProvider } from '@daoyuan/ui/toast';
import type {
  WorkshopTavernBridgeState,
  WorkshopTavernMutationTerminal,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import { createWorkshopTavernMaintenanceStore } from '../../../src/workshop/maintenance/maintenance-store';
import { tavernMigrationSectionMessages } from '../../../src/workshop/maintenance/section-messages';
import { TavernMigrationSection } from '../../../src/workshop/maintenance/TavernMigrationSection';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';

const SCENARIOS = ['healthy', 'broken', 'ambiguous', 'migrate', 'replace', 'shared', 'unreadable', 'unsupported', 'connecting'] as const;
export type Scenario = typeof SCENARIOS[number];

const SCENARIO_LABELS: Readonly<Record<Scenario, string>> = {
  healthy: 'Healthy card',
  broken: 'Broken links and an orphan',
  ambiguous: 'Two books claim this card',
  migrate: 'New card version to migrate',
  replace: 'Copy alongside this card\u2019s installation',
  shared: 'Books other cards link',
  unreadable: 'Unreadable book',
  unsupported: 'Old Tavern script',
  connecting: 'Still connecting',
};

function isScenario(value: string | null): value is Scenario {
  return (SCENARIOS as readonly (string | null)[]).includes(value);
}

const requested = new URLSearchParams(window.location.search).get('scenario');
const initialScenario: Scenario = isScenario(requested) ? requested : 'healthy';

const MANUAL = (packageId: string, displayName: string, version: string) => ({
  packageId,
  displayName,
  version,
  installationOwnership: 'manual' as const,
});
const PACKAGES = [
  MANUAL('mod:daoyuan.sects', 'Sect Expansion', '2.1.0'),
  MANUAL('mod:daoyuan.alchemy', 'Alchemy Recipes', '1.4.2'),
  { ...MANUAL('mod:daoyuan.core-lore', 'Core Lore', '1.0.0'), installationOwnership: 'automatic' as const },
];

function record(
  handle: string,
  overrides: Partial<WorkshopTavernInstallationRecordV1> = {},
): WorkshopTavernInstallationRecordV1 {
  return {
    handle: `handle_${handle}`,
    worldbookName: `DaoYuan Workshop · ${handle}`,
    nameTruncated: false,
    status: 'bound',
    reasons: [],
    owner: { relation: 'current', displayName: 'Lin Yue', linkedByCurrentCard: true, linkingCardCount: 1 },
    installation: { revision: 3, packages: PACKAGES },
    actions: ['delete'],
    ...overrides,
  };
}

const OTHER_CARD = record('other-card-0002', {
  owner: { relation: 'other', displayName: 'Shen Qiu', linkedByCurrentCard: false, linkingCardCount: 1 },
  actions: [],
});
const DETACHED = record('released-0003', {
  status: 'detached',
  owner: { relation: 'none', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
  installation: { revision: 1, packages: PACKAGES.slice(0, 1) },
  actions: ['delete'],
});

function inspection(
  records: WorkshopTavernInstallationRecordV1[],
  overrides: Partial<WorkshopTavernInstallationInspectionV1> = {},
): WorkshopTavernInstallationInspectionV1 {
  return {
    inspectionId: `inspection_${Math.random().toString(36).slice(2, 14)}`,
    coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
    currentCard: { displayName: 'Lin Yue', managedHandle: null, ownershipBlocked: false },
    records,
    omittedRecordCount: 0,
    ...overrides,
  };
}

function healthy(): WorkshopTavernInstallationInspectionV1 {
  const bound = record('current-0001');
  return inspection([bound, OTHER_CARD, DETACHED], {
    currentCard: { displayName: 'Lin Yue', managedHandle: bound.handle, ownershipBlocked: false },
  });
}

const OLD_VERSION = record('old-version-0009', {
  owner: { relation: 'other', displayName: 'Lin Yue (v51)', linkedByCurrentCard: false, linkingCardCount: 1 },
  installation: { revision: 9, packages: [...PACKAGES, MANUAL('mod:daoyuan.weather', 'Weather Cycles', '0.9.1'), MANUAL('mod:daoyuan.markets', 'Market Towns', '3.0.0')] },
  actions: [],
});

/** A readable list remains copyable alongside the new card's installation. */
function replaceable(): WorkshopTavernInstallationInspectionV1 {
  const bound = record('new-version-0011', {
    diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-operation-timeout' },
    owner: { relation: 'current', displayName: '《道渊》v5.2 — Lin Yue', linkedByCurrentCard: true, linkingCardCount: 1 },
    installation: {
      revision: 1,
      packages: [
        MANUAL('mod:daoyuan.sects', '派系扩展-在世仙国与北落师门', '0.8.0'),
        MANUAL('mod:daoyuan.characters', '大雷音寺补充人物', '1.0.0'),
        MANUAL('mod:daoyuan.alchemy', 'AlchemyRecipesAndCultivationExpansion', '1.4.2'),
        PACKAGES[2]!,
      ],
    },
    actions: ['delete'],
  });
  return inspection([bound, {
    ...OLD_VERSION,
    status: 'invalid',
    reasons: ['name-mismatch'],
    owner: { relation: 'unknown', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
  }, DETACHED], {
    currentCard: { displayName: 'Lin Yue (v52)', managedHandle: bound.handle, ownershipBlocked: false },
    coverage: {
      worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'current-card',
    },
  });
}

function cleared(): WorkshopTavernInstallationInspectionV1 {
  return inspection([OLD_VERSION, DETACHED], {
    currentCard: { displayName: 'Lin Yue (v52)', managedHandle: null, ownershipBlocked: false },
  });
}

function initialInspection(scenario: Scenario): WorkshopTavernInstallationInspectionV1 {
  switch (scenario) {
    case 'broken':
      return inspection([
        record('missing-0004', {
          status: 'dangling',
          reasons: ['worldbook-missing'],
          installation: null,
          actions: ['unbind'],
        }),
        record('damaged-0005', {
          status: 'invalid',
          reasons: ['invalid-binding'],
          owner: { relation: 'none', displayName: null, linkedByCurrentCard: true, linkingCardCount: 1 },
          installation: null,
          actions: ['unbind', 'delete'],
        }),
        record('orphan-0006', {
          status: 'orphan',
          reasons: ['unbound'],
          owner: { relation: 'current', displayName: 'Lin Yue', linkedByCurrentCard: false, linkingCardCount: 0 },
          actions: ['bind', 'detach', 'delete'],
        }),
        OTHER_CARD,
      ], { currentCard: { displayName: 'Lin Yue', managedHandle: null, ownershipBlocked: true } });
    case 'ambiguous':
      return inspection([
        record('candidate-0007', {
          status: 'ambiguous',
          reasons: ['multiple-candidates'],
          actions: ['detach'],
        }),
        record('candidate-0008', {
          status: 'ambiguous',
          reasons: ['unbound', 'multiple-candidates'],
          owner: { relation: 'current', displayName: 'Lin Yue', linkedByCurrentCard: false, linkingCardCount: 0 },
          installation: { revision: 7, packages: PACKAGES.slice(1) },
          actions: ['bind', 'detach', 'delete'],
        }),
      ], { currentCard: { displayName: 'Lin Yue', managedHandle: null, ownershipBlocked: true } });
    case 'replace':
      return replaceable();
    case 'migrate':
      return inspection([
        record('old-version-0009', {
          owner: { relation: 'other', displayName: 'Lin Yue (v51)', linkedByCurrentCard: false, linkingCardCount: 1 },
          actions: [],
        }),
        DETACHED,
      ], { currentCard: { displayName: 'Lin Yue (v52)', managedHandle: null, ownershipBlocked: false } });
    case 'shared': {
      const bound = record('current-0001');
      return inspection([bound, ...Array.from({ length: 24 }, (_, index) => record(`123e4567-e89b-42d3-a456-4266141740${String(index).padStart(2, '0')}`, {
        owner: { relation: 'current', displayName: 'Lin Yue', linkedByCurrentCard: true, linkingCardCount: 2 },
        actions: [],
      })), OTHER_CARD], { currentCard: { displayName: 'Lin Yue', managedHandle: bound.handle, ownershipBlocked: false } });
    }
    case 'unreadable':
      return inspection([
        record('current-0001', { diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-operation-timeout' } }),
        record('unreadable-0010', {
          status: 'unreadable',
          reasons: ['worldbook-unreadable'],
          owner: { relation: 'unknown', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
          installation: null,
          actions: [],
          diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'host-operation-timeout' },
        }),
      ], {
        coverage: {
          worldbooksComplete: false, omittedWorldbookCount: 2, characterLinks: 'current-card',
        },
        currentCard: { displayName: 'Lin Yue', managedHandle: 'handle_current-0001', ownershipBlocked: false },
      });
    default:
      return healthy();
  }
}

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** One fake bridge and maintenance store per scenario, so switching starts from a clean state. */
function createFixtureStore(scenario: Scenario) {
  const bridgeState: WorkshopTavernBridgeState = scenario === 'connecting'
    ? { status: 'connecting' }
    : {
        status: 'ready',
        releaseId: 'fixture-release',
        generation: 1,
        dismissible: true,
        ...(scenario === 'unsupported' ? {} : { installationMaintenance: true, installationReset: true, installationGlobalReset: true }),
      };
  let current = initialInspection(scenario);
  let prepared: readonly WorkshopTavernMaintenanceRepairV1[] = [];
  const terminals = new Set<(terminal: WorkshopTavernMutationTerminal) => void>();
  return createWorkshopTavernMaintenanceStore({
    getSnapshot: () => bridgeState,
    subscribe: () => () => undefined,
    subscribeCancellations: () => () => undefined,
    subscribeMutationTerminals: (listener) => {
      terminals.add(listener);
      return () => terminals.delete(listener);
    },
    inspectInstallations: async () => {
      await delay(500);
      current = { ...current, inspectionId: inspection([]).inspectionId };
      return current;
    },
    prepareMaintenance: async (inspectionId, repairs) => {
      await delay(400);
      prepared = repairs;
      const count = (op: WorkshopTavernMaintenanceRepairV1['op']) => repairs.filter((repair) => repair.op === op).length;
      return {
        inspectionId,
        previewId: 'preview_fixture0001',
        planHash: 'c'.repeat(64),
        summary: { bind: count('bind'), unbind: count('unbind'), detach: count('detach'), delete: count('delete') },
      };
    },
    prepareReset: async (inspectionId) => {
      await delay(400);
      const deleted = current.records.filter(({ owner, status }) => owner.relation === 'current' && status === 'bound' && owner.linkingCardCount === 1);
      return {
        inspectionId,
        previewId: 'preview_fixture0002',
        planHash: 'd'.repeat(64),
        summary: {
          worldbooks: deleted.length, worldbookNames: deleted.map(({ worldbookName }) => worldbookName),
          coreWorldbookEntries: 2, coreRegexes: 0, coreScripts: 0, exclusiveRegexes: 1, exclusiveScripts: 1, coreRestoreAvailable: true,
        },
      };
    },
    prepareGlobalReset: async () => ({
      previewId: 'preview_fixture0003',
      planHash: 'e'.repeat(64),
      summary: {
        characters: 2, worldbooks: current.records.length, regexes: 1, scripts: 1, unrecognized: 0, retained: 0, failures: 0,
      },
    }),
    applyMaintenance: async (previewId, _planHash, onState) => {
      for (const phase of ['preflight', 'mutating', 'verifying'] as const) {
        onState?.({ state: phase });
        await delay(700);
      }
      current = scenario === 'replace' && prepared.some(({ op, handle }) => op === 'delete' && handle === 'handle_new-version-0011')
        ? cleared()
        : healthy();
      return { previewId, inspection: current };
    },
  });
}

const router = createFixtureAppRouter('tavern-migration-fixture');

function ScenarioPicker({
  scenario,
  onChange,
  onReset,
}: Readonly<{ scenario: Scenario; onChange(scenario: Scenario): void; onReset(): void }>) {
  return (
    <div
      role="group"
      aria-label="Fixture scenario"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '0.5rem',
        marginBlockEnd: '1rem',
        padding: '0.5rem 0.75rem',
        border: '1px dashed var(--border-strong, var(--border))',
        borderRadius: '0.5rem',
      }}
    >
      <label htmlFor="fixture-scenario" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
        Fixture scenario
      </label>
      <NativeSelect
        id="fixture-scenario"
        value={scenario}
        onChange={(event) => {
          if (isScenario(event.target.value)) onChange(event.target.value);
        }}
      >
        {SCENARIOS.map((name) => (
          <NativeSelectOption key={name} value={name}>{SCENARIO_LABELS[name]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <Button size="sm" variant="outline" onClick={onReset}>Reset</Button>
    </div>
  );
}

function App() {
  const [open, setOpen] = useState(true);
  const [scenario, setScenario] = useState(initialScenario);
  // A fresh store per selection, and per Reset, so a repaired scenario replays from its start.
  const [fixture, setFixture] = useState(() => ({ run: 0, store: createFixtureStore(initialScenario) }));
  const t = useTranslations(tavernMigrationSectionMessages);

  function selectScenario(next: Scenario) {
    setScenario(next);
    setFixture(({ run }) => ({ run: run + 1, store: createFixtureStore(next) }));
    // Keep the choice across a reload without navigating.
    window.history.replaceState(null, '', `/?scenario=${next}`);
  }

  return (
    <ToastProvider>
      <main style={{ padding: 'var(--workshop-gutter, 16px)', display: 'grid', gap: 12, justifyItems: 'start' }}>
        <h1>Settings › Migration fixture</h1>
        <p>Fake Tavern bridge. Pick a scenario in the Migration tab; repairs succeed and end in a healthy card.</p>
        <Button onClick={() => setOpen(true)}>Open Settings</Button>
      </main>
      <AccountSettingsDialog
        open={open}
        onOpenChange={setOpen}
        providerLabel="Discord"
        loading={false}
        account={{
          identityKey: 'fixture',
          avatarUrl: null,
          displayName: 'Fixture User',
          secondaryLabel: '@fixture',
          avatarAlt: 'Fixture avatar',
        }}
        connected
        disconnectedDescription="Sign in with Discord to download and apply Workshop works."
        privacyDescription="Fixture privacy copy."
        legalDocument={{ title: 'Terms', href: '/terms' }}
        legalVersion="fixture"
        onLogin={() => undefined}
        onLogout={() => undefined}
        sections={[{
          id: 'tavern-migration',
          label: t('label'),
          icon: <ArrowRightLeft aria-hidden="true" />,
          eyebrow: t('eyebrow'),
          title: t('title'),
          content: (
            <>
              <ScenarioPicker
                scenario={scenario}
                onChange={selectScenario}
                onReset={() => setFixture(({ run }) => ({ run: run + 1, store: createFixtureStore(scenario) }))}
              />
              <TavernMigrationSection
                key={fixture.run}
                store={fixture.store}
                onNavigateToPreview={() => setOpen(false)}
              />
            </>
          ),
        }]}
      />
    </ToastProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <AppRouterContext.Provider value={router}>
    <PathnameContext.Provider value={window.location.pathname}>
      <LocaleProvider>
        <App />
      </LocaleProvider>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>,
);

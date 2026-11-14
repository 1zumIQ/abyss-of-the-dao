/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import {
  describe,
  expect,
  it,
} from 'vitest';

import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  createLocalPreviewProposalStateV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import { createLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import { LocalPreviewUnifiedDiff } from './LocalPreviewUnifiedDiff';

const UNKNOWN_PACKAGE_ID =
  'mod:pub_v1_cccccccccccccccccccccccccccccccc.unknown_extension';

function actualState(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'e'.repeat(64)}`,
    closureStatus: 'complete',
    availableComponents: [],
    components: [],
    packages: [{
      kind: 'package',
      id: UNKNOWN_PACKAGE_ID,
      packageType: 'mod',
      installationOwnership: 'manual',
      selectedRelease: {
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      },
      observedReleases: [{
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      }],
      entries: [],
      diagnostics: [],
    }],
    diagnostics: [],
  }) as LocalPreviewActualStateV1;
}

function registryIndex(): VerifiedPinnedRegistryIndexV1 {
  return deepFreezeLocalPreviewValue({
    sourceSchemaVersion: 2,
    identity: {
      bytes: new Uint8Array([0x7b]),
      byteLength: 1,
      sha256: '1'.repeat(64),
      canonicalJson: '{}',
    },
    current: {
      schemaVersion: 2,
      cardManifests: [{
        coreVersion: '5.3.0',
        components: [],
      }],
      packages: [],
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

type TestMod = Readonly<{
  id: string;
  name: string;
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
}>;

function relationProjection(
  mods: readonly TestMod[],
  options: Readonly<{
    cardContext?: 'exact' | 'unsupported-card';
    resolution?: LocalPreviewProposalStateV1['resolution'];
  }> = {},
) {
  const core = {
    kind: 'component' as const,
    id: 'daoyuan.core',
    version: '5.3.0',
    addressable: true,
    required: true,
    implementation: null,
    entries: [],
    diagnostics: [],
  };
  const actual = deepFreezeLocalPreviewValue({
    ...actualState(),
    cardContext: options.cardContext ?? 'exact',
    coreVersion: options.cardContext === 'unsupported-card' ? null : '5.3.0',
    availableComponents: [core],
    components: [core],
    packages: mods.map(({ id }) => ({ ...actualState().packages[0]!, id })),
  });
  const index = deepFreezeLocalPreviewValue({
    ...registryIndex(),
    current: {
      schemaVersion: 2,
      cardManifests: [{
        coreVersion: '5.3.0',
        components: [{ id: core.id, displayName: 'Core', dependencies: {}, conflicts: {} }],
      }],
      packages: mods.map((mod) => ({
        packageId: mod.id,
        availability: 'available',
        releases: [{
          version: '1.0.0',
          displayName: mod.name,
          dependencies: mod.dependencies ?? {},
          conflicts: mod.conflicts ?? {},
        }],
      })),
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
  const initial = createLocalPreviewProposalStateV1(actual);
  return createLocalPreviewProjectionV1({
    registryIndex: index,
    actual,
    proposalState: options.resolution ? { ...initial, resolution: options.resolution } : initial,
    closure: null,
    packageContent: new Map(),
    packageIntents: new Map(),
    sessionRevision: 1,
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    tavernSourcePlanRejection: null,
    missingActualReason: 'pending-card-context',
  });
}

describe('LocalPreviewDiagnosticOverlay resolution explanations', () => {
  it('lists all known incompatible MOD versions even when the solver only explains one', () => {
    const mods = Array.from({ length: 7 }, (_, index): TestMod => ({
      id: `mod:daoyuan.incompatible_${index}`,
      name: `MOD ${index + 1}`,
      dependencies: { 'daoyuan.core': `~5.${index + 4}.0` },
    }));
    const projection = relationProjection(mods, {
      resolution: {
        status: 'unsatisfiable',
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
        incompleteReason: null,
        reasons: [{
          schemaVersion: 1,
          kind: 'dependency',
          sourceNodeId: mods[0]!.id,
          sourceVersions: ['1.0.0'],
          targetNodeId: 'daoyuan.core',
          ranges: ['~5.4.0'],
          allowedVersions: [],
        }],
      },
    });
    render(<LocaleProvider><LocalPreviewDiagnosticOverlay graph={projection.graph} overlay={projection.overlay} /></LocaleProvider>);

    const findings = within(screen.getByRole('list', { name: 'Confirmed version and conflict issues' }));
    for (const [index, mod] of mods.entries()) {
      expect(findings.getByText(new RegExp(`${mod.name} v1\\.0\\.0.*Core.*~5\\.${index + 4}\\.0.*v5\\.3\\.0`, 'u'))).toBeVisible();
    }

    act(() => setClientLocale('zh'));
    try {
      const translated = within(screen.getByRole('list', { name: '已确认的版本与冲突问题' }));
      expect(translated.getByText(/MOD 7 v1\.0\.0.*需要Core.*~5\.10\.0.*v5\.3\.0/u)).toBeVisible();
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('shows independent and overlapping conflict pairs with both matching declaration directions', () => {
    const projection = relationProjection([{
      id: 'mod:daoyuan.a', name: 'MOD A',
      conflicts: { 'mod:daoyuan.b': '^1.0.0', 'mod:daoyuan.c': '~1.0.0' },
    }, {
      id: 'mod:daoyuan.b', name: 'MOD B', conflicts: { 'mod:daoyuan.a': '>=1.0.0' },
    }, {
      id: 'mod:daoyuan.c', name: 'MOD C', conflicts: { 'mod:daoyuan.d': '^1.0.0' },
    }, {
      id: 'mod:daoyuan.d', name: 'MOD D', conflicts: { 'mod:daoyuan.c': '>=2.0.0' },
    }]);
    render(<LocalPreviewDiagnosticOverlay graph={projection.graph} overlay={projection.overlay} />);

    const findings = within(screen.getByRole('list', { name: 'Confirmed version and conflict issues' }));
    const reciprocal = findings.getByText(/MOD A v1\.0\.0.*MOD B v1\.0\.0.*\^1\.0\.0/u);
    expect(reciprocal).toHaveTextContent(/MOD B v1\.0\.0.*MOD A v1\.0\.0.*>=1\.0\.0/u);
    expect(findings.getByText(/MOD A v1\.0\.0.*MOD C v1\.0\.0.*~1\.0\.0/u)).toBeVisible();
    expect(findings.getByText(/MOD C v1\.0\.0.*MOD D v1\.0\.0.*\^1\.0\.0/u)).toBeVisible();
    expect(findings.queryByText(/>=2\.0\.0/u)).not.toBeInTheDocument();
  });

  it('identifies a missing dependency without inventing a selected version or exposing its ID', () => {
    const missingId = 'mod:daoyuan.not_installed';
    const projection = relationProjection([{
      id: 'mod:daoyuan.a', name: 'MOD A', dependencies: { [missingId]: '^2.0.0' },
    }]);
    render(<LocalPreviewDiagnosticOverlay graph={projection.graph} overlay={projection.overlay} />);

    const findings = screen.getByRole('list', { name: 'Confirmed version and conflict issues' });
    expect(findings).toHaveTextContent(/MOD A v1\.0\.0.*\^2\.0\.0.*not selected/u);
    expect(findings).not.toHaveTextContent(missingId);
  });

  it('keeps unverified core relations out of confirmed issues while showing verified MOD conflicts', () => {
    const projection = relationProjection([{
      id: 'mod:daoyuan.a', name: 'MOD A',
      dependencies: { 'daoyuan.core': '~5.4.0' },
      conflicts: { 'mod:daoyuan.b': '^1.0.0' },
    }, { id: 'mod:daoyuan.b', name: 'MOD B' }], { cardContext: 'unsupported-card' });
    render(<LocalPreviewDiagnosticOverlay graph={projection.graph} overlay={projection.overlay} />);
    fireEvent.click(screen.getByRole('button', { name: /Expand/u }));

    const findings = screen.getByRole('list', { name: 'Confirmed version and conflict issues' });
    expect(findings).toHaveTextContent(/MOD A v1\.0\.0.*conflicts with MOD B v1\.0\.0/u);
    expect(findings).not.toHaveTextContent(/Core|~5\.4\.0/u);
  });

  it('localizes projected explanations and impact labels without exposing package IDs', () => {
    const actual = actualState();
    const initial = createLocalPreviewProposalStateV1(actual);
    const proposalState = deepFreezeLocalPreviewValue({
      ...initial,
      resolution: {
        status: 'unsatisfiable' as const,
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE' as const],
        incompleteReason: null,
        reasons: [{
          schemaVersion: 1 as const,
          kind: 'no-versions' as const,
          nodeId: UNKNOWN_PACKAGE_ID,
          allowedVersions: [],
        }],
      },
    });
    const projection = createLocalPreviewProjectionV1({
      registryIndex: registryIndex(),
      actual,
      proposalState,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    render(
      <LocaleProvider>
        <LocalPreviewDiagnosticOverlay
          graph={projection.graph}
          overlay={projection.overlay}
        />
      </LocaleProvider>,
    );

    const status = screen.getByRole('status');
    try {
      expect(within(status).getByText("Impact: Unrecognized extension")).toBeInTheDocument();
      expect(status).toHaveTextContent(/Unrecognized extension.*has no available version/u);
      expect(status).not.toHaveTextContent(UNKNOWN_PACKAGE_ID);

      act(() => setClientLocale('zh'));

      expect(within(status).getByText('影响：未识别的扩展')).toBeInTheDocument();
      expect(status).toHaveTextContent(/未识别的扩展.*没有可选版本/u);
      expect(status).not.toHaveTextContent(/Unrecognized|available version/u);
      expect(status).not.toHaveTextContent(UNKNOWN_PACKAGE_ID);
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('keeps a graphless removed package ID out of the projected diff heading', () => {
    const projection = createLocalPreviewProjectionV1({
      registryIndex: registryIndex(),
      actual: actualState(),
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map([[UNKNOWN_PACKAGE_ID, {
        operation: 'remove' as const,
        version: null,
      }]]),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    const { container } = render(
      <LocalPreviewUnifiedDiff diff={projection.diff} />,
    );

    expect(within(container).getByRole('heading', {
      name: "Unrecognized extension",
    })).toBeInTheDocument();
    expect(container).not.toHaveTextContent(UNKNOWN_PACKAGE_ID);
  });
});

/** @vitest-environment jsdom */

import {
  act,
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

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  createLocalPreviewProposalStateV1,
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@daoyuan/previewer/domain';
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

describe('LocalPreviewDiagnosticOverlay resolution explanations', () => {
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
          nodes={projection.graph.nodes}
          overlay={projection.overlay}
          verdict={projection.graph.verdict}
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

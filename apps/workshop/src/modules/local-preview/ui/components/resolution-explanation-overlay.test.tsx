/** @vitest-environment jsdom */

import {
  render,
  screen,
  within,
} from '@testing-library/react';
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';

vi.mock('@/modules/registry/domain', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/registry/domain')
  >();
  return { ...actual, requireVerifiedRegistryIndex: (input: unknown) => input };
});

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  createLocalPreviewProposalStateV1,
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';
import { createLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';

import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import { LocalPreviewUnifiedDiff } from './LocalPreviewUnifiedDiff';

const UNKNOWN_PACKAGE_ID =
  'mod:pub_v1_cccccccccccccccccccccccccccccccc.unknown_extension';

function actualState(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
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
  it('keeps an unknown visible package ID out of the complete projected status copy', () => {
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
      tavernSourcePlanReady: false,
      missingActualReason: 'pending-card-context',
    });

    render(
      <LocalPreviewDiagnosticOverlay
        nodes={projection.graph.nodes}
        overlay={projection.overlay}
      />,
    );

    const status = screen.getByRole('status');
    expect(within(status).getByText('影响：未识别的扩展')).toBeInTheDocument();
    expect(status).toHaveTextContent(
      '“未识别的扩展”在当前锁定、移除和版本要求下没有可选版本。',
    );
    expect(status).not.toHaveTextContent(UNKNOWN_PACKAGE_ID);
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
      tavernSourcePlanReady: false,
      missingActualReason: 'pending-card-context',
    });

    const { container } = render(
      <LocalPreviewUnifiedDiff diff={projection.diff} />,
    );

    expect(within(container).getByRole('heading', {
      name: '未识别的扩展',
    })).toBeInTheDocument();
    expect(container).not.toHaveTextContent(UNKNOWN_PACKAGE_ID);
  });
});

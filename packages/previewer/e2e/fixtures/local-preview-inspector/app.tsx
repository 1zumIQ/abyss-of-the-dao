import { createRoot } from 'react-dom/client';

import { LocalPreviewNodeInspector } from '@daoyuan/previewer/ui/components';
import type {
  LocalPreviewInteractionEntryContentDetailV1,
  LocalPreviewInteractionNodeV1,
} from '@daoyuan/previewer/view-model';

import 'tailwindcss/preflight.css';
import './fixture.css';

const node: LocalPreviewInteractionNodeV1 = {
  nodeId: 'package:dlc:daoyuan.scrolling',
  kind: 'package',
  ownerId: 'dlc:daoyuan.scrolling',
  label: { kind: 'named', name: '滚动测试包' },
  packageType: 'dlc',
  versions: { installed: '1.0.0', next: '1.0.0' },
  membership: { installed: true, next: true },
  hardPinned: false,
  hardExcluded: false,
  canPinVersion: false,
  canChangeMembership: false,
  required: false,
  runtimeStatus: { installed: 'enabled', next: 'enabled' },
  editable: true,
  canResetSwitchDefaults: false,
  canRestoreAllOriginal: false,
  contentStatus: 'modified',
  notice: null,
  entries: Array.from({ length: 18 }, (_, index) => ({
    entryId: `entry_01890d57-02d8-7cc1-98a1-${String(index).padStart(12, '0')}`,
    title: `条目 ${index + 1}`,
    kind: 'character',
    enabled: { installed: true, next: true, default: true },
    notRunning: false,
    replacesLocalContent: false,
    editable: true,
    canResetSwitchDefault: false,
    content: {
      installedStatus: 'modified', nextStatus: 'modified', changedFromInstalled: false,
      detailAvailable: true, canRestoreOriginal: false,
    },
  })),
};

const preview = Array.from({ length: 30 }, (_, index) => `Line ${index + 1}`).join('\n');
const value = { status: 'value' as const, preview, utf8Bytes: new TextEncoder().encode(preview).byteLength, truncated: false };
const apply = async () => true;
const loadDetail = async ({ entryId }: { entryId: string }): Promise<LocalPreviewInteractionEntryContentDetailV1> => {
  if (new URLSearchParams(window.location.search).has('hold-details')) {
    const response = await fetch(`/fixture/entry-detail?entryId=${entryId}`);
    if (!response.ok) throw new Error('Fixture detail unavailable');
  }
  return {
  schemaVersion: 1,
  packageId: node.ownerId,
  version: '1.0.0',
  availability: 'available',
  entry: {
    detailId: entryId, entryId, kind: 'character', title: '条目内容',
    actualContentStatus: 'modified-package-content', proposedContentStatus: 'modified-package-content',
    contentChangedFromActual: false, actualEnabled: true, proposedEnabled: true, defaultEnabled: true,
    switchChangedFromActual: false, diagnostics: [],
  },
  fields: [{
    fieldId: 'character.worldbook.content', label: "Content",
    actual: value, original: value, proposed: value,
    actualChangedFromOriginal: true, proposedChangedFromOriginal: true,
    proposedChangedFromActual: false, truncated: false,
  }],
  truncated: false,
  usage: { fields: 1, previewUtf8Bytes: value.utf8Bytes * 3 },
  };
};

createRoot(document.getElementById('root')!).render(
  <main>
    <h1>Local preview</h1>
    <div aria-label="Supporting text surfaces" role="group">
      {['bg', 'panel', 'panel-soft', 'panel-raised', 'panel-hover'].map((surface) => (
        <span key={surface} style={{ color: 'var(--text-faint)', backgroundColor: `var(--${surface})` }}>
          Supporting hint {surface}
        </span>
      ))}
    </div>
    <div className="fixture-column">
      <LocalPreviewNodeInspector
        applyPackageContentAction={apply}
        applySwitchAction={apply}
        loadEntryContentDetail={loadDetail}
        node={node}
        setPackageIntent={apply}
      />
    </div>
  </main>,
);

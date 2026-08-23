'use client';

import { Workflow } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import {
  WorkshopModal,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import {
  isWorkshopConfigurationPath,
  workshopPreviewSessionStatus,
} from './presentation';
import { WorkshopPreviewPanelContent } from './WorkshopPreviewPanelContent';
import {
  WorkshopPreviewPanelDetailsLazy,
} from './WorkshopPreviewPanelDetailsLazy';
import { useRepairFeedback } from './useRepairFeedback';
import styles from './workshop-preview-panel.module.css';

type WorkshopPreviewPanelState = Readonly<{
  expanded: boolean;
  observedPreviewState: WorkshopPreviewContextValue['state'];
}>;

export function WorkshopPreviewPanel() {
  const pathname = usePathname() ?? '';
  const preview = useWorkshopPreview();
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [panelState, setPanelState] = useState<WorkshopPreviewPanelState>(() => ({
    expanded: preview.state.packageIntentDirection === 'install',
    observedPreviewState: preview.state,
  }));
  const repairFeedback = useRepairFeedback();

  if (panelState.observedPreviewState !== preview.state) {
    setPanelState({
      expanded: preview.state.packageIntentDirection === 'install'
        ? true
        : panelState.expanded,
      observedPreviewState: preview.state,
    });
  }

  if (isWorkshopConfigurationPath(pathname)) return null;

  const status = workshopPreviewSessionStatus(preview.state);

  return (
    <>
      <MobileShellTopBarActions>
        <button
          type="button"
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          aria-label="打开依赖预览"
          title="打开依赖预览"
          onClick={() => {
            void preview.actions.start();
            setMobilePreviewOpen(true);
          }}
        >
          <Workflow aria-hidden="true" />
        </button>
      </MobileShellTopBarActions>

      <WorkshopModal open={mobilePreviewOpen} onOpenChange={setMobilePreviewOpen}>
        <WorkshopModalContent
          className={styles.mobileModal}
          closeLabel="关闭依赖预览"
        >
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>依赖预览</WorkshopModalTitle>
            <WorkshopModalDescription>
              {repairFeedback.message ?? `${status.label} · ${status.detail}`}
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody className={styles.mobileModalBody}>
            <WorkshopPreviewPanelDetailsLazy
              graphClassName={styles.mobileModalGraph}
              onRepairFeedback={repairFeedback.report}
              preview={preview}
              showFullPreviewAction
              showPreviewActions
            />
          </WorkshopOverlayBody>
        </WorkshopModalContent>
      </WorkshopModal>

      <WorkshopPreviewPanelContent
        expanded={panelState.expanded}
        onExpandedChange={(expanded) => {
          if (expanded) void preview.actions.start();
          setPanelState((current) => ({ ...current, expanded }));
        }}
        preview={preview}
      />
    </>
  );
}

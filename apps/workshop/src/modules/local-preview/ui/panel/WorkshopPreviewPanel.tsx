'use client';

import { Workflow } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session';
import {
  WorkshopModal,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui';

import { isWorkshopConfigurationPath } from './presentation';
import { WorkshopPreviewPanelContent } from './WorkshopPreviewPanelContent';
import { WorkshopPreviewPanelDetails } from './WorkshopPreviewPanelDetails';
import { workshopPreviewSessionStatus } from './presentation';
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
    expanded: preview.state.transition === 'intent-updated',
    observedPreviewState: preview.state,
  }));

  if (panelState.observedPreviewState !== preview.state) {
    setPanelState({
      expanded: preview.state.transition === 'intent-updated'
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
          className={`c-mobile-topbar__action ${styles.mobileTrigger}`}
          aria-label="打开依赖预览"
          title="打开依赖预览"
          onClick={() => setMobilePreviewOpen(true)}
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
              {status.label} · {status.detail}
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody className={styles.mobileModalBody}>
            <WorkshopPreviewPanelDetails
              graphClassName={styles.mobileModalGraph}
              preview={preview}
            />
          </WorkshopOverlayBody>
        </WorkshopModalContent>
      </WorkshopModal>

      <WorkshopPreviewPanelContent
        expanded={panelState.expanded}
        onExpandedChange={(expanded) => {
          setPanelState((current) => ({ ...current, expanded }));
        }}
        preview={preview}
      />
    </>
  );
}

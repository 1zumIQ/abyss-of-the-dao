import {
  localPreviewAnalysisPresentationV1,
} from '@/modules/local-preview/ui/view-model';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

export type WorkshopPreviewState = WorkshopPreviewContextValue['state'];

export type WorkshopPreviewSessionStatus = Readonly<{
  label: string;
  detail: string;
}>;

export type WorkshopPreviewHeaderStat = Readonly<{
  label: string;
  value: string;
}>;

export function workshopPreviewSessionStatus(
  state: WorkshopPreviewState,
): WorkshopPreviewSessionStatus {
  if (state.analysis.status === 'verdict') {
    return {
      label: state.analysis.verdict === 'invalid'
        ? '需要处理'
        : '检查通过',
      detail: state.analysis.verdict === 'valid-with-warnings'
        ? state.projection.overlay.title
        : state.projection.overlay.description,
    };
  }
  const presentation = localPreviewAnalysisPresentationV1[
    state.analysis.reason
  ];
  return {
    label: presentation.title,
    detail: presentation.description,
  };
}

export function workshopPreviewCardStatus(state: WorkshopPreviewState): string {
  if (!state.card) return '尚未选择';
  if (state.card.status === 'exact') return '已读取';
  if (state.card.status === 'unsupported-card') return '暂不支持完整检查';
  return '已读取角色卡';
}

export function workshopPreviewHeaderStats(
  state: WorkshopPreviewState,
): readonly WorkshopPreviewHeaderStat[] {
  let installed = 0;
  let adjustments = 0;
  let locked = 0;
  let removed = 0;
  for (const selection of state.projection.packages) {
    if (selection.actual) installed += 1;
    if (selection.intent !== null) adjustments += 1;
    if (selection.hardPinned) locked += 1;
    if (selection.intent?.operation === 'remove') removed += 1;
  }
  return Object.freeze([
    { label: '角色卡', value: workshopPreviewCardStatus(state) },
    {
      label: '核心',
      value: state.card?.coreVersion ? `v${state.card.coreVersion}` : '待确认',
    },
    { label: '已安装', value: String(installed) },
    { label: '调整', value: String(adjustments) },
    { label: '锁定', value: String(locked) },
    { label: '移除', value: String(removed) },
  ]);
}

export function isWorkshopConfigurationPath(pathname: string): boolean {
  return pathname === '/workshop/configurations';
}

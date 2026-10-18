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
  if (state.analysis.status === 'checking') {
    return {
      label: '正在检查',
      detail: '正在更新预览…',
    };
  }
  if (state.analysis.status === 'verdict') {
    return {
      label: state.analysis.verdict === 'valid'
        ? '检查通过'
        : state.analysis.verdict === 'valid-with-warnings'
          ? '检查通过'
          : '需要处理',
      detail: state.analysis.verdict === 'valid-with-warnings'
        ? state.projection.overlay.title
        : state.projection.overlay.description,
    };
  }
  if (state.analysis.reason === 'pending-card-context') {
    return {
      label: '等待角色卡',
      detail: '选择角色卡后即可开始。',
    };
  }
  if (state.analysis.reason === 'unsupported-card') {
    return {
      label: '暂不支持检查',
      detail: '已读取角色卡，但暂时无法检查兼容性。',
    };
  }
  if (state.analysis.reason === 'snapshot-expired') {
    return {
      label: '需要刷新',
      detail: '内容已更新，请刷新页面后重新选择角色卡。',
    };
  }
  if (state.analysis.reason === 'ended-reload-required') {
    return {
      label: '预览已结束',
      detail: '请刷新页面后重新选择角色卡。',
    };
  }
  if (state.analysis.reason === 'check-incomplete') {
    return {
      label: '检查未完成',
      detail: '请重试。',
    };
  }
  if (state.analysis.reason !== 'initializing') return {
    label: state.projection.overlay.title,
    detail: state.projection.overlay.description,
  };
  return {
    label: '正在准备',
    detail: '正在准备预览。',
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
  return Object.freeze([
    { label: '角色卡', value: workshopPreviewCardStatus(state) },
    {
      label: '核心',
      value: state.card?.coreVersion ? `v${state.card.coreVersion}` : '待确认',
    },
    { label: '已安装', value: String(state.installedReleases.length) },
    { label: '调整', value: String(state.packageIntents.length) },
    { label: '锁定', value: String(state.locks) },
    { label: '移除', value: String(state.exclusions) },
  ]);
}

export function isWorkshopConfigurationPath(pathname: string): boolean {
  return pathname === '/workshop/configurations'
    || pathname.startsWith('/workshop/configurations/');
}

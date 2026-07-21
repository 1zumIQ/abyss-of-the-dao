import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

export type WorkshopPreviewState = WorkshopPreviewContextValue['state'];

export type WorkshopPreviewSessionStatus = Readonly<{
  label: string;
  detail: string;
}>;

export function workshopPreviewSessionStatus(
  state: WorkshopPreviewState,
): WorkshopPreviewSessionStatus {
  if (state.analysis.status === 'checking') {
    return {
      label: '正在检查',
      detail: '正在本地读取和核对内容，完成前不会给出有效或无效结论。',
    };
  }
  if (state.analysis.status === 'verdict') {
    return {
      label: state.analysis.verdict === 'valid'
        ? '检查通过'
        : state.analysis.verdict === 'valid-with-warnings'
          ? '需要确认'
          : '需要处理',
      detail: state.projection.overlay.description,
    };
  }
  if (state.analysis.reason === 'pending-card-context') {
    return {
      label: '等待角色卡',
      detail: '选择本地角色卡后，才能检查组件和已安装内容。',
    };
  }
  if (state.analysis.reason === 'unsupported-card') {
    return {
      label: '暂不支持完整检查',
      detail: '仍可保留通用本地预览，但当前不能给出角色卡兼容结论。',
    };
  }
  if (state.analysis.reason === 'snapshot-expired') {
    return {
      label: '需要刷新',
      detail: '公开内容已经过期，现有预览只读保留。刷新后需要重新选择角色卡。',
    };
  }
  if (state.analysis.reason === 'ended-reload-required') {
    return {
      label: '会话已结束',
      detail: '本地内容已经清除，请刷新页面后重新选择角色卡。',
    };
  }
  if (state.analysis.reason === 'check-incomplete') {
    return {
      label: '检查未完成',
      detail: '本次检查没有形成完整结论，不会把中断误报为依赖冲突。',
    };
  }
  if (state.analysis.reason !== 'initializing') return {
    label: state.projection.overlay.title,
    detail: state.projection.overlay.description,
  };
  return {
    label: '正在准备',
    detail: '正在建立本地预览会话。角色卡内容不会离开当前设备。',
  };
}

export function workshopPreviewCardStatus(state: WorkshopPreviewState): string {
  if (!state.card) return '尚未选择';
  if (state.card.status === 'exact') return '已识别角色卡';
  if (state.card.status === 'unsupported-card') return '仅通用只读预览';
  return '通用只读预览';
}

export function isWorkshopConfigurationPath(pathname: string): boolean {
  return pathname === '/workshop/configurations'
    || pathname.startsWith('/workshop/configurations/');
}

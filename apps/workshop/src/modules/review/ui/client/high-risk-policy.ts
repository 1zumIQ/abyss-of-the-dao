import type {
  HighRiskConfirmationPolicy,
} from '@/modules/shell/ui/HighRiskConfirmDialog';

export function reviewDecisionConfirmationPolicy(
  action: 'approve' | 'reject',
  targetLabel: string,
): HighRiskConfirmationPolicy {
  if (action === 'approve') {
    return {
      title: '批准并启动发布？',
      confirmLabel: '确认批准并发布',
      targetLabel,
      consequence: '批准决定会永久保存，并自动开始一次发布',
      irreversibility: '批准后不能把这次提交改为驳回；后续发布失败只能按发布流程处理',
    };
  }
  return {
    title: '驳回并要求修订？',
    confirmLabel: '确认驳回',
    targetLabel,
    consequence: '驳回原因与精确反馈会永久保存，作者需要基于新修订继续提交',
    irreversibility: '驳回后不能把这次提交改为批准',
  };
}

export function publicationRetryConfirmationPolicy(
  targetLabel: string,
): HighRiskConfirmationPolicy {
  return {
    title: '登记新的发布重试？',
    confirmLabel: '确认重试发布',
    targetLabel,
    consequence: '系统会基于当前发布进度发起一次新的尝试，部分读取与构建步骤可能重复执行',
    irreversibility: '重试登记后不能撤销或删除这次尝试',
  };
}

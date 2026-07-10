import type { ApplauseCharacterSnapshot } from './client-store';

const fullFormatter = new Intl.NumberFormat('zh-CN');

export type ApplauseDisplayValue = {
  kind: 'total' | 'optimistic' | 'loading' | 'failed';
  numericValue?: number;
  text: string;
};

export function formatFullApplauseCount(value: number): string {
  return fullFormatter.format(value);
}

export function getApplauseDisplayValue(
  snapshot: Pick<ApplauseCharacterSnapshot, 'displayTotal' | 'optimisticDelta' | 'readState'>,
): ApplauseDisplayValue {
  if (snapshot.displayTotal !== undefined) {
    return {
      kind: 'total',
      numericValue: snapshot.displayTotal,
      text: formatFullApplauseCount(snapshot.displayTotal),
    };
  }
  if (snapshot.optimisticDelta > 0) {
    return {
      kind: 'optimistic',
      numericValue: snapshot.optimisticDelta,
      text: `+${formatFullApplauseCount(snapshot.optimisticDelta)}`,
    };
  }
  if (snapshot.readState === 'failed') return { kind: 'failed', text: '—' };
  return { kind: 'loading', text: '…' };
}

export function formatApplauseAnnouncement(display: ApplauseDisplayValue): string {
  if (display.kind === 'total' && display.numericValue !== undefined) {
    return `当前共 ${formatFullApplauseCount(display.numericValue)} 次点赞`;
  }
  if (display.kind === 'optimistic' && display.numericValue !== undefined) {
    return `本次已点赞 ${formatFullApplauseCount(display.numericValue)} 次，总数正在确认`;
  }
  if (display.kind === 'failed') return '暂时无法读取点赞数';
  return '点赞数正在读取';
}

export function applauseDisplayEquals(left: ApplauseDisplayValue, right: ApplauseDisplayValue): boolean {
  return left.kind === right.kind
    && left.numericValue === right.numericValue
    && left.text === right.text;
}

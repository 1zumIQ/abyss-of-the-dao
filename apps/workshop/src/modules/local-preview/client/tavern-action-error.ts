'use client';

import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  type WorkshopTavernFailureDiagnosticV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernSessionTerminatedError,
} from './workshop-preview-errors';

export type WorkshopTavernAction =
  | 'capture'
  | 'prepare'
  | 'apply'
  | 'cancel';

const actionLabels: Record<WorkshopTavernAction, string> = {
  capture: '读取当前角色',
  prepare: '准备应用',
  apply: '应用到 Tavern',
  cancel: '取消应用',
};

const controllerCodeMessages: Record<
  WorkshopTavernBridgeActionError['controllerCode'],
  string
> = {
  'apply-outcome-unknown':
    '等待酒馆确认超时，内容可能已部分应用。'
    + ' 请重新打开工坊并读取当前角色，确认结果后再操作。',
  busy: '另一个本地操作仍在进行。',
  cancelled: '本地操作已取消。',
  'host-incompatible': '本地 Tavern 数据无法安全读取。',
  'input-invalid': '本次操作的数据不完整或格式不受支持，请重新读取当前角色后重试。',
  'ownership-ambiguous': '无法确认哪些本地内容由道渊工坊管理。',
  'partial-apply': '写入中途失败，本地状态可能已部分改变；请重新读取当前角色后再继续。',
  replay: '本次操作已失效，不能重复执行。',
  'session-invalid': '本地 Tavern 会话已失效。',
  stale: '本地状态已变化，需要重新读取并预览。',
  'verification-failed': '安装内容或应用计划验证失败。',
  'write-failed': 'Tavern 写入未完成；请重新读取当前角色后再继续。',
};

const stageLabels: Record<
  WorkshopTavernFailureDiagnosticV1['stage'],
  string
> = {
  'character-session': '角色会话',
  'ownership-scan': '检查工坊安装记录',
  'content-projection': '读取当前角色内容',
  'action-input': '操作输入校验',
  'artifact-verification': '安装内容验证',
  'apply-preflight': '应用前复核',
  'apply-write': '本地写入',
  'apply-readback': '读取保存结果',
  'apply-final-verification': '最终状态核对',
};

const fieldLabels: Record<
  NonNullable<WorkshopTavernFailureDiagnosticV1['field']>,
  string
> = {
  'character-id': '当前角色标识',
  'card-name': '角色名称',
  'worldbook-bindings': '角色世界书绑定',
  'worldbook-names': '世界书索引',
  'worldbook-control-entry': '世界书中的工坊记录',
  'worldbook-entry': '世界书词条',
  'worldbook-entry.strategy.keys-secondary.logic': '世界书副关键词逻辑',
  'character-regex': '当前角色 Regex',
  'character-regex.identity': '当前角色 Regex 标识',
  'character-regex.placement': '当前角色 Regex 匹配位置',
  'character-regex.find-regex': '当前角色 Regex 查找表达式',
  'character-regex.replace-string': '当前角色 Regex 替换文本',
  'character-regex.substitute-mode': '当前角色 Regex 替换模式',
  'character-regex.depth': '当前角色 Regex 深度',
  plan: '应用计划',
  artifacts: '安装内容',
  'registry-snapshot': '版本目录校验信息',
  snapshot: '读取的角色数据',
  worldbook: '世界书',
  regexes: '角色 Regex',
};

const textLimitMiB = WORKSHOP_TAVERN_PROTOCOL_LIMITS.text / (1_024 * 1_024);

function formatDiagnostic(
  diagnostic: WorkshopTavernFailureDiagnosticV1 | undefined,
): string {
  if (diagnostic === undefined) return '';
  const field = diagnostic.field === undefined
    ? ''
    : `，字段：${fieldLabels[diagnostic.field]}`;
  const reason = diagnostic.reason === 'size-limit-exceeded'
    ? `，原因：单段文字超过 ${textLimitMiB} MiB 上限`
    : '';
  return ` 诊断阶段：${stageLabels[diagnostic.stage]}${field}${reason}。`;
}

export function presentWorkshopTavernActionError(
  action: WorkshopTavernAction,
  error: unknown,
): string {
  const actionLabel = actionLabels[action];
  if (error instanceof WorkshopTavernSessionTerminatedError) {
    return `${actionLabel}失败：Tavern 会话已结束，请重新打开 Workshop。`;
  }
  if (!(error instanceof WorkshopTavernBridgeActionError)) {
    return `${actionLabel}失败：操作未完成，请重试；`
      + '若会话已刷新，请重新打开 Workshop。';
  }
  const partial = error.partial
    && error.controllerCode !== 'partial-apply'
    && error.controllerCode !== 'apply-outcome-unknown'
    ? ' 本地状态可能已部分改变。'
    : '';
  const message = error.controllerCode === 'write-failed' && !error.partial
    ? '应用前检查未完成，本次尚未修改酒馆内容。请重新读取当前角色后再试。'
    : error.controllerCode === 'host-incompatible'
    && error.diagnostic?.stage === 'artifact-verification'
    ? '当前 Tavern 运行环境未能完成安全校验，本次尚未应用；请重试，'
      + '若仍失败，请提供诊断信息反馈问题。'
    : controllerCodeMessages[error.controllerCode];
  return `${actionLabel}失败：${message}`
    + formatDiagnostic(error.diagnostic)
    + partial;
}

export function shouldReportWorkshopTavernActionError(
  error: unknown,
): boolean {
  if (error instanceof WorkshopTavernSessionTerminatedError) return false;
  if (!(error instanceof WorkshopTavernBridgeActionError)) return true;
  switch (error.controllerCode) {
    case 'apply-outcome-unknown':
    case 'host-incompatible':
    case 'input-invalid':
    case 'partial-apply':
    case 'verification-failed':
    case 'write-failed':
      return true;
    case 'busy':
    case 'cancelled':
    case 'ownership-ambiguous':
    case 'replay':
    case 'session-invalid':
    case 'stale':
      return false;
  }
}

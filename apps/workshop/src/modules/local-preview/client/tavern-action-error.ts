'use client';

import {
  WORKSHOP_TAVERN_READ_LIMITS,
  type WorkshopTavernFailureDiagnostic,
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
  WorkshopTavernFailureDiagnostic['stage'],
  string
> = {
  'character-session': '角色会话',
  'ownership-scan': '检查工坊安装记录',
  'content-projection': '读取当前角色内容',
  'snapshot-encoding': '编码角色快照',
  'plan-validation': '核对应用计划',
  'target-materialization': '生成应用目标',
  'action-input': '操作输入校验',
  'artifact-verification': '安装内容验证',
  'apply-preflight': '应用前复核',
  'apply-write': '本地写入',
  'apply-readback': '读取保存结果',
  'apply-final-verification': '最终状态核对',
};

const fieldLabels: Record<
  NonNullable<WorkshopTavernFailureDiagnostic['field']>,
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

const reasonLabels: Record<NonNullable<WorkshopTavernFailureDiagnostic['reason']>, string> = {
  'size-limit-exceeded': '数据超过读取容量上限',
  'schema-invalid': '数据格式不符合要求',
  'host-capability-unavailable': '酒馆读取或保存能力不可用',
  'host-request-failed': '请求酒馆失败',
  'host-http-error': '酒馆返回失败状态',
  'host-response-invalid': '酒馆响应格式异常',
  'host-json-invalid': '酒馆响应无法解析为 JSON',
  'host-operation-timeout': '等待酒馆操作超时',
  'worldbook-binding-missing': '角色仍绑定已不存在的工坊世界书',
  'worldbook-missing': '目标世界书不存在',
  'worldbook-name-duplicate': '世界书索引中存在重复名称',
  'worldbook-response-invalid': '世界书数据结构异常',
  'worldbook-entry-invalid': '世界书词条结构异常',
  'settings-response-invalid': '酒馆设置结构异常',
  'settings-json-invalid': '酒馆设置无法解析为 JSON',
  'character-binding-record-duplicate': '当前角色存在重复绑定记录',
  'character-bindings-invalid': '角色绑定记录格式异常',
  'character-bindings-unsynchronized': '角色绑定尚未与保存结果同步',
  'character-changed': '读取期间当前角色发生变化',
  'character-unavailable': '当前角色不可用',
  'character-response-invalid': '已保存的角色数据结构异常',
  'snapshot-unavailable': '尚无可用的角色快照',
  'target-not-writable': '目标内容无法按计划安全写入',
  'artifact-invalid': '安装材料校验失败',
  CRYPTO_UNAVAILABLE: '安全校验能力不可用',
  CRYPTO_ALGORITHM_UNSUPPORTED: '当前环境不支持所需校验算法',
  CRYPTO_OPERATION_FAILED: '安全校验运算失败',
  'unexpected-error': '操作发生未分类异常',
};

function formatDiagnostic(
  diagnostic: WorkshopTavernFailureDiagnostic | undefined,
): string {
  if (diagnostic === undefined) return '';
  const field = diagnostic.field === undefined
    ? ''
    : `，字段：${fieldLabels[diagnostic.field]}`;
  const reason = diagnostic.reason === 'size-limit-exceeded'
    && (diagnostic.field === 'character-regex.find-regex' || diagnostic.field === 'character-regex.replace-string')
    ? `，原因：单段文字长度超过 ${WORKSHOP_TAVERN_READ_LIMITS.text} 个 UTF-16 代码单元上限`
    : diagnostic.reason === undefined ? '' : `，原因：${reasonLabels[diagnostic.reason]}`;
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
  if (
    error.controllerCode === 'partial-apply'
    && error.diagnostic?.stage === 'apply-final-verification'
  ) {
    const outcome = error.diagnostic.reason === undefined
      || error.diagnostic.reason === 'unexpected-error'
      ? '内容已写入，但最终核对发现本地状态随后有变化；'
      : '内容已写入，但最终核对未能完成；';
    return `${actionLabel}失败：${outcome}`
      + '请重新读取当前角色确认结果。'
      + formatDiagnostic(error.diagnostic);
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

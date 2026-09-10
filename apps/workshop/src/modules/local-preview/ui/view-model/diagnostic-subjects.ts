import type { LocalPreviewDiagnosticSubjectV1 } from '@/modules/local-preview/domain/actual-state';
import { matchesCardEntrySourceName } from '@/modules/local-preview/domain/card-entry-name';

import {
  localPreviewDiagnosticDetailMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';

function label(value: string | number | null): string {
  if (value === null) return '无法读取';
  const text = String(value);
  return text.length > 160 ? `${text.slice(0, 160)}…（已截短）` : text || '空名称';
}

const ownershipReasonLabels = {
  unbound: '尚未绑定到当前角色',
  'binding-count': '角色绑定记录数量不正确',
  'ledger-count': '安装记录数量不正确',
  'invalid-binding': '角色绑定记录损坏或版本不支持',
  'invalid-ledger': '安装记录损坏或版本不支持',
  'character-mismatch': '角色不匹配',
  'installation-mismatch': '安装编号不一致',
  'name-mismatch': '未绑定世界书的名称与安装记录不一致',
  'multiple-candidates': '多个世界书同时符合安装记录，无法唯一确定',
} as const;

/** Only locator and environment facts enter this bounded, local UI summary. */
export function presentLocalPreviewDiagnosticSubjects(
  subjects: readonly LocalPreviewDiagnosticSubjectV1[],
): Readonly<{ details: readonly string[]; omittedDetailCount: number }> {
  const details: string[] = [];
  let omittedDetailCount = 0;
  const add = (text: string) => {
    if (details.length === localPreviewViewModelProfileV1.diagnosticDetails) {
      omittedDetailCount += 1;
      return;
    }
    details.push(text.length > localPreviewDiagnosticDetailMaxLengthV1
      ? `${text.slice(0, localPreviewDiagnosticDetailMaxLengthV1 - 8)}…（已截短）`
      : text);
  };
  for (const subject of subjects) {
    switch (subject.kind) {
      case 'ownership':
        omittedDetailCount += subject.omittedCandidateCount;
        for (const candidate of subject.candidates) {
          // The owner already scoped these reasons to the actual identity rules.
          // A bound book's readable name need not match the generated name.
          add(`世界书「${label(candidate.worldbookName)}」${candidate.nameTruncated ? '（名称已截短）' : ''}：${candidate.bound ? '已绑定' : '未绑定'}到当前角色；角色绑定记录 ${candidate.bindingCount} 条（可读取 ${candidate.validBindingCount} 条），安装记录 ${candidate.ledgerCount} 条（可读取 ${candidate.validLedgerCount} 条）。${candidate.reasons.map(reason => ownershipReasonLabels[reason]).join('；')}。`);
        }
        break;
      case 'entry-locator': {
        const scope = subject.sourceType === 'worldbook' ? '主世界书' : '角色 Regex';
        const onlyCandidate = subject.candidates.length === 1 ? subject.candidates[0] : undefined;
        if (onlyCandidate?.sourceId === subject.expected.sourceId
          && matchesCardEntrySourceName(subject.sourceType, onlyCandidate.sourceName, subject.expected.sourceName)) {
          add(`${scope}「${label(onlyCandidate.sourceName)}」：读取位置第 ${onlyCandidate.sourceIndex + 1} 项，ID ${label(onlyCandidate.sourceId)}。`);
          break;
        }
        add(`${scope}「${label(subject.expected.sourceName)}」：预期 ID ${label(subject.expected.sourceId)}；${subject.candidates.length} 个候选。`);
        for (const candidate of subject.candidates) {
          const idMatch = candidate.sourceId === subject.expected.sourceId;
          const nameMatch = matchesCardEntrySourceName(subject.sourceType, candidate.sourceName, subject.expected.sourceName);
          add(`「${label(subject.expected.sourceName)}」候选：读取位置第 ${candidate.sourceIndex + 1} 项，名称「${label(candidate.sourceName)}」，ID ${label(candidate.sourceId)}；ID ${idMatch ? '匹配' : '不匹配'}、名称${nameMatch ? '匹配' : '不匹配'}。`);
        }
        break;
      }
      case 'extension':
        add(`插件 ${label(subject.id)}：当前版本 ${label(subject.version)}；要求 ${label(subject.versionRange)}。`);
        break;
      case 'regex-conflict':
        for (const name of subject.characterNames) {
          add(`角色 Regex「${label(name)}」与${subject.scope === 'global' ? '全局' : '预设'} Regex「${label(subject.externalName)}」使用相同 ID ${label(subject.id)}。`);
        }
        break;
      case 'runtime':
        add(`SillyTavern 当前版本 ${label(subject.version)}；支持范围 ${label(subject.versionRange)}。`);
        break;
    }
  }
  return { details, omittedDetailCount };
}

export function locatorDiagnosticTitle(
  subjects: readonly LocalPreviewDiagnosticSubjectV1[],
): string {
  const locators = subjects.filter((subject) => subject.kind === 'entry-locator');
  if (locators.length > 0 && locators.every(({ candidates }) => candidates.length === 1)) {
    return '条目 ID 与名称不一致';
  }
  if (locators.length > 0 && locators.every(({ candidates }) => candidates.length > 1)) {
    return '找到多个候选条目';
  }
  return '无法唯一定位条目';
}

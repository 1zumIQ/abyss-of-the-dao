import type {
  LocalPreviewInteractionEntryV1,
} from '@/modules/local-preview/ui/view-model';

import type { LocalPreviewStatusPointTone } from './LocalPreviewStatusPoint';

export function enabledLabel(value: boolean | null): string {
  if (value === true) return '已启用';
  if (value === false) return '已停用';
  return '待确认';
}

export function enabledTone(value: boolean | null): LocalPreviewStatusPointTone {
  if (value === true) return 'positive';
  if (value === false) return 'negative';
  return 'neutral';
}

export function contentStatusLabel(
  status: LocalPreviewInteractionEntryV1['content']['nextStatus'],
): string {
  if (status === 'exact') return '与原版一致';
  if (status === 'alternative') return '当前使用另一实现';
  if (status === 'modified') return '本地内容已修改';
  if (status === 'unverified-withdrawn') return '已撤回，无法确认内容';
  if (status === 'pending-verification') return '内容检查中';
  if (status === 'not-applicable') return '内容状态可用';
  return '内容无法确认';
}

/**
 * 条目卡展示标题:优先使用 PackageRelease 原始条目标题(worldbook comment /
 * regex scriptName,由 view-model 投影提供);缺失时退回从 entryId 派生
 * (`.<kind>.` 之后的段),再退回完整 id。
 */
export function entryTitle(entry: LocalPreviewInteractionEntryV1): string {
  if (entry.title !== null) return entry.title;
  const kindSeparator = `.${entry.kind}.`;
  const kindIndex = entry.entryId.indexOf(kindSeparator);
  if (kindIndex < 0) return entry.entryId;
  const title = entry.entryId.slice(kindIndex + kindSeparator.length);
  return title.length > 0 ? title : entry.entryId;
}

export type EntryFact = Readonly<{
  label: string;
  value: string;
  summary?: true;
}>;

/** 条目卡的简报事实:只展示与默认/原版有差异的轴;全部一致时折叠为单条摘要。 */
export function entryFacts(entry: LocalPreviewInteractionEntryV1): readonly EntryFact[] {
  const facts: EntryFact[] = [];
  const installed = entry.enabled.installed;
  const next = entry.enabled.next;
  const originalDefault = entry.enabled.default;

  if (installed !== next) {
    facts.push({
      label: '开关',
      value: `${enabledLabel(installed)} → ${enabledLabel(next)}`,
    });
  }
  if (
    originalDefault !== null
    && originalDefault !== next
    && (installed === next || originalDefault !== installed)
  ) {
    facts.push({
      label: '原版默认',
      value: enabledLabel(originalDefault),
    });
  }
  if (entry.content.installedStatus !== entry.content.nextStatus) {
    facts.push({
      label: '内容',
      value: `${contentStatusLabel(entry.content.installedStatus)} → ${
        contentStatusLabel(entry.content.nextStatus)
      }`,
    });
  } else if (entry.content.nextStatus !== 'exact') {
    facts.push({
      label: '内容',
      value: contentStatusLabel(entry.content.nextStatus),
    });
  }

  if (facts.length > 0) return facts;
  return [{
    label: '状态',
    value: originalDefault !== null && originalDefault === next
      ? '与原版一致'
      : '内容与原版一致',
    summary: true,
  }];
}

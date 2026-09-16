'use client';

import {
  BookOpen,
  CheckSquare,
  FileText,
  GitCompare,
  Images,
  Library,
  Paintbrush,
  ShieldCheck,
} from 'lucide-react';
import type {
  ReviewSubmissionDetailTransportV2,
} from '@/modules/review/domain';

export interface ReviewIndexNavProps {
  summary: ReviewSubmissionDetailTransportV2['contentSummary'];
  validationCount: number;
  diffCount: number;
}

/**
 * 内容索引条:与 package release 页一致,点击仅滚动到对应分区锚点
 * (整页平铺,不再排他卸载其它分区)。
 */
export function ReviewIndexNav({
  diffCount,
  summary,
  validationCount,
}: Readonly<ReviewIndexNavProps>) {
  const items = [
    {
      anchor: 'review-section-validation',
      count: validationCount,
      icon: ShieldCheck,
      label: '校验报告',
    },
    {
      anchor: 'review-section-diff',
      count: diffCount,
      icon: GitCompare,
      label: '变更差异',
    },
    ...((summary?.assetCount ?? 0) > 0
      ? [{
          anchor: 'review-section-assets',
          count: summary.assetCount,
          icon: Images,
          label: '图片资源',
        }]
      : []),
    ...(summary?.hasReadme
      ? [{
          anchor: 'review-section-readme',
          count: null,
          icon: FileText,
          label: 'README',
        }]
      : []),
    {
      anchor: 'review-section-entries',
      count: summary?.entryCount ?? 0,
      icon: BookOpen,
      label: '条目',
    },
    ...((summary?.styleCount ?? 0) > 0
      ? [{
          anchor: 'review-section-styles',
          count: summary.styleCount,
          icon: Paintbrush,
          label: '样式',
        }]
      : []),
    ...((summary?.openingPresetCount ?? 0) > 0
      ? [{
          anchor: 'review-section-presets',
          count: summary.openingPresetCount,
          icon: Library,
          label: '开局预设',
        }]
      : []),
    {
      anchor: 'review-section-decision',
      count: null,
      icon: CheckSquare,
      label: '审核决定',
    },
  ];

  return (
    <nav aria-label="审核分区与内容构成" className="c-pub-index">
      {items.map(({ anchor, count, icon: Icon, label }) => (
        <a className="c-pub-index__item" href={`#${anchor}`} key={anchor}>
          <Icon aria-hidden="true" className="c-pub-index__icon" />
          {count !== null ? <strong>{count}</strong> : <strong className="c-faint">—</strong>}
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

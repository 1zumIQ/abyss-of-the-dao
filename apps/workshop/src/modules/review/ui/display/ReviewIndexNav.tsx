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
  ReviewSubmissionSectionQueryV2,
} from '@/modules/review/domain';

export interface ReviewIndexNavProps {
  summary: ReviewSubmissionDetailTransportV2['contentSummary'];
  validationCount: number;
  diffCount: number;
  onSelectSection?: (query: ReviewSubmissionSectionQueryV2) => void;
}

export function ReviewIndexNav({
  summary,
  validationCount,
  diffCount,
  onSelectSection,
}: Readonly<ReviewIndexNavProps>) {
  const items: {
    label: string;
    count?: number;
    anchor: string;
    icon: typeof BookOpen;
    query?: ReviewSubmissionSectionQueryV2;
  }[] = [
    {
      label: '校验报告',
      count: validationCount,
      anchor: '#review-section-validation',
      icon: ShieldCheck,
    },
    {
      label: '变更差异',
      count: diffCount,
      anchor: '#review-section-diff',
      icon: GitCompare,
    },
    {
      label: '条目',
      count: summary?.entryCount ?? 0,
      anchor: '#review-section-content',
      icon: BookOpen,
      query: { kind: 'entries', offset: 0 },
    },
    ...(summary?.hasReadme
      ? [
          {
            label: 'README',
            anchor: '#review-section-content',
            icon: FileText,
            query: { kind: 'readme' } as const,
          },
        ]
      : []),
    ...((summary?.assetCount ?? 0) > 0
      ? [
          {
            label: '图片资源',
            count: summary.assetCount,
            anchor: '#review-section-content',
            icon: Images,
            query: { kind: 'assets', offset: 0 } as const,
          },
        ]
      : []),
    ...((summary?.styleCount ?? 0) > 0
      ? [
          {
            label: '样式',
            count: summary.styleCount,
            anchor: '#review-section-content',
            icon: Paintbrush,
            query: { kind: 'styles', offset: 0 } as const,
          },
        ]
      : []),
    ...((summary?.openingPresetCount ?? 0) > 0
      ? [
          {
            label: '开局预设',
            count: summary.openingPresetCount,
            anchor: '#review-section-content',
            icon: Library,
            query: { kind: 'opening-presets', offset: 0 } as const,
          },
        ]
      : []),
    {
      label: '审核决定',
      anchor: '#review-section-decision',
      icon: CheckSquare,
    },
  ];

  return (
    <nav aria-label="审核分区与内容构成" className="c-pub-index">
      {items.map(({ anchor, count, icon: Icon, label, query }) => (
        <a
          className="c-pub-index__item"
          href={anchor}
          key={`${label}-${anchor}`}
          onClick={() => {
            if (query && onSelectSection) {
              onSelectSection(query);
            }
          }}
        >
          <Icon aria-hidden="true" className="c-pub-index__icon" />
          {count !== undefined ? <strong>{count}</strong> : <strong className="c-faint">—</strong>}
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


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
  ReviewSubmissionDetailTransportV3,
} from '@/modules/review/domain';

export interface ReviewIndexNavProps {
  summary: ReviewSubmissionDetailTransportV3['contentSummary'];
  validationCount: number;
  diffCount: number;
}

/** Content index matches the release page. Links scroll to mounted section anchors without unmounting other sections. */
export function ReviewIndexNav({
  diffCount,
  summary,
  validationCount,
}: Readonly<ReviewIndexNavProps>) {
  const translateCopy = useTranslations(messages);
  const items = [
    {
      anchor: 'review-section-validation',
      count: validationCount,
      icon: ShieldCheck,
      label: translateCopy("reviewindexnav.validationReport"),
    },
    {
      anchor: 'review-section-diff',
      count: diffCount,
      icon: GitCompare,
      label: translateCopy("reviewindexnav.changeDiff"),
    },
    ...((summary?.assetCount ?? 0) > 0
      ? [{
          anchor: 'review-section-assets',
          count: summary.assetCount,
          icon: Images,
          label: translateCopy("reviewindexnav.imageAsset"),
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
      label: translateCopy("reviewdiffsummary.entry"),
    },
    ...((summary?.styleCount ?? 0) > 0
      ? [{
          anchor: 'review-section-styles',
          count: summary.styleCount,
          icon: Paintbrush,
          label: translateCopy("reviewindexnav.style"),
        }]
      : []),
    ...((summary?.openingPresetCount ?? 0) > 0
      ? [{
          anchor: 'review-section-presets',
          count: summary.openingPresetCount,
          icon: Library,
          label: translateCopy("reviewindexnav.openingPresets"),
        }]
      : []),
    {
      anchor: 'review-section-decision',
      count: null,
      icon: CheckSquare,
      label: translateCopy("reviewdecision.reviewDecision"),
    },
  ];

  return (
    <nav aria-label={translateCopy("reviewindexnav.reviewSectionsAndContent")} className="c-pub-index">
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

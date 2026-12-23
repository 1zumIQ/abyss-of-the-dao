'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { isHistoricalCardComponentId } from '@daoyuan/domain/resolution/historical-relations';
import { Badge } from '@daoyuan/ui/badge';

import type { ReviewRelationsSummaryTransportV1 } from '@daoyuan/review/domain';
import {
  ReviewSection,
  type ReviewSectionVariant,
} from '@daoyuan/review/ui/display/ReviewSection';

export function RelationsPanel({
  relations,
  variant = 'panel',
}: Readonly<{
  relations?: ReviewRelationsSummaryTransportV1;
  variant?: ReviewSectionVariant;
}>) {
  const translateCopy = useTranslations(messages);
  if (!relations) return null;
  const groups = [
    [translateCopy("relationspanel.dependency"), relations.dependencies],
    [translateCopy("relationspanel.conflict"), relations.conflicts],
  ] as const;
  const depCount = relations.dependencies.length;
  const conflictCount = relations.conflicts.length;

  return (
    <ReviewSection
      actions={(
        <span className="c-panel__meta">
          {depCount} {translateCopy(depCount === 1 ? "relationspanel.dependenciesOne" : "relationspanel.dependencies")}{conflictCount} {translateCopy(conflictCount === 1 ? "relationspanel.conflictsOne" : "relationspanel.conflicts")}
        </span>
      )}
      anchorId="review-section-relations"
      title={translateCopy("relationspanel.dependenciesAndConflicts")}
      variant={variant}
    >
      <div className="c-review-relations">
        {groups.map(([title, items]) => (
          <section className="c-review-relations__group" key={title}>
            <h3 className="c-review-relations__title">{title}</h3>
            {items.length === 0 ? (
              <p className="c-review-relations__empty">{translateCopy("relationspanel.none")}</p>
            ) : (
              <dl className="c-review-relations__list">
                {items.map((relation) => (
                  <div
                    className="c-review-relations__row"
                    id={`review-relation-${relation.relation}-${relation.targetId}`}
                    key={`${relation.relation}:${relation.targetId}`}
                  >
                    <dt>
                      <code>{relation.targetId}</code>
                      {/* A frozen submission may name a former card component; it renders as recorded. */}
                      {isHistoricalCardComponentId(relation.targetId) ? (
                        <Badge variant="outline">{translateCopy("relationspanel.historicalCardComponent")}</Badge>
                      ) : null}
                    </dt>
                    <dd>
                      <code>{relation.range}</code>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        ))}
      </div>
    </ReviewSection>
  );
}

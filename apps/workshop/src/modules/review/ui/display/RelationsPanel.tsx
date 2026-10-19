'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import type { ReviewRelationsSummaryTransportV1 } from '@/modules/review/domain';

export function RelationsPanel({
  relations,
}: Readonly<{
  relations?: ReviewRelationsSummaryTransportV1;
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
    <section
      aria-labelledby="review-relations-title"
      className="c-panel c-pub-side-section c-pub-relations-panel c-review-section"
      id="review-section-relations"
    >
      <div className="c-panel__head c-pub-side-section__head">
        <h2
          className="c-panel__title c-pub-side-section__title"
          id="review-relations-title"
        >
          {translateCopy("relationspanel.dependenciesAndConflicts")}</h2>
        <span className="c-pub-side-section__meta">
          {depCount} {translateCopy("relationspanel.dependencies")}{conflictCount} {translateCopy("relationspanel.conflicts")}</span>
      </div>
      <div className="c-panel__body c-pub-side-section__body l-stack">
        <div className="c-pub-relations">
          {groups.map(([title, items]) => (
            <section key={title}>
              <h3>{title}</h3>
              {items.length === 0 ? (
                <p className="c-faint">{translateCopy("relationspanel.none")}</p>
              ) : (
                <dl>
                  {items.map((relation) => (
                    <div
                      id={`review-relation-${relation.relation}-${relation.targetId}`}
                      key={`${relation.relation}:${relation.targetId}`}
                    >
                      <dt>
                        <code>{relation.targetId}</code>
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
      </div>
    </section>
  );
}

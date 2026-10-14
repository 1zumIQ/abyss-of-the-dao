'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/display/messages';


import type { ReactNode } from 'react';

import { ReviewBadge as Badge } from './ReviewBadge';

import type { WorkshopPublicationStatusDataV1 } from '@/modules/publication/domain/browser-transport';
import {
  getPublicationExecutionAttention,
  getPublicationStatusPresentation,
  PublicationFailureNotice,
} from './PublicationFailureNotice';
import { formatWorkshopDate } from './format';

export interface PublicationStatusProps {
  publication: WorkshopPublicationStatusDataV1;
  children?: ReactNode;
}

export function PublicationStatus({ publication, children }: PublicationStatusProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const executionAttention = getPublicationExecutionAttention(publication);
  const presentation = getPublicationStatusPresentation(
    publication.status,
    executionAttention, locale,
  );

  return (
    <section
      aria-labelledby="review-publication-title"
      className="c-panel c-review-section"
      id="review-section-publication"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-publication-title">{translateCopy("publicationstatus.publicationStatus")}</h2>
        <div className="c-review-section__badges">
          <Badge variant={presentation.variant}>{presentation.label}</Badge>
          {publication.canRetry ? <Badge variant="outline">{translateCopy("publicationstatus.retryAllowed")}</Badge> : null}
        </div>
      </div>

      <div className="c-panel__body c-review-section__body">
        <dl className="c-facts">
          <div className="c-facts__row">
            <dt>{translateCopy("publicationstatus.targetPackage")}</dt>
            <dd><code className="c-mono">{publication.packageId}@{publication.version}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>{translateCopy("publicationstatus.publicationRecord")}</dt>
            <dd><code className="c-mono">{publication.releasePublicationId}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>{translateCopy("publicationstatus.createdAt")}</dt>
            <dd>
              <time dateTime={publication.createdAt}>
                {formatWorkshopDate(publication.createdAt, locale)}
              </time>
            </dd>
          </div>
          <div className="c-facts__row">
            <dt>{translateCopy("publicationstatus.updated")}</dt>
            <dd>
              <time dateTime={publication.updatedAt}>
                {formatWorkshopDate(publication.updatedAt, locale)}
              </time>
            </dd>
          </div>
          {publication.retryAvailableAt ? (
            <div className="c-facts__row">
              <dt>{translateCopy("publicationstatus.retryAvailableAt")}</dt>
              <dd>
                <time aria-label={translateCopy("publicationstatus.retryAvailableAt")} dateTime={publication.retryAvailableAt}>
                  {formatWorkshopDate(publication.retryAvailableAt, locale)}
                </time>
              </dd>
            </div>
          ) : null}
          {publication.releaseId ? (
            <div className="c-facts__row">
              <dt>{translateCopy("publicationstatus.publishedVersion")}</dt>
              <dd><code className="c-mono">{publication.releaseId}</code></dd>
            </div>
          ) : null}
        </dl>

        {children}

        {executionAttention ? (
          <PublicationFailureNotice failure={executionAttention} />
        ) : null}

        <div className="c-review-subsection">
          <div className="c-review-subsection__head">
            <h3>{translateCopy("publicationstatus.attemptHistory")}</h3>
            <Badge variant="outline">{publication.attemptCount} {translateCopy("publicationstatus.attempts")}</Badge>
          </div>
          {publication.attempts.length === 0 ? (
            <p className="c-review-empty">{translateCopy("publicationstatus.noPublicationAttemptsRegistered")}</p>
          ) : (
            <>
              {publication.attemptCount > publication.attempts.length ? (
                <p className="c-review-note">
                  {translateCopy("publicationstatus.showingTheLatest")}{publication.attempts.length} {translateCopy("publicationstatus.attemptsTotalRecorded")}{' '}
                  {publication.attemptCount} {translateCopy("attempts2")}</p>
              ) : null}
              <ol className="c-review-attempts">
                {publication.attempts.map((attempt) => {
                  const attemptPresentation = getPublicationStatusPresentation(
                    attempt.status,
                    attempt.status === 'running' ? executionAttention : null, locale,
                  );
                  return (
                    <li className="c-review-attempt" key={attempt.attemptId}>
                      <div className="c-review-attempt__marker" aria-hidden="true">
                        <span
                          className="c-review-attempt__dot"
                          data-state={attempt.status}
                        />
                      </div>
                      <div className="c-review-attempt__body">
                        <div className="c-review-attempt__head">
                          <Badge variant={attemptPresentation.variant}>
                            {attemptPresentation.label}
                          </Badge>
                          <span className="c-review-attempt__reason">
                            {attempt.reason === 'initial' ? translateCopy("publicationstatus.firstAttempt") : translateCopy("publicationstatus.manualRetry")}
                          </span>
                        </div>
                        <code className="c-mono c-faint">{attempt.attemptId}</code>
                        <dl className="c-review-attempt__facts">
                          <div>
                            <dt>{translateCopy("publicationstatus.requested")}</dt>
                            <dd>
                              <time dateTime={attempt.createdAt}>
                                {formatWorkshopDate(attempt.createdAt, locale)}
                              </time>
                            </dd>
                          </div>
                          {attempt.startedAt ? (
                            <div>
                              <dt>{translateCopy("publicationstatus.started")}</dt>
                              <dd>
                                <time dateTime={attempt.startedAt}>
                                  {formatWorkshopDate(attempt.startedAt, locale)}
                                </time>
                              </dd>
                            </div>
                          ) : null}
                          {attempt.finishedAt ? (
                            <div>
                              <dt>{translateCopy("publicationstatus.ended")}</dt>
                              <dd>
                                <time dateTime={attempt.finishedAt}>
                                  {formatWorkshopDate(attempt.finishedAt, locale)}
                                </time>
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                        {attempt.failure ? (
                          <PublicationFailureNotice failure={attempt.failure} />
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

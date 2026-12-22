'use client';

import {
  CircleHelp,
  CloudDownload,
  EyeOff,
  FilePenLine,
  MessageCircleWarning,
  Send,
  Unplug,
  type LucideIcon,
} from 'lucide-react';
import { type CSSProperties, type ReactElement, type ReactNode } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import type { ScriptReviewReportBody } from '@daoyuan/script-review/domain/report-view';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';

import { scriptReviewMessages, type ScriptReviewMessageKey } from './messages';
import { ReportCard, ScriptIdentity, useScoreFormat } from './ReportParts';

/** The known classifier questions, in column order; any other ID shows as recorded. */
const QUESTIONS: Readonly<Record<string, Readonly<{ icon: LucideIcon; label: ScriptReviewMessageKey }>>> = {
  remote_code: { icon: CloudDownload, label: 'question.remote_code' },
  data_exfiltration: { icon: Send, label: 'question.data_exfiltration' },
  data_tampering: { icon: FilePenLine, label: 'question.data_tampering' },
  hidden_behavior: { icon: EyeOff, label: 'question.hidden_behavior' },
  interference: { icon: Unplug, label: 'question.interference' },
  reviewer_manipulation: { icon: MessageCircleWarning, label: 'question.reviewer_manipulation' },
};

function QuestionLabel({ questionId }: Readonly<{ questionId: string }>) {
  const t = useTranslations(scriptReviewMessages);
  const question = QUESTIONS[questionId];
  return question === undefined ? <code className="c-mono">{questionId}</code> : t(question.label);
}

/** A column's icon, named by its hint on hover, focus or touch, and for screen readers. */
function QuestionHeading({ questionId }: Readonly<{ questionId: string }>) {
  const t = useTranslations(scriptReviewMessages);
  const question = QUESTIONS[questionId];
  const Icon = question?.icon ?? CircleHelp;
  return (
    <HelpHint icon={<Icon />} label={question === undefined ? questionId : t(question.label)} size="compact">
      <QuestionLabel questionId={questionId} />
    </HelpHint>
  );
}

function Hint({ children, content }: Readonly<{ children: ReactElement; content: ReactNode }>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{content}</TooltipContent>
    </Tooltip>
  );
}

/** The set's questions in their fixed order, then any they do not hold. */
function questionColumns(scripts: NonNullable<ScriptReviewReportBody['classification']>['scripts']): readonly string[] {
  const asked = new Set(scripts.flatMap(({ risks }) => risks.map(({ questionId }) => questionId)));
  const known = Object.keys(QUESTIONS);
  return [...known.filter((questionId) => asked.has(questionId)), ...[...asked].filter((questionId) => !known.includes(questionId))];
}

function StrongestSignal({ questionId, score }: Readonly<{ questionId: string; score: number }>) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  return (
    <Hint content={<QuestionLabel questionId={questionId} />}>
      <div
        aria-label={t('classification.strongest')}
        aria-valuemax={1}
        aria-valuemin={0}
        aria-valuenow={score}
        className="c-script-review-strongest"
        role="meter"
        style={{ '--script-review-score': score } as CSSProperties}
      >
        <span>{t('classification.strongest')}</span>
        <span className="c-script-review-strongest__score">{formatScore(score)}</span>
        <span aria-hidden="true" className="c-script-review-strongest__track">
          <span className="c-script-review-strongest__fill" />
        </span>
      </div>
    </Hint>
  );
}

/**
 * Classifier probabilities are routing scores, kept apart from comments: one row
 * per script, strongest first, and one column per question, so any number of
 * scripts compare at a glance. A cell's colour follows from its position on one
 * scale, so no band of scores is presented as a verdict or as safe.
 */
export function RiskClassificationCard({ body }: Readonly<{ body: ScriptReviewReportBody }>) {
  const t = useTranslations(scriptReviewMessages);
  const formatScore = useScoreFormat();
  // Two decimals keep every cell one width; the exact score is in its hint and for screen readers.
  const formatCell = useScoreFormat(2, 2);
  const { classification } = body;
  if (classification === null) {
    const delegated = body.stages.some(({ stage, outcome }) => stage === 'classification' && outcome === 'not_applicable');
    return (
      <ReportCard heading={t('stage.classification')}>
        <p>{t(delegated ? 'classification.delegated' : 'classification.none')}</p>
      </ReportCard>
    );
  }
  // Scripts and their risks arrive strongest first.
  const strongest = classification.scripts[0]?.risks[0];
  const columns = questionColumns(classification.scripts);
  return (
    <TooltipProvider>
      <ReportCard
        description={strongest === undefined ? null : <StrongestSignal questionId={strongest.questionId} score={strongest.probability} />}
        heading={t('stage.classification')}
      >
        <div
          aria-label={t('stage.classification')}
          className="c-script-review-matrix"
          role="group"
        >
          <table className="c-script-review-matrix__table">
            <thead>
              <tr>
                <th className="c-script-review-matrix__corner" scope="col">{t('classification.script')}</th>
                {columns.map((questionId) => (
                  <th className="c-script-review-matrix__question" key={questionId} scope="col">
                    <QuestionHeading questionId={questionId} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {classification.scripts.map((script) => (
                <tr key={script.entryId}>
                  <th className="c-script-review-matrix__script" scope="row">
                    <Hint content={<ScriptIdentity entryId={script.entryId} name={script.name} />}>
                      <span className="c-script-review-matrix__name">
                        <ScriptIdentity entryId={script.entryId} name={script.name} />
                      </span>
                    </Hint>
                  </th>
                  {columns.map((questionId) => {
                    const risk = script.risks.find((item) => item.questionId === questionId);
                    return (
                      <td className="c-script-review-matrix__cell" key={questionId}>
                        {risk === undefined ? <span className="c-script-review-matrix__empty">–</span> : (
                          <Hint content={<><QuestionLabel questionId={questionId} />: {formatScore(risk.probability)}</>}>
                            <span
                              className="c-script-review-matrix__score"
                              data-strongest={risk === strongest || undefined}
                              style={{ '--script-review-score': risk.probability } as CSSProperties}
                            >
                              <span aria-hidden="true">{formatCell(risk.probability)}</span>
                              <span className="sr-only">{formatScore(risk.probability)}</span>
                            </span>
                          </Hint>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ReportCard>
    </TooltipProvider>
  );
}

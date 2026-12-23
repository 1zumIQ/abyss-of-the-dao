import 'server-only';

import { createHash } from 'node:crypto';

import { SCRIPT_REVIEW_VIEW_TOKEN_PREFIX } from '@daoyuan/script-review/domain/analysis-view';
import {
  scriptReviewAttemptSettled,
  type ScriptReviewAttemptStatus,
} from '@daoyuan/script-review/domain/attempt';
import type {
  ScriptReviewReportShown,
  ScriptReviewShownState,
} from '@daoyuan/script-review/domain/decision-evidence';

import type { ScriptReviewAttempt } from './persistence';

const TOKEN_DOMAIN = 'daoyuan.workshop.script-review-view.v1\0';

/** A view a reviewer can be shown; `not_shown` is the absence of a token. */
type ScriptReviewViewTokenState = Exclude<ScriptReviewShownState, { kind: 'not_shown' }>;

/** The attempt facts that decide which views of it a reviewer could have been shown. */
export type ScriptReviewViewTokenAttempt = Pick<ScriptReviewAttempt, 'attemptId' | 'status' | 'startedAt' | 'report'>;

function tokenFields(state: ScriptReviewViewTokenState): readonly string[] {
  return state.kind === 'attempt'
    ? ['attempt', state.attemptId, state.status, state.report]
    : [state.kind];
}

/**
 * Names one analysis view of one submission. The token is a digest of public
 * facts: it binds a decision to what its reviewer saw, never authorizes
 * anything, and a server recognizes it only by minting the same view again.
 */
export function mintScriptReviewViewToken(submissionId: string, state: ScriptReviewViewTokenState): string {
  const digest = createHash('sha256')
    .update(`${TOKEN_DOMAIN}${submissionId}\0${tokenFields(state).join('\0')}`, 'utf8')
    .digest('base64url');
  return `${SCRIPT_REVIEW_VIEW_TOKEN_PREFIX}${digest}`;
}

/**
 * Every view of the submission a reviewer could have been shown, by token:
 * no attempt and unreadable attempts always, and each status an attempt held
 * (every attempt was pending, a started one ran, and a settled status is
 * final) with each report outcome it could show. A completed attempt always
 * saved a report; a failed one shows a report only when it saved one.
 */
export function scriptReviewViewTokenCandidates(
  submissionId: string,
  attempts: readonly ScriptReviewViewTokenAttempt[],
): ReadonlyMap<string, ScriptReviewViewTokenState> {
  const states: ScriptReviewViewTokenState[] = [{ kind: 'no_attempt' }, { kind: 'unavailable' }];
  for (const { attemptId, status, startedAt, report } of attempts) {
    const shown = (shownStatus: ScriptReviewAttemptStatus, shownReport: ScriptReviewReportShown) => (
      states.push({ kind: 'attempt', attemptId, status: shownStatus, report: shownReport })
    );
    shown('pending', 'none');
    if (startedAt !== null) shown('running', 'none');
    if (scriptReviewAttemptSettled(status)) {
      if (report === null) {
        shown(status, 'none');
      } else {
        shown(status, 'present');
        shown(status, 'unavailable');
      }
    }
  }
  return new Map(states.map((state) => [mintScriptReviewViewToken(submissionId, state), Object.freeze(state)]));
}

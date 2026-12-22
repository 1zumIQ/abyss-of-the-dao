/** Shared dao-term DOM attribute names (applier + planner must stay in sync). */

export const TERM_TAG = 'dao-term';
export const MODAL_FRAME_TAG = 'dao-modal-frame';
export const TERM_ID_ATTRIBUTE = 'data-term-id';
export const TERM_CANDIDATE_IDS_ATTRIBUTE = 'data-term-candidate-ids';
export const WIDGET_ID_ATTRIBUTE = 'data-dao-widget-id';

/** The candidate ids attribute of a term: only an ambiguous term has one. */
export function encodeCandidateIds(candidateIds: readonly string[] | undefined): string | null {
  return candidateIds && candidateIds.length > 1 ? candidateIds.join('\n') : null;
}

export function readCandidateIds(term: Element): string[] {
  return term.getAttribute(TERM_CANDIDATE_IDS_ATTRIBUTE)?.split('\n').map((id) => id.trim()).filter(Boolean) ?? [];
}

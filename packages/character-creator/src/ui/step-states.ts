import { getOpeningEffectiveFortunes, type OpeningIssue } from '@daoyuan/rules/opening';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { fieldStep } from './fields';

export type StepState = 'done' | 'issue' | 'idle';

/** Whether each editing step blocks the start, is filled in, or is still empty. */
export function openingStepStates(draft: OpeningDraft, issues: readonly OpeningIssue[]): StepState[] {
  const blocked = new Set(issues.map((issue) => fieldStep(issue.field)));
  const filled = [
    Boolean(draft.protagonist.name.trim()),
    getOpeningEffectiveFortunes(draft).length > 0 || draft.protagonist.techniques.length > 0,
    draft.mode !== 'simple' || draft.companions.length > 0,
    draft.opening.kind === 'generated' || Boolean(draft.opening.text.trim()),
  ];
  return filled.map((done, index) => blocked.has(index) ? 'issue' : done ? 'done' : 'idle');
}

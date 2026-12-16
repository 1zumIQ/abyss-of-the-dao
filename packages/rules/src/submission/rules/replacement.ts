import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import type { ValidationRuleFindingV1 } from '@daoyuan/rules/findings';

import { analyzeSubmissionReplacements, type WorkshopValidationRuleInput } from '../replacements';

/**
 * Each `replace` entry patches an entry its package depends on directly and
 * that exists as an addition of the same kind on the frozen review baseline; the patch evaluates on that version's original
 * without changing the target's identity and yields valid content of its
 * kind. Replacements of one submission that share a target must merge. The
 * per-kind content rules then judge the patched result as they judge an
 * addition.
 */
export const entryReplacementRule = defineRule<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
  ruleId: 'entry.replacement',
  ruleVersion: '1',
  target: 'entries',
  evaluate(input) {
    const analysis = analyzeSubmissionReplacements(input);
    return [
      ...analysis.replacements.flatMap(({ findings }) => findings),
      ...analysis.mergeFindings,
    ];
  },
});

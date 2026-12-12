import tseslint from 'typescript-eslint';

import { needsCaughtErrorTypes } from './error-causes/eslint-plugin.mjs';
import { needsIsolateStateTypes } from './isolate-state/eslint-plugin.mjs';

/**
 * A parser that requests type information only for a file a residual typed
 * rule needs it for. `needsTypes` is the syntax test of the rules the file is
 * linted with, so a file outside a rule's scope never starts a type project
 * on that rule's account.
 */
function typedRuleParser(name, needsTypes) {
  return {
    meta: { name, version: tseslint.parser.meta.version },
    parseForESLint(code, options) {
      if (!options.project && !options.projectService && !options.programs) {
        return tseslint.parser.parseForESLint(code, options);
      }
      const parsed = tseslint.parser.parseForESLint(code, {
        ...options,
        project: null,
        projectService: false,
        programs: undefined,
      });
      return needsTypes(parsed.ast, parsed.visitorKeys) ? tseslint.parser.parseForESLint(code, options) : parsed;
    },
  };
}

/** For files linted by `daoyuan-errors/caught-error-cause` only: a positional caught-error argument. */
export const caughtErrorTypedParser = typedRuleParser('daoyuan-caught-error-typed-parser', needsCaughtErrorTypes);

/**
 * For files also linted by `daoyuan-isolate/settled-isolate-state`: as above,
 * or a function that writes to a module-scope binding or `globalThis`.
 */
export const isolateStateTypedParser = typedRuleParser(
  'daoyuan-isolate-state-typed-parser',
  (ast, visitorKeys) => needsCaughtErrorTypes(ast, visitorKeys) || needsIsolateStateTypes(ast, visitorKeys),
);

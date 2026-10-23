import tseslint from 'typescript-eslint';

import { needsCaughtErrorTypes } from './eslint-plugin.mjs';

/** Only positional caught-error arguments need the residual rule's type checker. */
export const errorCauseParser = {
  meta: { name: 'daoyuan-error-cause-parser', version: tseslint.parser.meta.version },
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
    return needsCaughtErrorTypes(parsed.ast, parsed.visitorKeys)
      ? tseslint.parser.parseForESLint(code, options)
      : parsed;
  },
};

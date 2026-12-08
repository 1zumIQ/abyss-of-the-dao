import type tseslint from 'typescript-eslint';

type TypedRuleParser = Pick<typeof tseslint.parser, 'meta' | 'parseForESLint'>;

export const caughtErrorTypedParser: TypedRuleParser;
export const isolateStateTypedParser: TypedRuleParser;

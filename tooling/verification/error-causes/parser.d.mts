import type tseslint from 'typescript-eslint';

export const errorCauseParser: Pick<typeof tseslint.parser, 'meta' | 'parseForESLint'>;

export type SyntaxRestriction = Readonly<{ selector: string; message: string }>;
export type GlobalRestriction = Readonly<{ name: string; message: string }>;

export const tavernHostRestrictionsById: Readonly<Record<
  'member' | 'computed' | 'destructure' | 'reflect' | 'in' | 'bridgeName' | 'getContext' | 'kernelImport',
  SyntaxRestriction
>>;
export const tavernHostRestrictions: readonly SyntaxRestriction[];
export const tavernApiRestriction: SyntaxRestriction;
export const cryptoSubtleRestriction: SyntaxRestriction;
export const tavernHostGlobals: readonly GlobalRestriction[];

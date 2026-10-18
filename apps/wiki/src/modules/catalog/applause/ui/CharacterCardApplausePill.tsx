'use client';

import { CharacterApplausePill, type CharacterApplausePillProps } from './CharacterApplausePill';

export type CharacterCardApplausePillProps = Omit<CharacterApplausePillProps, 'variant'>;

export function CharacterCardApplausePill(props: CharacterCardApplausePillProps) {
  return <CharacterApplausePill {...props} variant="card" />;
}

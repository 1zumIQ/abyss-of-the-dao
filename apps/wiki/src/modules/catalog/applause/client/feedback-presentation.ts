'use client';

import type { ApplauseQuotaState } from './quota';
import type { ApplauseBadgeTier } from '@daoyuan/catalog/applause/domain/ranking';

export type ApplauseFeedbackBadge =
  | { state: 'ranked'; tier: ApplauseBadgeTier; rank: number }
  | { state: 'unranked' | 'loading' | 'failed' };

export type ApplauseFeedbackPresentation = {
  badge: ApplauseFeedbackBadge;
  continuous: boolean;
  currentText: string;
  direction: 'up' | 'down' | 'none';
  open: boolean;
  quota: {
    limit: number;
    remaining: number;
    state: ApplauseQuotaState;
    character?: {
      characterId: number;
      limit: number;
      remaining: number;
      state: ApplauseQuotaState;
    };
    effectiveRemaining: number;
    limitingDimension: 'account' | 'character';
  };
  revision: number;
};

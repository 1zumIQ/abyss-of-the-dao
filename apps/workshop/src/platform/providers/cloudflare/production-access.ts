import 'server-only';

import { env } from 'cloudflare:workers';

import type { WorkshopAccessFlagProvider } from '@daoyuan/workshop-governance/access/server';
import {
  evaluateWorkshopAccessFlag,
  evaluateWorkshopEditorScriptsFlag,
  evaluateWorkshopScriptReviewFlag,
} from '@/platform/providers/cloudflare/access-flag';

export const workshopAccessFlagProvider:
WorkshopAccessFlagProvider = Object.freeze({
  async evaluate(verifiedDiscordId) {
    return evaluateWorkshopAccessFlag(
      env.WORKSHOP_ACCESS_FLAGS,
      verifiedDiscordId,
    );
  },
});

/** The same environment Flagship App evaluates the Editor script entry flag. */
export function evaluateWorkshopEditorScriptsAvailability(): Promise<boolean> {
  return evaluateWorkshopEditorScriptsFlag(env.WORKSHOP_ACCESS_FLAGS);
}

/** The same environment Flagship App evaluates Script Review availability. */
export function evaluateWorkshopScriptReviewAvailability(): Promise<boolean> {
  return evaluateWorkshopScriptReviewFlag(env.WORKSHOP_ACCESS_FLAGS);
}

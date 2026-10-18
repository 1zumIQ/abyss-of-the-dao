import 'server-only';

import { createVercelAdapter } from '@flags-sdk/vercel';
import { flag, type Flag } from 'flags/next';

export const WORKSHOP_PRODUCTION_ACCESS_FLAG_KEY = 'workshop-production-access';

export type WorkshopAccessEntities = Readonly<{
  user: Readonly<{
    id: string;
  }>;
}>;

type WorkshopAccessFlag = Flag<boolean, WorkshopAccessEntities>;

let configuredFlag:
  | Readonly<{ sdkKey: string; value: WorkshopAccessFlag }>
  | undefined;

function createWorkshopAccessFlag(sdkKey: string): WorkshopAccessFlag {
  return flag<boolean, WorkshopAccessEntities>({
    key: WORKSHOP_PRODUCTION_ACCESS_FLAG_KEY,
    description: 'Allow a verified Discord account into the Workshop Production beta',
    options: [
      { value: false, label: 'Blocked' },
      { value: true, label: 'Allowed' },
    ],
    adapter: createVercelAdapter(sdkKey)(),
  });
}

function getWorkshopAccessFlag(sdkKey: string): WorkshopAccessFlag {
  if (configuredFlag?.sdkKey !== sdkKey) {
    configuredFlag = Object.freeze({
      sdkKey,
      value: createWorkshopAccessFlag(sdkKey),
    });
  }
  return configuredFlag.value;
}

function sanitizedEvaluationRequest(): Request {
  return new Request('https://workshop.daoyuan.invalid/workshop', {
    method: 'GET',
  });
}

export async function evaluateWorkshopProductionAccessFlag(
  verifiedDiscordSubject: string,
  sdkKey: string,
): Promise<boolean> {
  return getWorkshopAccessFlag(sdkKey).run({
    identify: Object.freeze({
      user: Object.freeze({ id: verifiedDiscordSubject }),
    }),
    request: sanitizedEvaluationRequest(),
  });
}

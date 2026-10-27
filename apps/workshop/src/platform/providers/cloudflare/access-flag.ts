import 'server-only';

import { WORKSHOP_ACCESS_FLAG_KEY } from '@daoyuan/workshop-governance/access/server';

/**
 * Editor script entry availability. It lives beside the access flag in each
 * environment's existing Workshop Flagship App and controls only the Editor's
 * script creation, import and editing entrypoints.
 */
export const WORKSHOP_EDITOR_SCRIPTS_FLAG_KEY = 'workshop-editor-scripts';

type WorkshopFlagshipBinding = Readonly<{
  getBooleanDetails(
    flagKey: string,
    defaultValue: boolean,
    context?: Readonly<Record<string, string | number | boolean>>,
  ): Promise<Readonly<{
    value: boolean;
    errorCode?: string;
  }>>;
}>;

async function evaluateWorkshopBooleanFlag(
  flags: WorkshopFlagshipBinding | undefined,
  flagKey: string,
  context?: Readonly<Record<string, string>>,
): Promise<boolean> {
  if (!flags) throw new Error('Cloudflare Flagship binding is unavailable');
  const details = await flags.getBooleanDetails(flagKey, false, context);
  if (details.errorCode !== undefined) {
    throw new Error('Cloudflare Flagship evaluation failed');
  }
  return details.value;
}

export async function evaluateWorkshopAccessFlag(
  flags: WorkshopFlagshipBinding | undefined,
  verifiedDiscordId: string | undefined,
): Promise<boolean> {
  return evaluateWorkshopBooleanFlag(
    flags,
    WORKSHOP_ACCESS_FLAG_KEY,
    verifiedDiscordId === undefined ? undefined : { userId: verifiedDiscordId },
  );
}

/** An unavailable binding or failed evaluation closes only the script entrypoints. */
export async function evaluateWorkshopEditorScriptsFlag(
  flags: WorkshopFlagshipBinding | undefined,
): Promise<boolean> {
  try {
    return await evaluateWorkshopBooleanFlag(flags, WORKSHOP_EDITOR_SCRIPTS_FLAG_KEY);
  } catch {
    return false;
  }
}

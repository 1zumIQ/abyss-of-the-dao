import {
  opaqueWorkshopConfigurationCursorSchemaV1,
  workshopConfigurationIdSchema,
} from './contracts';

export const WORKSHOP_CONFIGURATIONS_PAGE_ROOT = '/workshop/configurations' as const;
export const WORKSHOP_CONFIGURATIONS_API_ROOT = '/workshop/api/configurations' as const;

function configurationId(value: string): string {
  return workshopConfigurationIdSchema.parse(value);
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

export function workshopConfigurationsPagePath(
  rawCursor?: string | null,
): typeof WORKSHOP_CONFIGURATIONS_PAGE_ROOT | `${typeof WORKSHOP_CONFIGURATIONS_PAGE_ROOT}?cursor=${string}` {
  if (!rawCursor) return WORKSHOP_CONFIGURATIONS_PAGE_ROOT;
  const cursor = opaqueWorkshopConfigurationCursorSchemaV1.parse(rawCursor);
  return `${WORKSHOP_CONFIGURATIONS_PAGE_ROOT}?cursor=${encodeURIComponent(cursor)}`;
}

export function workshopConfigurationPagePath(
  rawConfigurationId: string,
): `/workshop/configurations/${string}` {
  return `${WORKSHOP_CONFIGURATIONS_PAGE_ROOT}/${encodeSegment(
    configurationId(rawConfigurationId),
  )}`;
}

export function workshopConfigurationsApiPath(): typeof WORKSHOP_CONFIGURATIONS_API_ROOT {
  return WORKSHOP_CONFIGURATIONS_API_ROOT;
}

export function workshopConfigurationBootstrapApiPath(
): '/workshop/api/configurations/bootstrap' {
  return `${WORKSHOP_CONFIGURATIONS_API_ROOT}/bootstrap`;
}

export function workshopConfigurationApiPath(
  rawConfigurationId: string,
): `/workshop/api/configurations/${string}` {
  return `${WORKSHOP_CONFIGURATIONS_API_ROOT}/${encodeSegment(
    configurationId(rawConfigurationId),
  )}`;
}

export function workshopConfigurationUpgradePlansApiPath(
  rawConfigurationId: string,
): `/workshop/api/configurations/${string}/upgrade-plans` {
  return `${workshopConfigurationApiPath(rawConfigurationId)}/upgrade-plans`;
}

export function workshopConfigurationUpgradesApiPath(
  rawConfigurationId: string,
): `/workshop/api/configurations/${string}/upgrades` {
  return `${workshopConfigurationApiPath(rawConfigurationId)}/upgrades`;
}

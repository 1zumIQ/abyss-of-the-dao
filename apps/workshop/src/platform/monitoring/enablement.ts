import 'server-only';

export type WorkshopMonitoringEnvironment =
  Readonly<Record<string, string | undefined>>;

export function isWorkshopMonitoringEnabled(
  environment: WorkshopMonitoringEnvironment,
): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

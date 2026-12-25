const DEVELOPMENT_PORTS = Object.freeze({
  wiki: 3000,
  workshop: 3001,
  scripts: 3002,
  'check-ip': 3003,
  notifications: 3004,
  og: 3005,
});

const DEVELOPMENT_INSPECTOR_PORTS = Object.freeze({
  wiki: 9231,
  workshop: 9232,
  'check-ip': 9233,
  notifications: 9234,
  og: 9235,
});

export type DevelopmentZone = keyof typeof DEVELOPMENT_PORTS;
/** Every local zone, in port order. */
export const developmentZones = Object.keys(DEVELOPMENT_PORTS) as readonly DevelopmentZone[];
export type InspectedDevelopmentZone = keyof typeof DEVELOPMENT_INSPECTOR_PORTS;

const MAXIMUM_DEVELOPMENT_PORT = 65_535;
const developmentPortBases = [
  ...Object.values(DEVELOPMENT_PORTS),
  ...Object.values(DEVELOPMENT_INSPECTOR_PORTS),
];
const maximumDevelopmentPortOffset =
  MAXIMUM_DEVELOPMENT_PORT - Math.max(...developmentPortBases);

export function developmentPortOffset(
  environment: Readonly<Record<string, string | undefined>>,
): number {
  const raw = environment.DAOYUAN_DEV_PORT_OFFSET;
  if (raw === undefined || raw === '') {
    return 0;
  }
  const offset = Number(raw);
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > maximumDevelopmentPortOffset
  ) {
    throw new Error(
      `DAOYUAN_DEV_PORT_OFFSET must be an integer between 0 and ${maximumDevelopmentPortOffset}`,
    );
  }
  return offset;
}

export function developmentPort(
  zone: DevelopmentZone,
  environment: Readonly<Record<string, string | undefined>>,
): number {
  return DEVELOPMENT_PORTS[zone] + developmentPortOffset(environment);
}

export function developmentInspectorPort(
  zone: InspectedDevelopmentZone,
  environment: Readonly<Record<string, string | undefined>>,
): number {
  return DEVELOPMENT_INSPECTOR_PORTS[zone] + developmentPortOffset(environment);
}

export function shiftDevelopmentOriginPort(origin: string, offset: number): string {
  if (offset === 0) {
    return origin;
  }
  const url = new URL(origin);
  if (url.port === '') {
    throw new Error(`Cannot shift an origin without an explicit port: ${origin}`);
  }
  const shiftedPort = Number(url.port) + offset;
  if (
    !Number.isInteger(shiftedPort) ||
    shiftedPort < 1 ||
    shiftedPort > MAXIMUM_DEVELOPMENT_PORT
  ) {
    throw new Error(`Cannot shift an origin to an invalid TCP port: ${origin}`);
  }
  url.port = String(shiftedPort);
  return url.origin;
}

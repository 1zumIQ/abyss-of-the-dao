/** The browser's device memory hint; undefined where the engine gives none. */
export function readDeviceMemory(): number | undefined {
  return typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
}

/** The browser hint is expressed in GiB and is absent on older engines. */
export function isLowMemoryClient(deviceMemory?: number): boolean {
  return deviceMemory !== undefined && deviceMemory <= 4;
}

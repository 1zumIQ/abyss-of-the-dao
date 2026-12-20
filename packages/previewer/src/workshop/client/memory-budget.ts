/** The browser hint is expressed in GiB and is absent on older engines. */
export function isLowMemoryClient(deviceMemory?: number): boolean {
  return deviceMemory !== undefined && deviceMemory <= 4;
}

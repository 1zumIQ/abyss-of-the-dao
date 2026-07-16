const originalGlobalDescriptors = new Map<PropertyKey, PropertyDescriptor | null>();
const originalEnvValues = new Map<string, string | undefined>();

export function stubGlobal(key: PropertyKey, value: unknown) {
  if (!originalGlobalDescriptors.has(key)) {
    originalGlobalDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key) ?? null);
  }

  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value,
  });
}

export function unstubAllGlobals() {
  for (const [key, descriptor] of originalGlobalDescriptors) {
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  }
  originalGlobalDescriptors.clear();
}

export function stubEnv(key: string, value: string) {
  if (!originalEnvValues.has(key)) {
    originalEnvValues.set(key, process.env[key]);
  }
  process.env[key] = value;
}

export function unstubAllEnvs() {
  for (const [key, value] of originalEnvValues) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  originalEnvValues.clear();
}

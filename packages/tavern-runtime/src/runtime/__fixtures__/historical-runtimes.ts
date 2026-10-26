/**
 * Historical boundary objects reconstructed from the runtimeValue construction,
 * public-api.ts and contracts.ts at the named commits. These fixtures deliberately
 * do not import today's host or add today's lifecycle/registration capability.
 */
export function historicalWorkshopRuntimes() {
  const open = () => {};
  const host = {
    registerBridge() {},
    open,
    close() {},
    uninstall() {},
    characters: Object.freeze({ randLegacy: async () => null }),
  };
  // de677d9b4: host.ts Object.defineProperty(runtimeValue, public-api-owner),
  // public-api.ts createDaoyuanWorkshopPublicApi's getter-based public surface.
  const getterApi = Object.freeze({
    open,
    get images(): never {
      throw new Error('Historical image getter must never execute during admission');
    },
  });
  const getterRuntime = { ...host };
  Object.defineProperty(getterRuntime, Symbol.for('daoyuan.workshop.runtime.public-api-owner'), {
    value: getterApi,
  });
  // 0d1729767: frozen runtime.api exact reference, public open/getImages.
  const imagesApi = Object.freeze({ open, getImages: async () => ({}) });
  // 07b10966d: adds public getEntry; runtime still has no loaded identity.
  const entriesApi = Object.freeze({
    open,
    getEntry: async () => ({}),
    getImages: async () => ({}),
  });
  return [
    { commit: 'de677d9b4', runtime: Object.freeze(getterRuntime), publicApi: getterApi },
    { commit: '0d1729767', runtime: Object.freeze({ ...host, api: imagesApi }), publicApi: imagesApi },
    { commit: '07b10966d', runtime: Object.freeze({ ...host, api: entriesApi }), publicApi: entriesApi },
  ] as const;
}

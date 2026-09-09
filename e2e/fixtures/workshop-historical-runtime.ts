import type { Page } from '@playwright/test';

export const historicalWorkshopRevisions = [
  'de677d9b4',
  '0d1729767',
  '07b10966d',
] as const;

/**
 * Source-derived object fixtures, not historical compiled bundles. Provenance:
 * each revision's apps/scripts/src/modules/workshop/tavern/runtime/{contracts,host}.ts
 * and public-api.ts. Preserve the frozen method/reference shape, including the
 * Symbol-linked images getter, without executing obsolete controller behavior.
 * Calls are observable so admission cannot quietly run an old open/uninstall/getter.
 */
export async function installHistoricalWorkshopRuntime(
  page: Page,
  revision: typeof historicalWorkshopRevisions[number],
): Promise<void> {
  await page.evaluate((selectedRevision) => {
    const target = window as typeof window & Record<string, unknown>;
    const calls: string[] = [];
    const open = () => { calls.push('open'); };
    const api = selectedRevision === 'de677d9b4'
      ? Object.freeze({
        open,
        get images() {
          calls.push('images-getter');
          throw new Error('Historical getter must never execute during admission');
        },
      })
      : Object.freeze({
        open,
        getImages: async () => { calls.push('getImages'); },
        ...(selectedRevision === '07b10966d'
          ? { getEntry: async () => { calls.push('getEntry'); } }
          : {}),
      });
    const runtimeValue = {
      registerBridge() { calls.push('registerBridge'); },
      open,
      close() { calls.push('close'); },
      uninstall() { calls.push('uninstall'); },
      characters: Object.freeze({ randLegacy: async () => null }),
      ...(selectedRevision === 'de677d9b4' ? {} : { api }),
    };
    if (selectedRevision === 'de677d9b4') {
      Object.defineProperty(runtimeValue,
        Symbol.for('daoyuan.workshop.runtime.public-api-owner'), { value: api });
    }
    const runtime = Object.freeze(runtimeValue);
    const bridge = Object.freeze({ historicalRevision: selectedRevision });
    target.__DaoyuanWorkshopRuntime__ = runtime;
    target.DaoyuanWorkshopAPI = api;
    target.__DaoYuanWorkshopTavernBridge__ = bridge;
    target.__historicalWorkshopFixture = { runtime, api, bridge, calls };
  }, revision);
}

export async function readHistoricalWorkshopState(page: Page) {
  return page.evaluate(() => {
    const target = window as typeof window & Record<string, unknown>;
    const fixture = target.__historicalWorkshopFixture as {
      runtime: unknown; api: unknown; bridge: unknown; calls: string[];
    };
    return {
      runtimePreserved: target.__DaoyuanWorkshopRuntime__ === fixture.runtime,
      apiPreserved: target.DaoyuanWorkshopAPI === fixture.api,
      bridgePreserved: target.__DaoYuanWorkshopTavernBridge__ === fixture.bridge,
      calls: fixture.calls,
    };
  });
}

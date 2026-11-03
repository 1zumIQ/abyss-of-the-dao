import { compileFixtureStyles, startStaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

export async function startMobileControlsFixture() {
  const [workshopStyles, wikiStyles] = await Promise.all([
    compileFixtureStyles(new URL('../../apps/workshop/src/app/globals.css', import.meta.url)),
    compileFixtureStyles(new URL('../../apps/wiki/src/app/globals.css', import.meta.url)),
  ]);
  const [workshop, wiki] = await Promise.all([
    startStaticReactSpa({ directory: new URL('./mobile-controls/', import.meta.url), conditions: ['cloudflare', 'style'], compiledStyles: workshopStyles }),
    startStaticReactSpa({ directory: new URL('../../apps/wiki/tooling/testing/browser-fixtures/mobile-controls/', import.meta.url), compiledStyles: wikiStyles }),
  ]);
  return {
    origin: workshop.origin,
    wikiOrigin: wiki.origin,
    close: async () => { await Promise.all([workshop.close(), wiki.close()]); },
  };
}

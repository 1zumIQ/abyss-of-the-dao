import { compileFixtureStyles, startStaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

export async function startStableFeedbackFixture() {
  const directory = new URL('.', import.meta.url);
  return startStaticReactSpa({
    directory,
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('styles.css', directory)),
  });
}

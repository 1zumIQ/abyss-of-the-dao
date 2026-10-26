import { compileFixtureStyles, startStaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

export async function startReadmeLayoutFixture() {
  const directory = new URL('.', import.meta.url);
  return startStaticReactSpa({ directory, compiledStyles: await compileFixtureStyles(new URL('styles.css', directory)) });
}

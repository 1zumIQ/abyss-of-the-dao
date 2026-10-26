import { compileFixtureStyles, startStaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

export async function startNotificationFixture() {
  const directory = new URL('.', import.meta.url);
  return startStaticReactSpa({ directory, compiledStyles: await compileFixtureStyles(new URL('styles.css', directory)) });
}

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

export async function startSharedToastFixture(): Promise<StaticReactSpa> {
  const directory = new URL('.', import.meta.url);
  const compiledStyles = await compileFixtureStyles(new URL('../fixtures/styles.css', directory));
  return startStaticReactSpa({ directory, conditions: ['cloudflare', 'style'], compiledStyles });
}

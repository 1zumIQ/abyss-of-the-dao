import { compileFixtureStyles, startStaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

const directory = new URL('.', import.meta.url);
const compiledStyles = await compileFixtureStyles(new URL('../../../../src/app/globals.css', directory));
const fixture = await startStaticReactSpa({ directory, conditions: ['cloudflare', 'style'], compiledStyles });
process.stdout.write(`Segmented control fixture: ${fixture.origin}\n`);

const shutdown = () => {
  void fixture.close().then(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

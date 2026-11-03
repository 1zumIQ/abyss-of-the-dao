// Local review server for the Settings › Migration fixture; not part of the e2e suite.
import { compileFixtureStyles, startStaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

const fixture = await startStaticReactSpa({
  directory: new URL('./', import.meta.url),
  conditions: ['cloudflare', 'style'],
  compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
});
console.log(`Settings Migration fixture: ${fixture.origin}/`);

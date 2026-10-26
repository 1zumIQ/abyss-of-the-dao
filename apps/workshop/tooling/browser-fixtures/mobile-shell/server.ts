import {
  compileWorkshopStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '../navigation/static-react-spa';

export async function startSharedMobileShellFixture(): Promise<StaticReactSpa> {
  const directory = new URL('.', import.meta.url);
  const compiledStyles = await compileWorkshopStyles(new URL('../../../src/app/globals.css', directory));
  return startStaticReactSpa({ directory, conditions: ['cloudflare', 'style'], compiledStyles });
}

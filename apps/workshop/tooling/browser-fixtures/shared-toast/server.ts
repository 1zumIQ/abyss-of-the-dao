import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/postcss';
import postcss from 'postcss';

import { startStaticReactSpa, type StaticReactSpa } from '../navigation/static-react-spa';

export async function startSharedToastFixture(): Promise<StaticReactSpa> {
  const directory = new URL('.', import.meta.url);
  const stylesheet = new URL('../../../src/app/globals.css', directory);
  const source = await readFile(stylesheet, 'utf8');
  const { css: compiledStyles } = await postcss([tailwindcss()]).process(source, { from: fileURLToPath(stylesheet) });
  return startStaticReactSpa({ directory, conditions: ['cloudflare', 'style'], compiledStyles });
}

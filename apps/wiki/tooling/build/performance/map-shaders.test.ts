import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { plainMapShaders } from './map-shaders';

const { filter, handler } = plainMapShaders().transform;

describe('plainMapShaders', () => {
  it('takes out comments and indents, and leaves every line of code where it is', () => {
    const code = [
      '/** The rest', ' * of it. */', 'export const REST = `', '  let a = b / c;          // a share', '  /** Inside. */', '  // Alone.', '  return "https://map.test/" + a * b;', '`;',
    ].join('\n');
    expect(handler(code).code.split('\n')).toEqual(['', '', 'export const REST = `', 'let a = b / c;', '', '', 'return "https://map.test/" + a * b;', '`;']);
  });

  it.each(['shaders', 'webgpu'])('knows the modules in the %s folder of the map', (folder) => {
    const path = fileURLToPath(new URL(`../../../../../packages/world-map/src/ui/render/${folder}/`, import.meta.url));
    expect(readdirSync(path)).not.toHaveLength(0);
    expect(path).toMatch(filter.id);
  });
});

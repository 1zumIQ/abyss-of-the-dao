import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  formatLocalEnvironmentFile,
  localEnvironmentFallback,
  processInputNames,
  readLocalEnvironmentFile,
} from '@daoyuan/config/local-environment';

const directory = mkdtempSync(join(tmpdir(), 'daoyuan-local-environment-'));
const template = join(directory, '.env.example');
const file = join(directory, '.env.local');
const missing = join(directory, '.env.missing');
writeFileSync(template, 'ORIGIN=http://127.0.0.1:3000\nSECRET=\nTOKEN=\nFLAG=false\n');
writeFileSync(file, 'ORIGIN=http://127.0.0.1:3000\nSECRET=from-file\n');

describe('local environment files', () => {
  it('reads the file when there is one, whatever the process holds', () => {
    expect(readLocalEnvironmentFile(file, template, { environment: { SECRET: 'from-process' } }))
      .toEqual({ ORIGIN: 'http://127.0.0.1:3000', SECRET: 'from-file' });
  });

  it('reads a missing file\'s inputs from the process and keeps the template\'s settings', () => {
    const environment = { ORIGIN: 'https://preview.example', SECRET: 'from-process', UNLISTED: 'ignored' };
    expect(readLocalEnvironmentFile(missing, template, { environment }))
      .toEqual({ ORIGIN: 'http://127.0.0.1:3000', SECRET: 'from-process', TOKEN: '', FLAG: 'false' });
    expect(localEnvironmentFallback(template, { environment, local: { SECRET: 'settled', ORIGIN: 'other' } }))
      .toMatchObject({ ORIGIN: 'http://127.0.0.1:3000', SECRET: 'settled' });
    expect(processInputNames(template, environment)).toEqual(['SECRET']);
  });

  it('writes values that read back unchanged', () => {
    const values = { PLAIN: 'value', JSON: '{"keys":[{"id":"a\'b"}]}', BOTH: 'it\'s "quoted"', EMPTY: '' };
    const text = formatLocalEnvironmentFile(values);
    const written = join(directory, '.env.written');
    writeFileSync(written, text);
    expect(readLocalEnvironmentFile(written, template)).toEqual(values);
    expect(() => formatLocalEnvironmentFile({ KEY: 'one\ntwo' })).toThrow(/^KEY cannot/u);
  });
});

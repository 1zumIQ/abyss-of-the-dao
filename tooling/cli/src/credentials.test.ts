import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  credentialFingerprint,
  operatorCredentialPath,
  removeOperatorToken,
  resolveOperatorToken,
  storeOperatorToken,
} from './credentials';

const token = 'operator-token-0123456789abcdefghijkl';
let root: string;
let environment: Record<string, string>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daoyuan-credentials-'));
  environment = { XDG_CONFIG_HOME: root };
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('operator credentials', () => {
  it('stores tokens per target in a user-private file', async () => {
    const path = await storeOperatorToken('preview', token, environment);

    expect(path).toBe(join(root, 'daoyuan', 'credentials.json'));
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect((await stat(dirname(path))).mode & 0o777).toBe(0o700);
    expect(await resolveOperatorToken('preview', environment)).toEqual({
      value: token,
      source: 'file',
      fingerprint: credentialFingerprint(token),
    });
    expect(await resolveOperatorToken('production', environment)).toBeNull();
  });

  it('prefers the environment token and refuses files readable by others', async () => {
    await storeOperatorToken('preview', token, environment);
    const injected = 'injected-token-0123456789abcdefghijklm';
    expect(await resolveOperatorToken('preview', { ...environment, DAOYUAN_WORKSHOP_OPERATOR_TOKEN: injected }))
      .toMatchObject({ value: injected, source: 'environment' });

    await chmod(operatorCredentialPath(environment), 0o644);
    await expect(resolveOperatorToken('preview', environment)).rejects.toMatchObject({ status: 'blocked' });
  });

  it('keeps the default Preview token and uses the Production override only for Production', async () => {
    const mixed = { ...environment, DAOYUAN_WORKSHOP_OPERATOR_TOKEN: token, DAOYUAN_WORKSHOP_PRODUCTION_OPERATOR_TOKEN: 'prod-' + token };
    expect((await resolveOperatorToken('preview', mixed))?.value).toBe(token);
    expect((await resolveOperatorToken('production', mixed))?.value).toBe('prod-' + token);
  });

  it('selects the checkout token by target while preserving process overrides', async () => {
    await writeFile(join(root, '.env'), [
      'DAOYUAN_WORKSHOP_PREVIEW_OPERATOR_TOKEN=preview-' + token,
      'DAOYUAN_WORKSHOP_PRODUCTION_OPERATOR_TOKEN=prod-' + token,
    ].join('\n'));
    expect((await resolveOperatorToken('preview', environment, root))?.value).toBe('preview-' + token);
    expect((await resolveOperatorToken('production', environment, root))?.value).toBe('prod-' + token);
    const injected = { ...environment, DAOYUAN_WORKSHOP_OPERATOR_TOKEN: token };
    expect((await resolveOperatorToken('production', injected, root))?.value).toBe(token);
  });

  it('removes one target idempotently and deletes the empty file', async () => {
    await storeOperatorToken('preview', token, environment);
    await storeOperatorToken('production', token, environment);

    expect(await removeOperatorToken('preview', environment)).toBe(true);
    expect(await removeOperatorToken('preview', environment)).toBe(false);
    expect(JSON.parse(await readFile(operatorCredentialPath(environment), 'utf8'))).toMatchObject({
      targets: { production: { token } },
    });
    expect(await removeOperatorToken('production', environment)).toBe(true);
    await expect(stat(operatorCredentialPath(environment))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects malformed tokens', async () => {
    await expect(storeOperatorToken('preview', 'short', environment)).rejects.toMatchObject({ status: 'blocked' });
  });
});

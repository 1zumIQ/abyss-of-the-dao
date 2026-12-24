import { describe, expect, it } from 'vitest';
import { parseEmbedBootstrapRequest } from './embed-request';
import { AUTH_BROWSER_SCHEMA_VERSION } from '@daoyuan/auth/contracts';
import { runPromise } from '@daoyuan/effect-kit/run';

describe('Auth embed bootstrap request parser', () => {
  it('accepts the current envelope', async () => {
    await expect(runPromise(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schemaVersion: AUTH_BROWSER_SCHEMA_VERSION, data: { grant: 'opaque_grant' } }),
    })))).resolves.toBe('opaque_grant');
  });

  it('normalizes a legacy grant body and strips additive fields', async () => {
    await expect(runPromise(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant: 'opaque_grant', additiveField: true }),
    })))).resolves.toBe('opaque_grant');
  });

  it('enforces the byte budget even for an otherwise valid JSON envelope', async () => {
    const body = JSON.stringify({ schemaVersion: AUTH_BROWSER_SCHEMA_VERSION, data: { grant: 'opaque_grant' } });
    const parseBody = (value: string) => runPromise(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: value,
    })));

    await expect(parseBody(body.padEnd(1024))).resolves.toBe('opaque_grant');
    await expect(parseBody(body.padEnd(1025))).resolves.toBeNull();
  });

  it.each([
    '',
    JSON.stringify({}),
    JSON.stringify({ grant: 1 }),
    JSON.stringify({ schemaVersion: 99, data: { grant: 'value' } }),
    '{',
  ])('rejects malformed or unsupported input', async (body) => {
    await expect(runPromise(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })))).resolves.toBeNull();
  });
});

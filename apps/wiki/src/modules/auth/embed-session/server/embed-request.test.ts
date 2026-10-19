import { describe, expect, it } from 'vitest';
import { parseEmbedBootstrapRequest } from './embed-request';
import { encodeEmbedBootstrapRequest } from '@daoyuan/auth/contracts';

describe('Auth embed bootstrap request parser', () => {
  it('accepts the current envelope', async () => {
    await expect(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(encodeEmbedBootstrapRequest({ grant: 'opaque_grant' })),
    }))).resolves.toEqual({ ok: true, grant: 'opaque_grant' });
  });

  it('normalizes a legacy grant body and strips additive fields', async () => {
    await expect(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant: 'opaque_grant', additiveField: true }),
    }))).resolves.toEqual({ ok: true, grant: 'opaque_grant' });
  });

  it('enforces the byte budget even for an otherwise valid JSON envelope', async () => {
    const body = JSON.stringify(encodeEmbedBootstrapRequest({ grant: 'opaque_grant' }));
    const parseBody = (value: string) => parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: value,
    }));

    await expect(parseBody(body.padEnd(1024))).resolves.toEqual({ ok: true, grant: 'opaque_grant' });
    await expect(parseBody(body.padEnd(1025))).resolves.toEqual({ ok: false });
  });

  it.each([
    '',
    JSON.stringify({}),
    JSON.stringify({ grant: 1 }),
    JSON.stringify({ schemaVersion: 99, data: { grant: 'value' } }),
    '{',
  ])('rejects malformed or unsupported input', async (body) => {
    await expect(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }))).resolves.toEqual({ ok: false });
  });
});

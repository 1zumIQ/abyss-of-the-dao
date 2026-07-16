import { parseEmbedBootstrapRequest } from './embed-request';

describe('Auth embed bootstrap request parser', () => {
  it('accepts an exact fallback grant body', async () => {
    await expect(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant: 'opaque_grant' }),
    }))).resolves.toEqual({ ok: true, grant: 'opaque_grant' });
  });

  it.each([
    '',
    JSON.stringify({}),
    JSON.stringify({ grant: 1 }),
    JSON.stringify({ grant: 'value', extra: true }),
    '{',
    'x'.repeat(1025),
  ])('rejects malformed or oversized input', async (body) => {
    await expect(parseEmbedBootstrapRequest(new Request('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }))).resolves.toEqual({ ok: false });
  });
});

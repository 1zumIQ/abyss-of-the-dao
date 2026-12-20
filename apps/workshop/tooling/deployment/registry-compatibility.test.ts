import { describe, expect, it, vi } from 'vitest';
import { proveCurrentRegistry, requireTargetRegistry } from './registry-compatibility';

it('proves a changed head again before allowing activation', async () => {
  const heads = ['1', '2', '2'];
  const verified: string[] = [];
  const result = await proveCurrentRegistry({
    readHead: async () => new Response(heads.shift()),
    async verify(response) {
      const generation = await response.text();
      verified.push(generation);
      return {
        identity: { generation, trustDomain: 'preview', indexSha256: 'a'.repeat(64) },
        copyDescriptorBytes: () => new TextEncoder().encode(generation),
      };
    },
    verifyEmpty: vi.fn(),
  });
  expect(verified).toEqual(['1', '2']);
  expect(result).toMatchObject({ generation: '2' });
});

it('blocks an unreadable replacement head and never treats it as bootstrap', async () => {
  const empty = vi.fn();
  await expect(proveCurrentRegistry({
    readHead: vi.fn().mockResolvedValueOnce(new Response('1')).mockResolvedValueOnce(new Response(null, { status: 404 })),
    verify: async () => ({
      identity: { generation: '1', trustDomain: 'preview', indexSha256: 'a'.repeat(64) },
      copyDescriptorBytes: () => new TextEncoder().encode('1'),
    }),
    verifyEmpty: empty,
  })).rejects.toThrow('recheck');
  expect(empty).not.toHaveBeenCalled();
});

it('bootstraps only after confirming an empty Registry', async () => {
  const verify = vi.fn();
  const missing = () => Promise.resolve(new Response(null, { status: 404 }));
  await expect(proveCurrentRegistry({ readHead: missing, verify, verifyEmpty: async () => undefined })).resolves.toBe('empty');
  await expect(proveCurrentRegistry({
    readHead: missing, verify, verifyEmpty: () => Promise.reject(new Error('history exists')),
  })).rejects.toThrow('history exists');
  expect(verify).not.toHaveBeenCalled();
});

describe('target Registry', () => {
  const handle = { identity: { generation: '1', trustDomain: 'production', indexSha256: 'a'.repeat(64) } } as const;

  it('accepts a fresh head from the target trust domain', () => {
    expect(requireTargetRegistry({ source: 'current', handle }, 'production')).toBe(handle);
  });

  it.each([
    ['another trust domain', { source: 'current', handle }, 'preview'],
    ['a last-known-good copy', { source: 'last-known-good', handle }, 'production'],
  ] as const)('rejects %s', (_label, loaded, target) => {
    expect(() => requireTargetRegistry(loaded, target)).toThrow('Unexpected Workshop Registry environment');
  });
});

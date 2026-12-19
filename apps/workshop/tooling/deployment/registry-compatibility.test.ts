import { expect, it, vi } from 'vitest';
import { proveCurrentRegistry } from './registry-compatibility';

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

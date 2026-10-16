import { beforeEach, expect, it, vi } from 'vitest';

const revalidatePath = vi.hoisted(() => vi.fn());
const deleteByTag = vi.hoisted(() => vi.fn());
vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: deleteByTag }));

vi.mock('next/cache', () => ({ revalidatePath }));

import { revalidateWorkshopConsumerCache } from './consumer-cache';

beforeEach(() => { revalidatePath.mockReset(); deleteByTag.mockReset(); deleteByTag.mockResolvedValue(undefined); });

it('invalidates the exact Workshop consumer layout route pattern', async () => {
  await revalidateWorkshopConsumerCache();

  expect(revalidatePath).toHaveBeenCalledOnce();
  expect(revalidatePath).toHaveBeenCalledWith(
    '/workshop/[locale]/(site)/(consumer)',
    'layout',
  );
});


it('purges tagged API variants while keeping unrelated caches', async () => {
  const cache = new Map([
    ['packages?query=a', 'workshop-registry-public:v1:preview'],
    ['packages?query=b&cursor=c', 'workshop-registry-public:v1:preview'],
    ['publisher', 'workshop-registry-public:v1:preview'],
    ['production', 'workshop-registry-public:v1:production'],
    ['immutable', 'immutable-object'],
  ]);
  deleteByTag.mockImplementation(async (tag: string) => {
    for (const [key, value] of cache) if (value === tag) cache.delete(key);
  });
  await revalidateWorkshopConsumerCache();
  expect([...cache.keys()]).toEqual(['production', 'immutable']);
});

it('propagates a failed CDN purge to the existing retry owner', async () => {
  deleteByTag.mockRejectedValueOnce(new Error('CDN purge rejected'));
  await expect(Promise.resolve().then(() => revalidateWorkshopConsumerCache())).rejects.toThrow('CDN purge rejected');
});

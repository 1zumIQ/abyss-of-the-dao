import { beforeEach, expect, it, vi } from 'vitest';

const revalidatePath = vi.hoisted(() => vi.fn());

vi.mock('next/cache', () => ({ revalidatePath }));

import { revalidateWorkshopConsumerPages } from './consumer-page-cache';

beforeEach(() => revalidatePath.mockReset());

it('invalidates the exact Workshop consumer layout route pattern', () => {
  revalidateWorkshopConsumerPages();

  expect(revalidatePath).toHaveBeenCalledOnce();
  expect(revalidatePath).toHaveBeenCalledWith(
    '/workshop/(consumer)',
    'layout',
  );
});

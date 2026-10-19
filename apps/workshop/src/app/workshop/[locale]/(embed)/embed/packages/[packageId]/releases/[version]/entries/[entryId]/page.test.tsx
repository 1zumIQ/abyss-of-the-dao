/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import WorkshopModalEntryEmbedPage from './page';
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('@/modules/registry/ui/client/WorkshopConsumerPreview', () => ({
  WorkshopConsumerPreview: ({ entry }: { entry: { packageId: string } }) => <p>登录以读取 {entry.packageId}</p>,
}));
describe('Workshop preview document shell', () => {
  it('passes only normalized route identity, without loading protected content', async () => {
    render(await WorkshopModalEntryEmbedPage({ params: Promise.resolve({ packageId: 'dlc%3Adaoyuan.cloud_guest', version: '1.2.0', entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc' }) }));
    expect(screen.getByText('登录以读取 dlc:daoyuan.cloud_guest')).toBeVisible();
  });
  it('rejects malformed identities', async () => {
    await expect(WorkshopModalEntryEmbedPage({ params: Promise.resolve({ packageId: 'invalid', version: 'latest', entryId: 'regex' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

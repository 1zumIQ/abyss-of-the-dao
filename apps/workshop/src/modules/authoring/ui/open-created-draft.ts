'use client';

import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';

import { workshopDataInvalidations } from '@/modules/client-data';

import { draftEditorPath } from './routes';

type CreatedDraft = Readonly<{ draftId: string }>;

/** Opens the trusted editor route after a package command creates a Draft. */
export function useOpenCreatedDraft() {
  const router = useRouter();
  const { mutate } = useSWRConfig();

  return async (createDraft: () => Promise<CreatedDraft>): Promise<void> => {
    const created = await createDraft();
    for (const key of workshopDataInvalidations.authoringPackageChanged()) {
      void mutate(key);
    }
    router.push(draftEditorPath(created.draftId, 'basic'));
  };
}

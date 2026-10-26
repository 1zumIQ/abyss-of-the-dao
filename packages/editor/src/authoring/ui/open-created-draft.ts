'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useRef } from 'react';
import { useSWRConfig } from 'swr';
import { v7 as uuidV7 } from 'uuid';


import { draftEditorPath } from './routes';
import { authoringDataInvalidations } from './data-keys';

type CreatedDraft = Readonly<{ draftId: string }>;

/** Opens the trusted editor route after a package command creates a Draft. */
export function useOpenCreatedDraft() {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const creationRequest = useRef<Readonly<{
    identity: string;
    clientRequestId: string;
  }> | null>(null);

  const openCreatedDraft = useCallback(async (
    createDraft: () => Promise<CreatedDraft>,
  ): Promise<void> => {
    const created = await createDraft();
    for (const key of authoringDataInvalidations.packageChanged()) {
      void mutate(key);
    }
    router.push(draftEditorPath(created.draftId, 'basic'));
  }, [mutate, router]);

  const openReplayableCreatedDraft = useCallback(async (
    identity: string,
    createDraft: (clientRequestId: string) => Promise<CreatedDraft>,
  ): Promise<void> => {
    if (creationRequest.current?.identity !== identity) {
      creationRequest.current = { identity, clientRequestId: uuidV7() };
    }
    const request = creationRequest.current;
    await openCreatedDraft(() => createDraft(request.clientRequestId));
    creationRequest.current = null;
  }, [openCreatedDraft]);

  return { openCreatedDraft, openReplayableCreatedDraft } as const;
}

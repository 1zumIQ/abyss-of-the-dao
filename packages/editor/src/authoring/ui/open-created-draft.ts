'use client';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { useCallback, useRef } from 'react';
import { useSWRConfig } from 'swr';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';


import { draftEditorPath } from './routes';
import { authoringDataInvalidations } from './data-keys';

type CreatedDraft = Readonly<{ draftId: string }>;

/** Opens the trusted editor route after a package command creates a Draft. */
export function useOpenCreatedDraft() {
  const router = usePageRouter();
  const { mutate } = useSWRConfig();
  const creationRequest = useRef<Readonly<{
    identity: string;
    clientRequestId: string;
  }> | null>(null);

  const openCreatedDraft = useCallback((
    createDraft: () => Promise<CreatedDraft>,
  ): Promise<void> => runPromise(Effect.gen(function* () {
    const created = yield* awaitPort(createDraft());
    for (const key of authoringDataInvalidations.packageChanged()) {
      void mutate(key);
    }
    router.push(draftEditorPath(created.draftId, 'basic'));
  })), [mutate, router]);

  const openReplayableCreatedDraft = useCallback((
    identity: string,
    createDraft: (clientRequestId: string) => Promise<CreatedDraft>,
  ): Promise<void> => runPromise(Effect.gen(function* () {
    if (creationRequest.current?.identity !== identity) {
      creationRequest.current = { identity, clientRequestId: uuidV7() };
    }
    const request = creationRequest.current;
    yield* awaitPort(openCreatedDraft(() => createDraft(request.clientRequestId)));
    creationRequest.current = null;
  })), [openCreatedDraft]);

  return { openCreatedDraft, openReplayableCreatedDraft } as const;
}

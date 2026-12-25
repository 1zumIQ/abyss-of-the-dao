'use client';

import { useMemo, type ReactNode } from 'react';
import * as Effect from 'effect/Effect';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { translate } from '@daoyuan/i18n/core';
import { useLocale } from '@daoyuan/i18n/react';
import { SharingClientProvider, type SharingClientDependencies } from '@daoyuan/sharing/client';
import { writesWorkshopShares, type CreateShare } from '@daoyuan/sharing/domain';
import { useToast } from '@daoyuan/ui/toast';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { reportUnfiledWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import { messages } from '@/app/workshop/_lib/application-messages';
import { createWorkshopShareResponseSchemaV1, WORKSHOP_SHARES_API_PATH } from '@/app/workshop/_lib/share-contract';

const REPORT = { subsystem: 'registry', operation: 'create_share' } as const;

const createShare: CreateShare = promiseFunction(Effect.fn('workshop.sharing.create')(function* (request) {
  const { data } = yield* portStep(() => sendWorkshopMutation({
    pathname: WORKSHOP_SHARES_API_PATH,
    body: { schemaVersion: 1, data: request },
    responseSchema: createWorkshopShareResponseSchemaV1,
    report: REPORT,
  }));
  return data;
}));

/**
 * Connects the shared share dialog to the Workshop. Every visitor can copy a
 * page's address; a message needs the signed-in session that the Workshop's
 * writes are admitted by.
 */
export function WorkshopSharingProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { showToast } = useToast();
  const { locale } = useLocale();
  const signedIn = useWorkshopBrowserAuth().snapshot.status === 'authenticated';
  const dependencies = useMemo<SharingClientDependencies>(() => ({
    createShare,
    writesWorkshopShares: signedIn && writesWorkshopShares(process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_ENVIRONMENT),
    reportFailure: (error) => { reportUnfiledWorkshopClientFailure(error, REPORT); },
    formatLinkTitle: (title) => translate(messages, locale, 'metadata.titleTemplate').replace('%s', () => title),
    showToast,
  }), [locale, showToast, signedIn]);

  return <SharingClientProvider dependencies={dependencies}>{children}</SharingClientProvider>;
}

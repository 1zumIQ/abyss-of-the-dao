'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import * as Effect from 'effect/Effect';
import { useCallback, useEffect, useState } from 'react';
import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { workshopModalAssetCodecV4, type WorkshopModalAssetEnvelopeV4 } from '@daoyuan/domain/modal-asset';
import { EmbedModalBridge } from '@daoyuan/modal/embed/ui/modal-bridge';
import { EmbedStatus } from '@daoyuan/modal/embed/ui/status';
import { Button } from '@daoyuan/ui/button';
import { CircleAlert, FileQuestion, LockKeyhole } from 'lucide-react';
import {
  WORKSHOP_OPENING_PRESETS_EMBED_PATH,
  workshopExactReleasePagePath,
  workshopModalEntryEmbedPath,
} from '@daoyuan/content/workshop-identity';
import { WorkshopBrowserAuthProvider, useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import { workshopEntryPreviewApiPath, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import { installOpeningDirectoryBridge, OpeningDirectoryBridgeError, readOpeningDirectory } from './opening-directory-bridge';
import { WorkshopModalContent } from './WorkshopModalContent';

type PreviewContent = (
  | Readonly<{ kind: 'loading' | 'login' | 'denied' | 'error' | 'missing' | 'directory' }>
  | Readonly<{ kind: 'entry'; asset: WorkshopModalAssetEnvelopeV4 }>
);
type PreviewState = PreviewContent & Readonly<{ revision: string; retry: number }>;

type PreviewProps = Readonly<{ entry?: WorkshopModalEntryRouteParams; publicPreview?: boolean }>;

const fetchPublicPreview: typeof fetch = (input, init) => fetch(input, {
  ...init, credentials: 'omit', cache: 'default',
});

type PreviewFailureKind = 'login' | 'denied' | 'missing' | 'error';

function directoryFailureKind(error: unknown): PreviewFailureKind {
  if (!(error instanceof OpeningDirectoryBridgeError)) return 'error';
  return error.code === 'unauthenticated' ? 'login' : error.code === 'forbidden' ? 'denied' : 'error';
}

function previewStatusKind(status: number): PreviewFailureKind {
  return status === 401 ? 'login' : status === 403 ? 'denied' : status === 404 ? 'missing' : 'error';
}

type PreviewResponse = Readonly<{ ok: true; body: unknown }> | Readonly<{ ok: false; status: number }>;

/**
 * Reads one entry's published preview asset, refusing one that names another
 * entry. The request and its body are one step under one signal, so
 * interrupting it while the body streams still aborts the download.
 */
function readEntryPreview(
  request: typeof fetch,
  entry: WorkshopModalEntryRouteParams,
): Effect.Effect<PreviewContent, unknown> {
  return Effect.tryPromise({
    try: async (signal): Promise<PreviewResponse> => {
      const response = await request(workshopEntryPreviewApiPath(entry), { cache: 'no-store', signal });
      return response.ok ? { ok: true, body: await response.json() } : { ok: false, status: response.status };
    },
    catch: (cause) => cause,
  }).pipe(Effect.flatMap((response) => {
    if (!response.ok) return Effect.succeed<PreviewContent>({ kind: previewStatusKind(response.status) });
    return Effect.try({
      try: (): PreviewContent => {
        const asset = workshopModalAssetCodecV4.decode(response.body);
        if (asset.data.packageId !== entry.packageId || asset.data.version !== entry.version || asset.data.entryId !== entry.entryId) {
          throw new Error('Preview identity mismatch');
        }
        return { kind: 'entry', asset };
      },
      catch: (cause) => cause,
    });
  }));
}

function ConsumerPreview({ entry, request, sessionRevision, publicPreview }: PreviewProps & Readonly<{
  request: typeof fetch; sessionRevision: string;
}>) {
  const t = useTranslations(registryMessages);
  const runner = useEffectRunner();
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<PreviewState>({ kind: 'loading', revision: '', retry: -1 });
  const canonicalPath = entry
    ? workshopModalEntryEmbedPath(entry.packageId, entry.version, entry.entryId)
    : WORKSHOP_OPENING_PRESETS_EMBED_PATH;
  const revision = `${sessionRevision}:${canonicalPath}`;

  // The directory page answers its parent through the bridge; each read's
  // outcome also decides what this page shows. Closing the bridge interrupts
  // its read, so a stale read commits nothing.
  useEffect(() => {
    if (entry) return undefined;
    const commit = (value: PreviewContent) => { setState({ ...value, revision, retry }); };
    return installOpeningDirectoryBridge(window, (signal) => runPromise(
      readOpeningDirectory(request, signal).pipe(
        Effect.tap(() => Effect.sync(() => commit({ kind: 'directory' }))),
        Effect.tapError((error) => Effect.sync(() => commit({ kind: directoryFailureKind(error) }))),
      ),
      { signal, runner },
    ), undefined, { runner });
  }, [request, entry, revision, retry, runner]);

  useScopedEffect(() => {
    if (!entry) return undefined;
    return readEntryPreview(request, entry).pipe(
      // Any failure to read the preview shows the retryable error state.
      Effect.orElseSucceed((): PreviewContent => ({ kind: 'error' })),
      Effect.flatMap((content) => Effect.sync(() => setState({ ...content, revision, retry }))),
    );
  }, [request, canonicalPath, entry, revision, retry]);

  const current = state.revision === revision && state.retry === retry ? state : { kind: 'loading' as const };
  if (current.kind === 'entry' && entry) return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <WorkshopModalContent asset={current.asset} detailHref={workshopExactReleasePagePath(entry.packageId, entry.version)} />
    </EmbedModalBridge>
  );
  if (current.kind === 'directory') return null;
  const login = !publicPreview && (current.kind === 'login' || current.kind === 'denied');
  return <EmbedStatus
    canonicalPath={canonicalPath}
    presentation={entry ? 'modal' : 'page'}
    busy={current.kind === 'loading'}
    icon={current.kind === 'loading' ? undefined : login ? <LockKeyhole strokeWidth={1.5} /> : current.kind === 'missing' ? <FileQuestion strokeWidth={1.5} /> : <CircleAlert strokeWidth={1.5} />}
    tone={current.kind === 'error' ? 'error' : 'neutral'}
    title={current.kind === 'loading' ? t("loading_preview") : login ? current.kind === 'login' ? t("sign_in_to_continue_previewing") : t("this_account_has_no_access") : current.kind === 'missing' ? t("content_unavailable") : t("preview_temporarily_unavailable")}
    description={login ? t("sign_in_with_discord_to_continue_previewing") : t("previews_contain_only_published_content_currently_available")}
    action={login ? <LoginAction returnTo={canonicalPath}>{t("sign_in_with_discord")}</LoginAction>
      : current.kind === 'error' || (publicPreview && (current.kind === 'login' || current.kind === 'denied')) ? <Button type="button" onClick={() => setRetry(value => value + 1)}>{t("try_again")}</Button> : undefined}
  />;
}

function AuthorizedPreview({ entry }: PreviewProps) {
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const request = useCallback<typeof fetch>((input, init) => facade.fetchConsumer(
    WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    typeof input === 'string' || input instanceof URL ? input : input.url,
    init,
  ), [facade]);
  const authorizationId = snapshot.consumerAuthorizations.find(
    authorization => authorization.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  )?.authorizationId ?? '';
  return <ConsumerPreview entry={entry} request={request} sessionRevision={`${snapshot.sessionRevision}:${authorizationId}`} />;
}

/** Cacheable identity-only shell; content admission remains at the published API. */
export function WorkshopConsumerPreview({ entry, publicPreview = false }: PreviewProps) {
  return publicPreview
    ? <ConsumerPreview entry={entry} publicPreview request={fetchPublicPreview} sessionRevision="published" />
    : <WorkshopBrowserAuthProvider><AuthorizedPreview entry={entry} /></WorkshopBrowserAuthProvider>;
}

'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import * as Effect from 'effect/Effect';
import { useCallback, useEffect, useState } from 'react';
import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
import { portStep } from '@daoyuan/effect-kit/ports';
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
import { requestWorkshopData, workshopDataFailureKind, type WorkshopDataFailureKind } from '@daoyuan/workshop-client/data';
import { workshopDataFailureDetails } from '@daoyuan/workshop-client/shell/client-http';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import type { OpeningDirectoryErrorCode } from '@daoyuan/domain/opening/bridge';
import { workshopEntryPreviewApiPath, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import { fetchOpeningDirectory, installOpeningDirectoryBridge, OpeningDirectoryBridgeError } from './opening-directory-bridge';
import { releaseDialog } from './release-dialog';

// The opening directory shares this host and never needs the entry renderer.
const entryDialog = releaseDialog('read_entry_preview', () => import('./WorkshopModalContent'));

type PreviewFailureKind = 'login' | 'denied' | 'missing' | 'error';
type PreviewContent =
  | Readonly<{ kind: 'loading' }>
  | Readonly<{ kind: 'directory' }>
  | Readonly<{ kind: PreviewFailureKind; failure: WorkshopFailureDetailsData }>
  | Readonly<{ kind: 'entry'; asset: WorkshopModalAssetEnvelopeV4; Dialog: Effect.Success<typeof entryDialog>['WorkshopModalContent'] }>;
type PreviewState = PreviewContent & Readonly<{ revision: string; retry: number }>;

type PreviewProps = Readonly<{ entry?: WorkshopModalEntryRouteParams; publicPreview?: boolean }>;

const fetchPublicPreview: typeof fetch = (input, init) => fetch(input, {
  ...init, credentials: 'omit', cache: 'default',
});

const PREVIEW_FAILURE_KINDS: Readonly<Partial<Record<WorkshopDataFailureKind | OpeningDirectoryErrorCode, PreviewFailureKind>>> = {
  authentication: 'login', unauthenticated: 'login', forbidden: 'denied', not_found: 'missing',
};

/** What a failed read shows; the read filed the failure, whose details the panel offers to copy. */
function previewFailure(error: unknown): PreviewContent {
  const cause = error instanceof OpeningDirectoryBridgeError ? error.code : workshopDataFailureKind(error);
  return { kind: PREVIEW_FAILURE_KINDS[cause] ?? 'error', failure: workshopDataFailureDetails(error) };
}

/** Reads one entry's published preview asset, refusing one that names another entry. */
function readEntryPreview(
  request: typeof fetch,
  entry: WorkshopModalEntryRouteParams,
): Effect.Effect<WorkshopModalAssetEnvelopeV4, unknown> {
  return portStep((signal) => requestWorkshopData(
    workshopEntryPreviewApiPath(entry),
    workshopModalAssetCodecV4.currentSchema.refine(({ data }) => (
      data.packageId === entry.packageId && data.version === entry.version && data.entryId === entry.entryId
    ), 'Preview names another entry'),
    { subsystem: 'registry', operation: 'read_entry_preview' },
    { fetch: request, signal, bodilessRefusals: true },
  ));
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
  // its read, so a stale read settles nothing.
  useEffect(() => {
    if (entry) return undefined;
    return installOpeningDirectoryBridge(window, (signal) => fetchOpeningDirectory(signal, request), {
      runner,
      onSettled: (failure) => {
        setState({ ...(failure === null ? { kind: 'directory' } : previewFailure(failure)), revision, retry });
      },
    });
  }, [request, entry, revision, retry, runner]);

  useScopedEffect(() => {
    if (!entry) return undefined;
    return Effect.all([readEntryPreview(request, entry), entryDialog], { concurrency: 'unbounded' }).pipe(
      Effect.match({
        onSuccess: ([asset, { WorkshopModalContent }]): PreviewContent => ({ kind: 'entry', asset, Dialog: WorkshopModalContent }),
        onFailure: previewFailure,
      }),
      Effect.flatMap((content) => Effect.sync(() => setState({ ...content, revision, retry }))),
    );
  }, [request, canonicalPath, entry, revision, retry]);

  const current = state.revision === revision && state.retry === retry ? state : { kind: 'loading' as const };
  if (current.kind === 'entry') return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <current.Dialog asset={current.asset} detailHref={workshopExactReleasePagePath(current.asset.data.packageId, current.asset.data.version)} />
    </EmbedModalBridge>
  );
  if (current.kind === 'directory') return null;
  const login = !publicPreview && current.kind === 'login';
  return <EmbedStatus
    details={current.kind === 'loading' || login ? undefined : <FailureDetails {...current.failure} />}
    canonicalPath={canonicalPath}
    presentation={entry ? 'modal' : 'page'}
    busy={current.kind === 'loading'}
    icon={current.kind === 'loading' ? undefined : login ? <LockKeyhole strokeWidth={1.5} /> : current.kind === 'missing' ? <FileQuestion strokeWidth={1.5} /> : <CircleAlert strokeWidth={1.5} />}
    tone={current.kind === 'error' ? 'error' : 'neutral'}
    title={current.kind === 'loading' ? t("loading_preview") : login ? t("sign_in_to_continue_previewing") : current.kind === 'denied' ? t("this_account_has_no_access") : current.kind === 'missing' ? t("content_unavailable") : t("preview_temporarily_unavailable")}
    description={current.kind === 'denied' ? t("preview_access_denied")
      : current.kind === 'error' ? t("preview_load_failed")
        : login ? t("sign_in_with_discord_to_continue_previewing")
          : t("previews_contain_only_published_content_currently_available")}
    action={login ? <LoginAction returnTo={canonicalPath}>{t("sign_in_with_discord")}</LoginAction>
      : current.kind === 'error' || (publicPreview && current.kind === 'login') ? <Button type="button" onClick={() => setRetry(value => value + 1)}>{t("try_again")}</Button> : undefined}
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

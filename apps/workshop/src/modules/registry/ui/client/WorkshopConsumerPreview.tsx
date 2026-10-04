'use client';

import { useEffect, useState } from 'react';
import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { workshopModalAssetCodecV4, type WorkshopModalAssetEnvelopeV4 } from '@daoyuan/catalog/modal/asset';
import { EmbedModalBridge } from '@daoyuan/catalog/embed/ui/modal-bridge';
import { workshopExactReleasePagePath, workshopModalEntryEmbedPath } from '@daoyuan/catalog/embed/protocol/workshop-entry-index';
import { WorkshopBrowserAuthProvider, useWorkshopBrowserAuth } from '@/modules/shell/ui/useWorkshopBrowserAuth';
import { WorkshopLoginAction } from '@/modules/shell/ui/WorkshopLoginAction';
import { workshopEntryPreviewApiPath, type WorkshopModalEntryRouteParams } from '@/modules/registry/domain/preview-route';
import { fetchOpeningDirectory, installOpeningDirectoryBridge, OpeningDirectoryBridgeError } from './opening-directory-bridge';
import { WorkshopModalContent } from './WorkshopModalContent';
import { WorkshopEmbedStatus } from './WorkshopEmbedStatus';

type PreviewContent = (
  | Readonly<{ kind: 'loading' | 'login' | 'denied' | 'error' | 'missing' | 'directory' }>
  | Readonly<{ kind: 'entry'; asset: WorkshopModalAssetEnvelopeV4 }>
);
type PreviewState = PreviewContent & Readonly<{ revision: string; retry: number }>;

function ConsumerPreview({ entry }: Readonly<{ entry?: WorkshopModalEntryRouteParams }>) {
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<PreviewState>({ kind: 'loading', revision: '', retry: -1 });
  const canonicalPath = entry
    ? workshopModalEntryEmbedPath(entry.packageId, entry.version, entry.entryId)
    : '/workshop/embed/opening-presets';
  const authorizationId = snapshot.consumerAuthorizations.find(
    authorization => authorization.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  )?.authorizationId ?? '';
  const revision = `${snapshot.sessionRevision}:${authorizationId}:${canonicalPath}`;

  useEffect(() => {
    const controller = new AbortController();
    const commit = (value: PreviewContent) => {
      if (!controller.signal.aborted) setState({ ...value, revision, retry });
    };
    const fetcher: typeof fetch = (input, init) => facade.fetchConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      typeof input === 'string' || input instanceof URL ? input : input.url,
      { ...init, signal: init?.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal },
    );
    if (!entry) {
      const dispose = installOpeningDirectoryBridge(window, async signal => {
        try {
          const bytes = await fetchOpeningDirectory(signal, fetcher);
          commit({ kind: 'directory' });
          return bytes;
        } catch (error) {
          commit({ kind: error instanceof OpeningDirectoryBridgeError
            ? error.code === 'unauthenticated' ? 'login' : error.code === 'forbidden' ? 'denied' : 'error'
            : 'error' });
          throw error;
        }
      });
      return () => { controller.abort(); dispose(); };
    }
    const path = workshopEntryPreviewApiPath(entry);
    void fetcher(path, { cache: 'no-store' }).then(async response => {
      if (!response.ok) {
        commit({ kind: response.status === 401 ? 'login' : response.status === 403 ? 'denied' : response.status === 404 ? 'missing' : 'error' });
        return;
      }
      const asset = workshopModalAssetCodecV4.decode(await response.json());
      if (asset.data.packageId !== entry.packageId || asset.data.version !== entry.version || asset.data.entryId !== entry.entryId) {
        throw new Error('Preview identity mismatch');
      }
      if (!controller.signal.aborted) setState({ kind: 'entry', asset, revision, retry });
    }).catch(() => commit({ kind: 'error' }));
    return () => controller.abort();
  }, [facade, canonicalPath, entry, revision, retry]);

  const current = state.revision === revision && state.retry === retry ? state : { kind: 'loading' as const };
  if (current.kind === 'entry' && entry) return (
    <EmbedModalBridge canonicalPath={canonicalPath}>
      <WorkshopModalContent asset={current.asset} detailHref={workshopExactReleasePagePath(entry.packageId, entry.version)} />
    </EmbedModalBridge>
  );
  if (current.kind === 'directory') return null;
  const login = current.kind === 'login' || current.kind === 'denied';
  return <WorkshopEmbedStatus
    canonicalPath={canonicalPath}
    presentation={entry ? 'modal' : 'page'}
    busy={current.kind === 'loading'}
    title={current.kind === 'loading' ? '正在读取预览' : current.kind === 'login' ? '登录后继续预览' : current.kind === 'denied' ? '当前账户暂无访问权限' : current.kind === 'missing' ? '内容已不可用' : '暂时无法读取预览'}
    description={current.kind === 'login' ? '登录 Discord 后即可继续预览。' : '预览仅包含当前可用的已发布内容。'}
    action={login ? <WorkshopLoginAction returnTo={canonicalPath}>使用 Discord 登录</WorkshopLoginAction>
      : current.kind === 'error' ? <button type="button" onClick={() => setRetry(value => value + 1)}>重新尝试</button> : undefined}
  />;
}

/** The document carries no protected content or credentials; all content comes from authenticated APIs. */
export function WorkshopConsumerPreview({ entry }: Readonly<{ entry?: WorkshopModalEntryRouteParams }>) {
  return <WorkshopBrowserAuthProvider><ConsumerPreview entry={entry} /></WorkshopBrowserAuthProvider>;
}

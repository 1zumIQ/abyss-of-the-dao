import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { WorkshopConsumerPreview } from '@/modules/registry/ui/client/WorkshopConsumerPreview';
import { workshopModalTestIds } from '../../testing/workshop-modal-asset-fixture';
import { WorkshopAccountSettingsDialog } from '@/modules/shell/ui/WorkshopAccountSettingsDialog';
import { WorkshopLoginAction } from '@/modules/shell/ui/WorkshopLoginAction';
import {
  WorkshopBrowserAuthProvider,
  useWorkshopBrowserAuth,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';

// Only the surrounding product controls are fixture-owned. Login, consent,
// continuation, persistence and logout are the actual Workshop components/ports.
function WorkshopConsumerFixture() {
  const auth = useWorkshopBrowserAuth();
  const [preview, setPreview] = useState(0);
  const [inline, setInline] = useState(false);
  const [resourceStatus, setResourceStatus] = useState<number>();
  const returnTo = '/workshop/__e2e__/dpop';
  async function download() {
    if (!await auth.requestConsumerAuthorization(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID)) return;
    const response = await auth.facade.fetchConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      '/workshop/api/registry/packages/browser-fixture/releases/v1/artifact',
    );
    setResourceStatus(response.status);
  }
  return <>
    <h1>Workshop 认证验收</h1>
    <button onClick={() => auth.openSettings(returnTo)}>打开设置</button>
    <button onClick={() => setInline(true)}>显示页面登录</button>
    <button onClick={() => { void download(); }}>下载内容</button>
    <button onClick={() => setPreview(value => value + 1)}>预览内容</button>
    {preview ? <iframe key={preview} title="Workshop preview" src="/workshop/__e2e__/dpop?preview=1" style={{ width: '95%', height: '50vh' }} /> : null}
    <output aria-label="共享认证状态">{auth.snapshot.session ? 'Cookie 已连接'
      : auth.snapshot.consumerAuthorizations.some((entry) => entry.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID)
        ? 'DPoP 已连接' : '未连接'}</output>
    <output aria-label="下载结果">{resourceStatus === undefined ? '尚未下载' : `资源响应：${resourceStatus}`}</output>
    {inline ? <WorkshopLoginAction returnTo={returnTo} /> : null}
    {auth.dialog ? <WorkshopAccountSettingsDialog
      open
      returnTo={auth.dialog.returnTo}
      onOpenChange={(open) => { if (!open) auth.closeDialog(); }}
      {...(auth.dialog.kind === 'consumer' ? {
        consumerPolicyId: auth.dialog.consumerPolicyId,
        initialError: auth.dialog.initialError,
        onConsumerAuthorized: auth.completeConsumerAuthorization,
      } : {})}
    /> : null}
  </>;
}

createRoot(document.getElementById('workshop-root')!).render(
  new URLSearchParams(location.search).has('preview')
    ? <WorkshopConsumerPreview entry={workshopModalTestIds} />
    : <WorkshopBrowserAuthProvider><WorkshopConsumerFixture /></WorkshopBrowserAuthProvider>,
);

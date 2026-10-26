import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { WorkshopConsumerPreview } from '@daoyuan/registry/ui/client/WorkshopConsumerPreview';
import { workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';
import { WorkshopAccountSettingsDialog } from '@daoyuan/workshop-client/shell/WorkshopAccountSettingsDialog';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import {
  WorkshopBrowserAuthProvider,
  useWorkshopBrowserAuth,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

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
    <h1>Workshop authentication acceptance</h1>
    <button onClick={() => auth.openSettings(returnTo)}>Open settings</button>
    <button onClick={() => setInline(true)}>Show inline sign-in</button>
    <button onClick={() => { void download(); }}>Download content</button>
    <button onClick={() => setPreview(value => value + 1)}>Preview content</button>
    {preview ? <iframe key={preview} title="Workshop preview" src="/workshop/__e2e__/dpop?preview=1" style={{ width: '95%', height: '50vh' }} /> : null}
    <output aria-label="Shared authentication state">{auth.snapshot.session ? 'Cookie connected'
      : auth.snapshot.consumerAuthorizations.some((entry) => entry.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID)
        ? 'DPoP connected' : 'Not connected'}</output>
    <output aria-label="Download result">{resourceStatus === undefined ? 'Not downloaded' : `Resource response: ${resourceStatus}`}</output>
    {inline ? <LoginAction returnTo={returnTo} /> : null}
    {auth.dialog ? <WorkshopAccountSettingsDialog reportingAvailable={false}
      open
      returnTo={auth.dialog.returnTo}
      onOpenChange={(open) => { if (!open) auth.closeDialog(); }}
      {...(auth.dialog.kind === 'consumer' ? {
        consumerPolicyId: auth.dialog.consumerPolicyId,
        initialErrorKey: auth.dialog.initialErrorKey,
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

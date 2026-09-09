import { createBrowserAuthFacade } from '@daoyuan/auth/browser';

// Deliberately use the default browser ports: form navigation, Storage Access,
// result messages, grant bootstrap, and session reads all execute in the browser.
const auth = createBrowserAuthFacade({ surface: 'wiki-iframe' });
const login = document.querySelector<HTMLButtonElement>('#login')!;
const consent = document.querySelector<HTMLInputElement>('#consent')!;
const continuation = document.querySelector<HTMLButtonElement>('#continue')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;

function render() {
  const snapshot = auth.getSnapshot();
  login.disabled = !consent.checked;
  continuation.hidden = !snapshot.flow.continuation;
  continuation.textContent = snapshot.flow.continuation === 'authorize'
    ? '继续 Discord 登录'
    : '已完成授权，继续';
  status.textContent = snapshot.status === 'authenticated'
    ? `已登录：${snapshot.session?.profile.displayName}`
    : snapshot.flow.notice ?? '尚未登录';
}

consent.addEventListener('change', render);
login.addEventListener('click', () => {
  if (!consent.checked) return;
  auth.startLogin('prompt', { returnTo: '/embed/applause' });
});
continuation.addEventListener('click', () => auth.continueLogin());
auth.subscribe(render);
auth.start();
void auth.loadSession();
render();

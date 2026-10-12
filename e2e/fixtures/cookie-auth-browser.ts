import { createBrowserAuthFacade, isBrowserAuthLoginPending } from '@daoyuan/auth/browser';

// Deliberately use the default browser ports: form navigation, Storage Access,
// result messages, grant bootstrap, and session reads all execute in the browser.
const embedded = window.self !== window.top;
const auth = createBrowserAuthFacade({ surface: embedded ? 'wiki-iframe' : 'wiki-top-level' });
const login = document.querySelector<HTMLButtonElement>('#login')!;
const consent = document.querySelector<HTMLInputElement>('#consent')!;
const continuation = document.querySelector<HTMLButtonElement>('#continue')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const logout = document.querySelector<HTMLButtonElement>('#logout')!;
const logoutResult = document.querySelector<HTMLParagraphElement>('#logout-result')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;

function render() {
  const snapshot = auth.getSnapshot();
  const pending = isBrowserAuthLoginPending(snapshot.flow);
  consent.disabled = pending;
  login.disabled = !consent.checked || pending;
  cancel.hidden = !pending;
  logout.hidden = snapshot.status !== 'authenticated';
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
  consent.checked = false;
  auth.startLogin('prompt', { returnTo: embedded ? '/embed/applause' : '/v52' });
  render();
});
continuation.addEventListener('click', () => auth.continueLogin());
cancel.addEventListener('click', () => {
  auth.cancelLogin();
  consent.checked = false;
  render();
});
logout.addEventListener('click', () => {
  logoutResult.textContent = '';
  void auth.logout().then((result) => {
    logoutResult.textContent = result.kind === 'success'
      ? '退出成功' : `退出失败：${result.presentation.message}`;
    render();
  });
});
auth.subscribe(render);
auth.start();
void auth.loadSession();
render();

import { createBrowserAuthFacade, getAuthMessage, isBrowserAuthLoginPending } from '@daoyuan/auth/browser';

// Deliberately use the default browser ports: form and link navigation, Storage
// Access, result polls and session reads all execute in the browser.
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
    ? 'Continue Discord sign-in'
    : 'Authorization complete; continue';
  status.textContent = snapshot.status === 'authenticated'
    ? `Signed in: ${snapshot.session?.profile.displayName}`
    : snapshot.flow.noticeKey ? getAuthMessage(snapshot.flow.noticeKey) : 'Not signed in';
}

consent.addEventListener('change', () => {
  if (consent.checked) auth.prepareLogin('prompt');
  else auth.cancelLogin();
  render();
});
login.addEventListener('click', () => {
  if (!consent.checked) return;
  consent.checked = false;
  auth.startLogin('prompt');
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
      ? 'Signed out' : `Sign-out failed: ${getAuthMessage(result.presentation.messageKey)}`;
    render();
  });
});
auth.subscribe(render);
auth.start();
void auth.loadSession();
render();

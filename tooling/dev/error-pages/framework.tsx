import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

// Resolve the installed Cloudflare runtime's actual fallback, including its own theme styles.
// @ts-expect-error This build-only alias is supplied by the fixture launcher.
import DefaultGlobalError from 'fixture-default-global-error';

const parameters = new URLSearchParams(window.location.search);
const error = Object.assign(new Error('Fixture exception'), {
  ...(parameters.get('case') === 'framework-server-error' ? { digest: 'fixture-1042' } : {}),
});
createRoot(document).render(createElement(DefaultGlobalError, { error }));

// Keep the framework's reload/back controls inside the isolated preview.
document.addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  let status = document.getElementById('framework-fixture-status');
  if (!status) {
    status = document.createElement('output');
    status.id = 'framework-fixture-status';
    status.setAttribute('role', 'status');
    status.style.cssText = 'position:fixed;bottom:1rem;right:1rem;font:12px system-ui;';
    document.body.appendChild(status);
  }
  status.textContent = `Preview action: ${button.textContent}`;
}, true);

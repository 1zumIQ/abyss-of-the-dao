import { messages } from '@/app/composition/route-messages';
import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import Link from 'next/link';

import { DEFAULT_VERSION_KEY, versionPath } from '@daoyuan/catalog/versioning';

export function VersionNotFound() {
  return (
    <main className="l-app-shell">
      <div className="c-state-view c-state-view--error">
        <p><LocalizedMessage message={selectMessage(messages, 'characterDataVersionNotFound')} /></p>
        <Link href={versionPath(DEFAULT_VERSION_KEY)}><LocalizedMessage message={selectMessage(messages, 'returnToDefaultVersion')} /></Link>
      </div>
    </main>
  );
}

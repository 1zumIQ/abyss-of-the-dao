import { messages } from '@/app/composition/route-messages';
import { selectMessage, type LocalizedText } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import Link from 'next/link';

import { DEFAULT_VERSION_KEY, versionPath } from '@daoyuan/catalog/versioning';

export function VersionNotFound({
  message = selectMessage(messages, 'characterDataVersionNotFound'),
}: { message?: LocalizedText }) {
  return (
    <main className="l-app-shell l-app-shell--standalone">
      <div className="c-state-view c-state-view--error">
        <p><LocalizedMessage message={message} /></p>
        <Link href={versionPath(DEFAULT_VERSION_KEY)}><LocalizedMessage message={selectMessage(messages, 'returnToDefaultVersion')} /></Link>
      </div>
    </main>
  );
}

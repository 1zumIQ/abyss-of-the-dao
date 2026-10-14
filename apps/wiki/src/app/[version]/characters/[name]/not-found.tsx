import { messages } from '@/app/composition/route-messages';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import Link from 'next/link';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';
import { versionPath } from '@daoyuan/catalog/versioning';

export default function CharacterNotFound() {
  return (
    <main className="l-app-shell">
      <div className="c-state-view c-state-view--error">
        <p><LocalizedMessage messages={messages} messageKey="characterVersionNotFound" /></p>
        <Link href={versionPath(DEFAULT_VERSION_KEY)}><LocalizedMessage messages={messages} messageKey="returnToDefaultVersion" /></Link>
      </div>
    </main>
  );
}

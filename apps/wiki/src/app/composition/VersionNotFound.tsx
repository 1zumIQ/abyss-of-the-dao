import { messages } from '@/app/composition/route-messages';
import { selectMessage, type LocalizedText } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { FileQuestion } from 'lucide-react';
import { PageLink } from '@daoyuan/ui/page-link';

import { DEFAULT_VERSION_KEY, versionPath } from '@daoyuan/content/versioning';

export function VersionNotFound({
  message = selectMessage(messages, 'characterDataVersionNotFound'),
}: { message?: LocalizedText }) {
  return (
    <main className="l-app-shell l-app-shell--standalone">
      <StatePanel
        icon={<FileQuestion strokeWidth={1.5} />}
        title={<LocalizedMessage message={message} />}
        description={<LocalizedMessage message={selectMessage(messages, 'notFoundDescription')} />}
        action={(
          <Button asChild>
            <PageLink href={versionPath(DEFAULT_VERSION_KEY)}><LocalizedMessage message={selectMessage(messages, 'returnToDefaultVersion')} /></PageLink>
          </Button>
        )}
      />
    </main>
  );
}

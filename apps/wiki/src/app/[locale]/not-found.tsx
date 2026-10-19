import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '@/app/composition/route-messages';
import { VersionNotFound } from '@/app/composition/VersionNotFound';

export default function PageNotFound() {
  return <VersionNotFound message={selectMessage(messages, 'pageNotFound')} />;
}

import { messages } from '@/app/composition/route-messages';
import { selectMessage } from '@daoyuan/i18n/core';
import { VersionNotFound } from '@/app/composition/VersionNotFound';

export default function CharacterNotFound() {
  return <VersionNotFound message={selectMessage(messages, 'characterVersionNotFound')} />;
}

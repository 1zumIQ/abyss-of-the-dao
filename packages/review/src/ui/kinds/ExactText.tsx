import { useTranslations } from '@daoyuan/i18n/react';
import { SourceFold } from '@daoyuan/release-presentation/ui/client/entry-preview/entry-parts';

import { messages } from '../display/messages';

/** What an author wrote, beside its Markdown reading, which leaves out comments, tags and link addresses. */
export function ExactText({ of, source }: Readonly<{ of: 'content' | 'notes'; source: string }>) {
  const translateCopy = useTranslations(messages);
  return source === '' ? null : <SourceFold name={translateCopy(`exacttext.${of}`)} format="Markdown" source={source} />;
}

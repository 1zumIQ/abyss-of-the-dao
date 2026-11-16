import type { MessageParameters } from '@daoyuan/i18n/core';

import type { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

export type LocalPreviewGraphTranslator = (
  key: keyof typeof localPreviewGraphMessages.en,
  params?: MessageParameters,
) => string;

'use client';

import { useEffect } from 'react';
import type { OpeningDirectoryErrorCode } from '@daoyuan/domain/opening/bridge';

import { installOpeningDirectoryBridge } from './opening-directory-bridge';

export function OpeningDirectoryBridge({ accessError }: Readonly<{
  accessError?: OpeningDirectoryErrorCode;
}>) {
  useEffect(() => installOpeningDirectoryBridge(window, undefined, accessError), [accessError]);
  return null;
}

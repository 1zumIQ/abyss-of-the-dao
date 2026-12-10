'use client';

import { useEffect } from 'react';
import type { OpeningDirectoryErrorCode } from '@daoyuan/domain/opening/bridge';
import { useEffectRunner } from '@daoyuan/effect-kit/react';

import { installOpeningDirectoryBridge } from './opening-directory-bridge';

export function OpeningDirectoryBridge({ accessError }: Readonly<{
  accessError?: OpeningDirectoryErrorCode;
}>) {
  const runner = useEffectRunner();
  useEffect(() => installOpeningDirectoryBridge(window, undefined, accessError, { runner }), [accessError, runner]);
  return null;
}

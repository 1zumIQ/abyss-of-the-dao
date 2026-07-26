'use client';

import { useEffect } from 'react';

import { getBrowserWorkshopTavernBridgeClient } from '@/modules/local-preview/client';

export function WorkshopTavernBridgeLifecycle() {
  useEffect(() => getBrowserWorkshopTavernBridgeClient().connect(), []);
  return null;
}

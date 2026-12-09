'use client';

import { useEffect, useState } from 'react';

import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { TimerSlot } from '@daoyuan/applause/client/timer-slot';

/** One timer concern for as long as the component is mounted; unmounting clears it. */
export function useTimerSlot(): TimerSlot {
  const runner = useEffectRunner();
  const [slot] = useState(() => new TimerSlot(runner));
  useEffect(() => () => { slot.clear(); }, [slot]);
  return slot;
}

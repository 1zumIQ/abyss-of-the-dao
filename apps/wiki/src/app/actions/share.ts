'use server';

import * as Effect from 'effect/Effect';
import { headers } from 'next/headers';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runServerEffect } from '@daoyuan/monitoring/effect';
import type { CreateSharePayload, CreateShareResult } from '@daoyuan/sharing/domain';
import { createShareLinkForRequest } from '@/platform/sharing/share-links';

export type { CreateSharePayload } from '@daoyuan/sharing/domain';

// Next.js requires a server action to be an async function; its work runs as an Effect.
export async function createShareAction(payload: CreateSharePayload): Promise<CreateShareResult> {
  return runServerEffect(Effect.gen(function* () {
    const requestHeaders = yield* portStep(() => headers());
    return yield* portStep(() => createShareLinkForRequest(payload, requestHeaders));
  }));
}

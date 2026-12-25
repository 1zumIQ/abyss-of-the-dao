'use server';

import * as Effect from 'effect/Effect';
import { headers } from 'next/headers';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { CreateShareResult, ShareRequest } from '@daoyuan/sharing/domain';
import { createShareLinkForRequest } from '@/platform/sharing/share-links';

// Next.js requires a server action to be an async function; its work runs as an Effect.
export async function createShareAction(request: ShareRequest): Promise<CreateShareResult> {
  return runPromise(Effect.gen(function* () {
    const requestHeaders = yield* portStep(() => headers());
    return yield* portStep(() => createShareLinkForRequest(request, requestHeaders));
  }));
}

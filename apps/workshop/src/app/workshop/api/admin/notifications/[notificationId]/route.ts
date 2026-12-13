import { notificationAdministrationHandlers } from '../_lib/runtime';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ notificationId: string }> }>;

export function GET(request: Request, context: Context): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const { notificationId } = yield* portStep(() => context.params);
    return yield* portStep(() => notificationAdministrationHandlers.get(request, notificationId));
  }));
}
export function PUT(request: Request, context: Context): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const { notificationId } = yield* portStep(() => context.params);
    return yield* portStep(() => notificationAdministrationHandlers.edit(request, notificationId));
  }));
}
export function DELETE(request: Request, context: Context): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const { notificationId } = yield* portStep(() => context.params);
    return yield* portStep(() => notificationAdministrationHandlers.remove(request, notificationId));
  }));
}

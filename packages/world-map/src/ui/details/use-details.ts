import { useEffectEvent, useState, type RefObject } from 'react';
import { listen, nextEvent } from '@daoyuan/effect-kit/dom';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import type { Scene } from '../stage/scene';
import { response, snapshot, type GraphicsInfo, type Result } from './contract';
import { environment, type Runtime, type State } from './report';

const inspect = Effect.fn('map.inspect')(function* (scene: Scene | null, show: (value: Runtime) => void) {
  if (!scene || typeof MessageChannel === 'undefined') return show('unavailable');
  const { port1, port2 } = yield* Effect.acquireRelease(
    Effect.sync(() => new MessageChannel()),
    (channel) => Effect.sync(() => { channel.port1.close(); }),
  );
  // Slow shader compilation can delay a valid reply. Mark the snapshot unavailable but keep listening.
  yield* Effect.forkChild(Effect.sleep('3 seconds').pipe(Effect.andThen(Effect.sync(() => { show('unavailable'); }))));
  port1.start();
  scene.inspect(port2);
  const { data } = yield* nextEvent<MessageEvent<unknown>>(port1, 'message');
  const reply = snapshot.safeParse(data);
  show(reply.success ? reply.data : 'unavailable');
});

const check = Effect.fn('map.check')(function* (api: GraphicsInfo['api'] | null, append: (rows: Result[]) => void) {
  const worker = yield* Effect.acquireRelease(
    Effect.try(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'world-map-checks' })),
    (active) => Effect.sync(() => { active.terminate(); }),
  );
  const finished = yield* Deferred.make<void, 'worker'>();
  const fail = () => { Deferred.doneUnsafe(finished, Effect.fail('worker')); };
  yield* listen<MessageEvent<unknown>>(worker, 'message', ({ data }) => {
    const reply = response.safeParse(data);
    if (!reply.success) return fail();
    append(reply.data.results);
    if (reply.data.done) Deferred.doneUnsafe(finished, Effect.void);
  });
  yield* listen(worker, 'error', (event) => { event.preventDefault(); fail(); });
  yield* Effect.try(() => { worker.postMessage(api); });
  yield* Deferred.await(finished);
});

/** Refresh replaces the snapshot request. Only an explicit run owns a check worker. */
export function useDetails(scene: RefObject<Scene | null>) {
  const [page, setPage] = useState(environment);
  const [runtime, setRuntime] = useState<Runtime>('pending');
  const [state, setState] = useState<State>('idle');
  const [results, setResults] = useState<Result[]>([]);
  useScopedEffect(() => inspect(scene.current, setRuntime), [scene, page]);

  // A late snapshot must not restart a check that is already in flight.
  const renderer = useEffectEvent(() => typeof runtime === 'string' ? null : runtime.graphics?.api ?? null);
  useScopedEffect(() => {
    if (state !== 'working') return;
    const append = (rows: Result[]) => { setResults((before) => before.concat(rows)); };
    return check(renderer(), append).pipe(
      Effect.timeoutOrElse({ duration: '45 seconds', orElse: () => Effect.fail('timeout' as const) }),
      Effect.catch((error) => Effect.sync(() => { append([{ kind: 'failure', stage: error === 'timeout' ? error : 'worker' }]); })),
      Effect.andThen(Effect.sync(() => { setState('done'); })),
    );
  }, [state]);

  return {
    page, runtime, state, results,
    refresh() { setRuntime('pending'); setPage(environment()); setResults([]); setState('idle'); },
    run() { setResults([]); setState('working'); },
    stop() { setState('stopped'); },
  };
}

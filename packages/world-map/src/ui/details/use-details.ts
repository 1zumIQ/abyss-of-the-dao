import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import type { Scene } from '../stage/scene';
import { response, snapshot, type Result } from './contract';
import { environment, type Runtime, type State } from './report';

/** Only the open sheet owns a reply port. A stalled renderer cannot prevent copying the browser report. */
export function useDetails(scene: RefObject<Scene | null>) {
  const runner = useEffectRunner();
  const [page, setPage] = useState(environment);
  const [runtime, setRuntime] = useState<Runtime>('pending');
  const [state, setState] = useState<State>('idle');
  const [results, setResults] = useState<Result[]>([]);
  useEffect(() => {
    if (typeof MessageChannel === 'undefined') {
      setRuntime('unavailable');
      return;
    }
    const life = createLifetime(runner);
    const { port1, port2 } = new MessageChannel();
    life.defer(() => { port1.close(); });
    // A slow first shader compilation may delay a valid reply. Keep listening until refresh or close.
    life.slot().arm('3 seconds', () => { setRuntime('unavailable'); });
    life.listen<MessageEvent<unknown>>(port1, 'message', ({ data }) => {
      const reply = snapshot.safeParse(data);
      setRuntime(reply.success ? reply.data : 'unavailable');
      life.close();
    });
    port1.start();
    scene.current?.inspect(port2);
    return () => { life.close(); };
  }, [scene, page, runner]);

  // A late snapshot must not restart a check that is already in flight.
  const start = useEffectEvent((worker: Worker) => {
    worker.postMessage(typeof runtime === 'string' ? null : runtime.graphics?.api ?? null);
  });
  useEffect(() => {
    if (state !== 'working') return;
    const life = createLifetime(runner);
    const receive = (item: Result) => {
      if (item.kind !== 'done') setResults((before) => [...before, item]);
      if (item.kind === 'done' || item.kind === 'failure' && !item.tile) {
        setState('done');
        life.close();
      }
    };
    const failed = () => { receive({ kind: 'failure', stage: 'worker' }); };
    try {
      const worker = life.acquire(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'world-map-checks' }), (active) => { active.terminate(); });
      life.listen<MessageEvent<unknown>>(worker, 'message', ({ data }) => {
        const item = response.safeParse(data);
        if (item.success) receive(item.data);
        else failed();
      });
      life.listen(worker, 'error', (event) => { event.preventDefault(); failed(); });
      life.slot().arm('45 seconds', () => { receive({ kind: 'failure', stage: 'timeout' }); });
      start(worker);
    } catch {
      failed();
    }
    return () => { life.close(); };
  }, [state, runner]);

  return {
    page, runtime, state, results,
    refresh() { setRuntime('pending'); setPage(environment()); setResults([]); setState('idle'); },
    run() { setResults([]); setState('working'); },
    stop() { setState('stopped'); },
  };
}

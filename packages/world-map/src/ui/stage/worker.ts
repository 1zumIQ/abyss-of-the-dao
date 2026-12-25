import { liveRunner } from '@daoyuan/effect-kit/run';
import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { carryOut, sending, type Beginning, type Call, type Orders, type Reports } from './contract';
import { runMap } from './map';

/** Runs the map on a thread of its own, so that nothing the page does can hold it up. The first message is what it begins with, and all others are orders. */
let orders: Orders | undefined;
globalThis.addEventListener('message', ({ data }: MessageEvent<Beginning | Call<Orders>>) => {
  if (orders) carryOut(orders, data as Call<Orders>);
  else orders = runMap(data as Beginning, sending<Reports>((call) => { globalThis.postMessage(call); }), createLifetime(liveRunner));
});

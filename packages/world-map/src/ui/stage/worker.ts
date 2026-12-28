import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { beginning, receiveOrder, sending, type Orders, type Reports } from './contract';
import { runMap } from './map';

/** Runs the map on a thread of its own, so that nothing the page does can hold it up. The first message is what it begins with, and all others are orders. */
let orders: Orders | undefined;
globalThis.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
  if (orders) receiveOrder(orders, data);
  else orders = runMap(beginning.parse(data), sending<Reports>((call) => { globalThis.postMessage(call); }), createLifetime(liveRunner));
});

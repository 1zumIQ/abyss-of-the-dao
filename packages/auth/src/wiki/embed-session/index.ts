import 'server-only';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

import { redeemEmbedGrant as redeem } from './embed-grant';
import { parseEmbedBootstrapRequest as parseBootstrap } from './embed-request';

export { createEmbedGrant } from './embed-grant';
export type { EmbedGrantRepository } from './embed-grant-repository';
export { createEmbedGrantRepository } from './redis/grant-repository';
export { probeEmbedCookie } from './cookie-probe';

// The Wiki App awaits these entries, so they stay Promise functions built from
// the Effect operations until its routes move to Effect.
export const redeemEmbedGrant = promiseFunction(redeem);
export const parseEmbedBootstrapRequest = promiseFunction(parseBootstrap);

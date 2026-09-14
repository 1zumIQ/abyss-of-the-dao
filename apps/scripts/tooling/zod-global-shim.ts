import type * as Zod from 'zod';
import * as z from 'zod';

declare global {
  // The Tavern host exposes the zod module namespace as `z` for iframe guests.
  var z: typeof Zod;
}

globalThis.z = z;

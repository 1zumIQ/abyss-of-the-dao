import 'server-only';

import { waitUntil } from 'cloudflare:workers';

export function deferWorkshopTask(task: () => Promise<void>): void {
  waitUntil(task());
}

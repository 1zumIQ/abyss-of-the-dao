import 'server-only';

import { after } from 'next/server';

export function deferWorkshopTask(task: () => Promise<void>): void {
  after(task);
}

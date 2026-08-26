import 'server-only';

import { revalidatePath } from 'next/cache';

export function revalidateWorkshopConsumerPages(): void {
  revalidatePath('/workshop/(consumer)', 'layout');
}

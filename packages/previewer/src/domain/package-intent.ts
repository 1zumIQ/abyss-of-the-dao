import { packageVersionSchema } from '@daoyuan/domain/mod-content/primitives';
import * as z from 'zod';

const add = z.object({ operation: z.literal('add-unlocked') });
const remove = z.object({ operation: z.literal('remove') });
const pin = z.object({ operation: z.literal('pin'), version: z.string().min(1).max(64) });

export const packageIntentCommandSchema = z.object({
  packageId: z.string().min(1).max(512),
  intent: z.discriminatedUnion('operation', [add, pin, remove, z.object({ operation: z.literal('clear') })]),
});

export type PackageIntentCommand = Readonly<z.infer<typeof packageIntentCommandSchema>>;
export type PackageIntent = Readonly<PackageIntentCommand['intent']>;

// Projections expose only committed choices. A pin here has a resolved public version.
export const previewVersionSchema = packageVersionSchema.max(64);
export const activePackageIntentSchema = z.discriminatedUnion('operation', [
  add.extend({ version: z.null() }),
  pin.extend({ version: previewVersionSchema }),
  remove.extend({ version: z.null() }),
]);
export type ActivePackageIntent = Readonly<z.infer<typeof activePackageIntentSchema>>;

/** Clearing an intent leaves no choice in the proposal. Only pins name a version. */
export function samePackageIntent(left: PackageIntent | null | undefined, right: PackageIntent | null | undefined) {
  if (left?.operation === 'pin') return right?.operation === 'pin' && left.version === right.version;
  return (left?.operation ?? 'clear') === (right?.operation ?? 'clear');
}

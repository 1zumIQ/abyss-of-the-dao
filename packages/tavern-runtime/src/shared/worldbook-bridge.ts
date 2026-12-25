import * as z from 'zod';

import { isHostRecord } from '../host-operations/values';

export const characterWorldbookBindingsSchema = z.object({
  primary: z.string().nullable(),
  additional: z.array(z.string()),
});

/** SillyTavern reads additional books as a distinct set of non-empty names in first-seen order. */
export function distinctWorldbookNames(names: unknown): unknown {
  return Array.isArray(names) ? [...new Set(names.filter((name) => name !== ''))] : names;
}

export function distinctBindings(bindings: unknown): unknown {
  return isHostRecord(bindings) && Array.isArray(bindings.additional)
    ? { ...bindings, additional: distinctWorldbookNames(bindings.additional) }
    : bindings;
}

export const worldbookSwitchSchema = z.object({
  uid: z.int(),
  expectedEnabled: z.boolean(),
  enabled: z.boolean(),
});

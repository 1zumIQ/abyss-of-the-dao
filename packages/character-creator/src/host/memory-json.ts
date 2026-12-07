import { z } from 'zod';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

/** Match Tavern's JSON persistence for optional fields and native dates. Reject other non-JSON values. */
export const openingMemoryJsonSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string(), z.number().finite(), z.boolean(), z.null(),
  z.array(openingMemoryJsonSchema.optional()).transform((values) => values.map((value) => value === undefined ? null : value)),
  z.record(z.string(), openingMemoryJsonSchema.optional()).transform((value) => Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, JsonValue] => entry[1] !== undefined),
  )),
  z.custom<Date>((value) => {
    if (typeof value !== 'object' || value === null) return false;
    // Generation timestamps may belong to the outer Tavern window.
    try { return Number.isFinite(Date.prototype.getTime.call(value)); }
    catch { return false; }
  }).transform((date) => Date.prototype.toISOString.call(date)),
]));

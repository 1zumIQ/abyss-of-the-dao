import { z } from 'zod';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

// Date#toJSON uses numeric coercion and the instance's toISOString. Native
// methods from another window have the same source but different identities.
const dateJsonMethods = (['toJSON', Symbol.toPrimitive, 'valueOf', 'toISOString'] as const)
  .map((key) => [key, Function.prototype.toString.call(Date.prototype[key])] as const);

/** Match Tavern's JSON persistence for optional fields and native dates. Reject other non-JSON values. */
export const openingMemoryJsonSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string(), z.number().finite(), z.boolean(), z.null(),
  z.array(openingMemoryJsonSchema.optional()).transform((values) => values.map((value) => value === undefined ? null : value)),
  z.record(z.string(), openingMemoryJsonSchema.optional()).transform((value) => Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, JsonValue] => entry[1] !== undefined),
  )),
  z.custom<Date>((value) => {
    if (typeof value !== 'object' || value === null) return false;
    try {
      return Number.isFinite(Date.prototype.getTime.call(value))
        && dateJsonMethods.every(([key, source]) => !Object.hasOwn(value, key)
          && Function.prototype.toString.call(Reflect.get(value, key)) === source);
    } catch { return false; }
  }).transform((date) => Date.prototype.toISOString.call(date)),
]));

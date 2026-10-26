import { z } from 'zod';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

/** Match the host's JSON persistence for optional in-memory fields. Unsupported
 * non-JSON values still fail rather than being silently coerced or discarded. */
export const openingMemoryJsonSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string(), z.number().finite(), z.boolean(), z.null(),
  z.array(openingMemoryJsonSchema.optional()).transform((values) => values.map((value) => value === undefined ? null : value)),
  z.record(z.string(), openingMemoryJsonSchema.optional()).transform((value) => Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, JsonValue] => entry[1] !== undefined),
  )),
]));

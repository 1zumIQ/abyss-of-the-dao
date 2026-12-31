import * as z from 'zod';
import { jsonObjectSchema } from '../../persistence/contracts';
import type { ValidateOpeningMvu } from '../mvu-update';

/** MVU set-command fixture: Zod parses a copy and consumes accepted changes. */
export function createMvuValidator(schema: z.ZodType = jsonObjectSchema): ValidateOpeningMvu {
  return async (variables, commands) => {
    const candidate = jsonObjectSchema.parse(variables.stat_data);
    const command = commands[0]!;
    // Lodash quoted paths strip escape slashes instead of JSON-decoding strings.
    const path = [...command.args[0].matchAll(/\["((?:[^"\\]|\\.)*)"\]/gu)]
      .map((match) => match[1]!.replace(/\\(\\)?/gu, '$1'));
    let parent = candidate;
    for (const key of path.slice(0, -1)) {
      const child = jsonObjectSchema.parse(parent[key] ?? {});
      parent[key] = child; parent = child;
    }
    Object.defineProperty(parent, path.at(-1)!, { value: JSON.parse(command.args[1]), enumerable: true, configurable: true, writable: true });
    const result = schema.safeParse(candidate);
    if (result.success && JSON.stringify(result.data) !== JSON.stringify(variables.stat_data)) {
      variables.stat_data = jsonObjectSchema.parse(result.data);
      commands.splice(0, 1);
    }
  };
}

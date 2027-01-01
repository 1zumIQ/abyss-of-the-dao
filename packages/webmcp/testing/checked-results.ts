import * as z from 'zod';

import type { WebMcpTool } from '@daoyuan/webmcp/registration';

/** Executes the tool as an agent that rejects what the advertised output schema does not describe. */
export function checkedExecute({ execute, outputSchema }: Pick<WebMcpTool, 'execute' | 'outputSchema'>): WebMcpTool['execute'] {
  const described = z.fromJSONSchema(outputSchema as z.core.JSONSchema.JSONSchema);
  return async (...invocation) => {
    const result = await execute(...invocation);
    described.parse(result);
    return result;
  };
}

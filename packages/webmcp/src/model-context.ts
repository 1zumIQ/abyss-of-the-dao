// A page asks for a WebMCP host before it loads or builds any tool, so
// nothing here may import the registration module.

/** Whether the document carries the browser's WebMCP host. */
export function hasWebMcpModelContext(targetDocument: Document): boolean {
  const modelContext: unknown = Reflect.get(targetDocument, 'modelContext');
  return (
    typeof modelContext === 'object'
    && modelContext !== null
    && typeof Reflect.get(modelContext, 'registerTool') === 'function'
  );
}

/** Reports one surface's failed registration, as the browser reports an uncaught error. */
export function reportWebMcpRegistrationFailure(surface: string, error: unknown): void {
  const failure = new Error(`[${surface}] WebMCP registration failed.`, { cause: error });
  const reporter: unknown = Reflect.get(globalThis, 'reportError');
  if (typeof reporter === 'function') Reflect.apply(reporter, globalThis, [failure]);
  else console.error(failure);
}

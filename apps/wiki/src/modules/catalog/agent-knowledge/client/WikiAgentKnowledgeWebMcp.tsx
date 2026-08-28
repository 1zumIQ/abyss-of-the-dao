'use client';

import { registerWebMcpTools } from '@daoyuan/webmcp/registration';
import { useEffect } from 'react';

import { createWikiAgentKnowledgeTools } from './tools';

export type WikiAgentKnowledgeWebMcpProps = Readonly<{
  enabled: boolean;
}>;

function reportRegistrationFailure(error: unknown): void {
  const reporter: unknown = Reflect.get(globalThis, 'reportError');
  if (typeof reporter === 'function') {
    Reflect.apply(reporter, globalThis, [error]);
    return;
  }
  console.error('[Wiki Agent knowledge] WebMCP registration failed.', error);
}

export function WikiAgentKnowledgeWebMcp({
  enabled,
}: WikiAgentKnowledgeWebMcpProps) {
  useEffect(() => {
    if (!enabled) return undefined;

    const controller = new AbortController();
    const tools = createWikiAgentKnowledgeTools({
      origin: window.location.origin,
    });
    void registerWebMcpTools(document, tools, controller).catch(
      reportRegistrationFailure,
    );

    return () => controller.abort();
  }, [enabled]);

  return null;
}

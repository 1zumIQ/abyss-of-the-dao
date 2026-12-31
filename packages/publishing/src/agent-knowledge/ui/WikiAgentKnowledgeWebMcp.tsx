'use client';

import * as Effect from 'effect/Effect';
import { useEffect } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { offerWebMcpTools } from '@daoyuan/webmcp/registration';

export type WikiAgentKnowledgeWebMcpProps = Readonly<{
  enabled: boolean;
}>;

export function WikiAgentKnowledgeWebMcp({
  enabled,
}: WikiAgentKnowledgeWebMcpProps) {
  useEffect(() => {
    if (!enabled) return undefined;
    // Few browsers host WebMCP; only there are the tools and their JSON Schemas worth loading.
    return offerWebMcpTools('Wiki Agent knowledge', portStep(() => import('./tools')).pipe(
      Effect.map(({ createWikiAgentKnowledgeTools }) => createWikiAgentKnowledgeTools({ origin: window.location.origin })),
    ));
  }, [enabled]);

  return null;
}

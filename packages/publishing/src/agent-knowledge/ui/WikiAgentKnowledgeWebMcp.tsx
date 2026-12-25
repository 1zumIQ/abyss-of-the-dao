'use client';

import * as Effect from 'effect/Effect';
import { useEffect } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { hasWebMcpModelContext, reportWebMcpRegistrationFailure } from '@daoyuan/webmcp/model-context';

export type WikiAgentKnowledgeWebMcpProps = Readonly<{
  enabled: boolean;
}>;

export function WikiAgentKnowledgeWebMcp({
  enabled,
}: WikiAgentKnowledgeWebMcpProps) {
  useEffect(() => {
    // Few browsers host WebMCP; only there are the tools and their JSON Schemas worth loading.
    if (!enabled || !hasWebMcpModelContext(document)) return undefined;

    const controller = new AbortController();
    fork(portStep(() => import('./tools')).pipe(
      Effect.andThen(({ registerWikiAgentKnowledgeTools }) => portStep(() => registerWikiAgentKnowledgeTools(controller))),
      Effect.catch((error) => Effect.sync(() => reportWebMcpRegistrationFailure('Wiki Agent knowledge', error))),
    ));

    return () => controller.abort();
  }, [enabled]);

  return null;
}

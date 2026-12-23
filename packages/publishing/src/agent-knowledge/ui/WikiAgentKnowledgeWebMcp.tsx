'use client';

import * as Effect from 'effect/Effect';
import { useEffect } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { registerWebMcpTools, reportWebMcpRegistrationFailure } from '@daoyuan/webmcp/registration';

import { createWikiAgentKnowledgeTools } from './tools';

export type WikiAgentKnowledgeWebMcpProps = Readonly<{
  enabled: boolean;
}>;

export function WikiAgentKnowledgeWebMcp({
  enabled,
}: WikiAgentKnowledgeWebMcpProps) {
  useEffect(() => {
    if (!enabled) return undefined;

    const controller = new AbortController();
    const tools = createWikiAgentKnowledgeTools({
      origin: window.location.origin,
    });
    fork(portStep(() => registerWebMcpTools(document, tools, controller)).pipe(
      Effect.catch((error) => Effect.sync(() => reportWebMcpRegistrationFailure('Wiki Agent knowledge', error))),
    ));

    return () => controller.abort();
  }, [enabled]);

  return null;
}

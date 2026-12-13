'use client';

import * as Effect from 'effect/Effect';
import { useEffect } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { registerWebMcpTools } from '@daoyuan/webmcp/registration';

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
    fork(portStep(() => registerWebMcpTools(document, tools, controller)).pipe(
      Effect.catch((error) => Effect.sync(() => reportRegistrationFailure(error))),
    ));

    return () => controller.abort();
  }, [enabled]);

  return null;
}

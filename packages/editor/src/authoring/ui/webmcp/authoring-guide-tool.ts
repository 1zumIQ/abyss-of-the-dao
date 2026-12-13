'use client';
import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  emptyInputSchema,
  readToolAnnotations,
  safely,
  throwIfAborted,
  WorkshopWebMcpError,
} from './draft-tool-runtime';

export function createAuthoringGuideTool(): WebMcpTool {
  return createWebMcpTool({
    name: 'daoyuan.workshop.read_authoring_guide',
    title: "Read the DaoYuan MOD authoring guide",
    description: "Read this guide before creating a DaoYuan MOD to learn about source research, worldbook authoring, and draft operations. Includes MVU fields and upstream API documentation links.",
    inputSchema: emptyInputSchema,
    annotations: readToolAnnotations(),
    execute: (_input, { signal }) => safely("The MOD authoring guide could not be loaded.", Effect.gen(function* () {
      throwIfAborted(signal);
      const url = new URL('/workshop/authoring-guide.md', window.location.origin);
      const response = yield* awaitPort(fetch(url, {
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers: { Accept: 'text/markdown' },
        signal,
      }));
      const mediaType = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
      if (
        !response.ok
        || response.redirected
        || (response.url !== '' && response.url !== url.href)
        || mediaType !== 'text/markdown'
      ) {
        throw new WorkshopWebMcpError('AUTHORING_GUIDE_UNAVAILABLE', "The MOD authoring guide is temporarily unavailable.");
      }
      const markdown = yield* awaitPort(response.text());
      throwIfAborted(signal);
      if (!markdown.trim()) {
        throw new WorkshopWebMcpError('AUTHORING_GUIDE_UNAVAILABLE', "The MOD authoring guide is temporarily unavailable.");
      }
      return { markdown };
    })),
  });
}

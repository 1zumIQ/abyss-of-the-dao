import 'server-only';

import { acceptsAgentMarkdown } from '@daoyuan/publishing/negotiation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { negotiatedMarkdownPath } from '@/platform/publishing/negotiated-routes';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** Select the Markdown representation before vinext matches its cacheable handler. */
export function serveNegotiatedMarkdown(
  request: Request,
  dispatch: (request: Request) => Response | Promise<Response>,
): Promise<Response | null> {
  return runPromise(Effect.gen(function* () {
    if (
      (request.method !== 'GET' && request.method !== 'HEAD')
      || request.headers.get('RSC') === '1'
      || !acceptsAgentMarkdown(request.headers.get('Accept'))
    ) return null;

    const destination = new URL(request.url);
    const markdownPath = negotiatedMarkdownPath(destination.pathname, true, isAgentFriendlyEnabled(process.env));
    if (markdownPath === undefined) return null;
    destination.pathname = markdownPath;
    const response = yield* portStep(() => dispatch(new Request(destination, request)));
    const headers = new Headers(response.headers);
    headers.append('Vary', 'Accept');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }));
}

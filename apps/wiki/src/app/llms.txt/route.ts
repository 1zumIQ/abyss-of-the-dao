import { notFound } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createLlmsTxtResponse,
  renderLlmsTxt,
} from '@daoyuan/publishing/markdown';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export const dynamic = 'force-static';

export function GET() {
  return runPromise(portStep(() => {
    if (!isAgentFriendlyEnabled(process.env)) notFound();
    return createLlmsTxtResponse(renderLlmsTxt(resolveMetadataBaseUrl()));
  }));
}

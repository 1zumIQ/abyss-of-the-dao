import {
  handleCharacterMarkdownRoute,
  type CharacterMarkdownParams,
} from '@/platform/publishing/server/agent-markdown-routes';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md. Entries render
// on demand; the handler answers unknown versions and entries with 404.
export const revalidate = 31_536_000;

export function GET(_request: Request, { params }: { params: Promise<CharacterMarkdownParams> }) {
  return runPromise(portStep(() => handleCharacterMarkdownRoute(params, 'negotiated')));
}

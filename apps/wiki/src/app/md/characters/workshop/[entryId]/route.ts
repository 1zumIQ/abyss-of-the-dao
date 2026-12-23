import {
  handleWorkshopEntryMarkdownRoute,
  type WorkshopEntryMarkdownParams,
} from '@/platform/publishing/server/agent-markdown-routes';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

// Rendered per request and never stored: a route handler's 404 is not stored,
// so a stored copy of an entry that left its Dataset would never be replaced.
// Each request reads the strongly consistent catalog pointer.
export const dynamic = 'force-dynamic';

export function GET(_request: Request, { params }: { params: Promise<WorkshopEntryMarkdownParams> }) {
  return runPromise(portStep(() => handleWorkshopEntryMarkdownRoute(params, 'character')));
}

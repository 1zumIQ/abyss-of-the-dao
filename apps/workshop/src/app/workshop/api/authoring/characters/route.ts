import { workshopQuickCharacterHttpHandler } from '../../_lib/authoring-quick-character-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopQuickCharacterHttpHandler(request);
}

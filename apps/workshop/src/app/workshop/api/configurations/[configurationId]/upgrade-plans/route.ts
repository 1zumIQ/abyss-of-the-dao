import { workshopConfigurationHttpHandlers } from '../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ configurationId: string }> }>;

export function POST(request: Request, context: Context): Promise<Response> {
  return workshopConfigurationHttpHandlers.planUpgrade(request, context.params);
}

import { workshopConfigurationWriteRetired } from '../../_lib/retirement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ configurationId: string }> }>;

export function POST(_request: Request, _context: Context): Response {
  return workshopConfigurationWriteRetired();
}

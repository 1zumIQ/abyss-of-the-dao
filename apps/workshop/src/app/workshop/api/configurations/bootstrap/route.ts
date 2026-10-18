import { workshopConfigurationWriteRetired } from '../_lib/retirement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(_request: Request): Response {
  return workshopConfigurationWriteRetired();
}

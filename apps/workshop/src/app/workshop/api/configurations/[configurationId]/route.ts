import {
  workshopConfigurationReadRetired,
  workshopConfigurationReadRetiredHead,
  workshopConfigurationWriteRetired,
} from '../_lib/retirement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ configurationId: string }> }>;

export function GET(_request: Request, _context: Context): Response {
  return workshopConfigurationReadRetired();
}

export function HEAD(_request: Request, _context: Context): Response {
  return workshopConfigurationReadRetiredHead();
}

export function PATCH(_request: Request, _context: Context): Response {
  return workshopConfigurationWriteRetired();
}

export function DELETE(_request: Request, _context: Context): Response {
  return workshopConfigurationWriteRetired();
}

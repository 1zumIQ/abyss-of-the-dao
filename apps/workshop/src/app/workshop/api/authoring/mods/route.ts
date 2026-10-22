import { workshopPackageCreateHttpHandlers } from '../_lib/package-create-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopPackageCreateHttpHandlers.createMod(request);
}

import {
  createDrizzleWorkshopOperatorProfileReader,
} from '@daoyuan/workshop-governance/identity/server/operator-profile';

import { admitWorkshopApiIdentity } from '@/app/workshop/api/_lib/site-rate-limit';
import { withWorkshopDb } from '@/platform/database';

import { createWorkshopOperatorWhoamiHandler } from '../_lib/whoami';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createWorkshopOperatorWhoamiHandler({
  environment: process.env,
  admit: admitWorkshopApiIdentity,
  profiles: createDrizzleWorkshopOperatorProfileReader(withWorkshopDb),
});

import 'server-only';

import { admitWorkshopApiIdentity } from '@/app/workshop/api/_lib/site-rate-limit';
import { bindWorkshopReadOnlyRequestIdentity } from './read-only-identity-service';

/** Private HTTP reads admit the verified identity before opening a read transaction. */
export const workshopReadOnlyRequestIdentity = bindWorkshopReadOnlyRequestIdentity(admitWorkshopApiIdentity);

import 'server-only';

import { readWorkshopScriptReviewAgentSettingsView } from '#workshop/provider/script-review-agent-settings';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { requireScriptReviewAdministrationAccess } from '@daoyuan/workshop-governance/administration/server/access-policy';

import { createWorkshopScriptReviewAdminHttpHandlers } from './handlers';

export const workshopScriptReviewAdminHttpHandlers = createWorkshopScriptReviewAdminHttpHandlers({
  environment: process.env,
  requireAccess: (request, environment) => (
    requireScriptReviewAdministrationAccess(request, workshopReadOnlyRequestIdentity, environment)
  ),
  readView: readWorkshopScriptReviewAgentSettingsView,
});

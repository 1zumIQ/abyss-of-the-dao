import { scriptReviewAgentSettingsViewCodec } from '@daoyuan/script-review/domain/agent-settings';
import { requireScriptReviewAdministrationAccess } from '@daoyuan/workshop-administration/server/access-policy';
import { readWorkshopScriptReviewAgentSettingsView } from '#workshop/provider/script-review-settings';

import { createAgentSettingsGet } from '../../_lib/agent-settings-get';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createAgentSettingsGet({
  requireAccess: requireScriptReviewAdministrationAccess,
  readView: readWorkshopScriptReviewAgentSettingsView,
  encode: scriptReviewAgentSettingsViewCodec.encode,
  operation: 'get_script_review_agent_settings',
});

import { wikiAgentSettingsViewCodec } from '@daoyuan/wiki-authoring/agent/settings';
import { requireWikiContentAdministrationAccess } from '@daoyuan/workshop-administration/server/access-policy';
import { readWorkshopWikiAgentSettingsView } from '#workshop/provider/wiki-agent-settings';

import { createAgentSettingsGet } from '../../_lib/agent-settings-get';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createAgentSettingsGet({
  requireAccess: requireWikiContentAdministrationAccess,
  readView: readWorkshopWikiAgentSettingsView,
  encode: wikiAgentSettingsViewCodec.encode,
  operation: 'get_wiki_agent_settings',
});

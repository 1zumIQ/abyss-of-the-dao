import 'server-only';

import { evaluateWorkshopEditorScriptsAvailability } from '#workshop/provider/production-access';
import { createWorkshopDraftSectionCommands } from '@daoyuan/editor/authoring/server/section-commands';
import { requireWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

/** Editor's Draft section commands with this deployment's script availability and environment. */
export const workshopDraftSectionCommands = createWorkshopDraftSectionCommands({
  scriptAuthoringEnabled: evaluateWorkshopEditorScriptsAvailability,
  deploymentEnvironment: () => requireWorkshopDeploymentEnvironment(process.env),
});

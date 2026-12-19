import 'server-only';

import { evaluateWorkshopEditorScriptsAvailability } from '#workshop/provider/production-access';
import { createDrizzleWorkshopEntryContentPersistence } from '@daoyuan/assets/server/drizzle-entry-content-persistence';
import { preparePatchUpload } from '@daoyuan/assets/server/entry-content-operations';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import { withWorkshopDb } from '@/platform/database';
import { createWorkshopDraftSectionCommands } from '@daoyuan/editor/authoring/server/section-commands';
import { requireWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { workshopEditorReplacementOriginals } from '@/platform/replacements/runtime';

/** Editor's Draft section commands with this deployment's script availability, environment and replacement originals. */
export const workshopDraftSectionCommands = createWorkshopDraftSectionCommands({
  scriptAuthoringEnabled: evaluateWorkshopEditorScriptsAvailability,
  deploymentEnvironment: () => requireWorkshopDeploymentEnvironment(process.env),
  replacementOriginals: workshopEditorReplacementOriginals,
  uploadPatch: input => preparePatchUpload({
    persistence: createDrizzleWorkshopEntryContentPersistence(drizzleDraftAdmission),
    blobPlatform: createWorkshopBlobPlatform(),
    runTransaction: operation => withWorkshopDb(database => database.transaction(operation), process.env),
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  }, input),
});

import 'server-only';

import {
  savedAuthoringDraftSchemaV1,
  workshopDraftLocatorSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  updateDraftRelationsBodySchemaV1,
  updateDraftRelationsCommandSchemaV1,
} from '@daoyuan/editor/domain/section-mutations';
import { WORKSHOP_AUTHORING_COMMAND_MAX_BYTES } from '@daoyuan/editor/domain/section-size';

import { updateWorkshopDraftRelations } from './relation-mutation';
import type { WorkshopAuthoringCommand } from './section-commands';

/**
 * The relations save, apart from the other section commands so that only the
 * relations route reads the Registry catalog.
 */
export const workshopDraftRelationsCommand = {
  bodySchema: updateDraftRelationsBodySchemaV1,
  parametersSchema: workshopDraftLocatorSchema,
  commandSchema: updateDraftRelationsCommandSchemaV1,
  operation: 'updateRelations',
  maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
  resultSchema: savedAuthoringDraftSchemaV1,
  invoke: updateWorkshopDraftRelations,
} as const satisfies WorkshopAuthoringCommand;

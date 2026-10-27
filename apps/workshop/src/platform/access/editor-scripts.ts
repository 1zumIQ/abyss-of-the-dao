import 'server-only';

import { cache } from 'react';

import { evaluateWorkshopEditorScriptsAvailability } from '#workshop/provider/production-access';

/**
 * Request-scoped Editor script availability passed to Editor as one boolean.
 * It gates no mutation, validation, review, publication or Registry path.
 */
export const readWorkshopEditorScriptAvailability = cache(
  evaluateWorkshopEditorScriptsAvailability,
);

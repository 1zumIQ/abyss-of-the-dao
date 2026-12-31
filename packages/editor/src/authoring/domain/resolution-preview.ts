import * as z from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  candidateReplacementsSchema,
  prePublicationResolutionFindingSchema,
  prePublicationResolvedAttemptSchema,
} from '@daoyuan/domain/resolution';

import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';

export const workshopDraftResolutionPreviewVersionSchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.strictObject({
      status: z.literal('valid'),
      value: packageVersionSchema,
    }),
    z.strictObject({
      status: z.literal('invalid'),
      value: z.string(),
      code: z.enum(['VERSION_REQUIRED', 'VERSION_INVALID']),
      message: z.string().min(1),
    }),
  ],
).superRefine((version, context) => {
  if (version.status === 'valid') return;

  if (packageVersionSchema.safeParse(version.value).success) {
    context.addIssue({
      code: 'custom',
      path: ['status'],
      message: 'A valid release version must use the valid status',
    });
    return;
  }

  const expectedCode = version.value.length === 0
    ? 'VERSION_REQUIRED'
    : 'VERSION_INVALID';
  if (version.code !== expectedCode) {
    context.addIssue({
      code: 'custom',
      path: ['code'],
      message: 'Version issue code must match the author input',
    });
  }
});

/** Browser/RSC transport root; version and resolver attempt identities stay strict. */
export const workshopDraftResolutionPreviewSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  version: workshopDraftResolutionPreviewVersionSchemaV1,
  resolvable: z.boolean(),
  compatibleCoreVersions: z.array(packageVersionSchema),
  /** The selected graph of each compatible core. */
  attempts: z.array(prePublicationResolvedAttemptSchema),
  /** Every constraint that blocks a core the Draft's own core range admits. Never a review decision. */
  findings: z.array(prePublicationResolutionFindingSchema),
  /** Which exact owner versions this Draft's replacements meet. */
  replacements: candidateReplacementsSchema,
}).superRefine((preview, context) => {
  const attemptVersions = preview.attempts.map(({ coreVersion }) => coreVersion);
  if (new Set(attemptVersions).size !== attemptVersions.length) {
    context.addIssue({
      code: 'custom',
      path: ['attempts'],
      message: 'Resolution preview core versions must be unique',
    });
  }

  if (
    preview.compatibleCoreVersions.length !== attemptVersions.length
    || preview.compatibleCoreVersions.some((version, index) => version !== attemptVersions[index])
  ) {
    context.addIssue({
      code: 'custom',
      path: ['compatibleCoreVersions'],
      message: 'Compatible core versions must exactly match resolved attempts',
    });
  }
  if (preview.resolvable !== (attemptVersions.length > 0)) {
    context.addIssue({
      code: 'custom',
      path: ['resolvable'],
      message: 'Resolution preview status must match resolved attempts',
    });
  }
});

export type WorkshopDraftResolutionPreviewVersionV1 = z.infer<
  typeof workshopDraftResolutionPreviewVersionSchemaV1
>;
export type WorkshopDraftResolutionPreviewV1 = z.infer<
  typeof workshopDraftResolutionPreviewSchemaV1
>;

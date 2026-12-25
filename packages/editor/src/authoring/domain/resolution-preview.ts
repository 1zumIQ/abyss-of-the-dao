import * as z from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  prePublicationCandidateResolutionAttemptSchemaV1,
} from '@daoyuan/domain/resolution';

import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';

const workshopDraftResolutionPreviewAttemptSchemaV1 =
  prePublicationCandidateResolutionAttemptSchemaV1;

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
  attempts: z.array(workshopDraftResolutionPreviewAttemptSchemaV1).min(1),
}).superRefine((preview, context) => {
  const attemptVersions = preview.attempts.map(({ coreVersion }) => coreVersion);
  if (new Set(attemptVersions).size !== attemptVersions.length) {
    context.addIssue({
      code: 'custom',
      path: ['attempts'],
      message: 'Resolution preview core versions must be unique',
    });
  }

  const resolvedVersions = preview.attempts.flatMap((attempt) => (
    attempt.status === 'resolved' ? [attempt.coreVersion] : []
  ));
  if (
    preview.compatibleCoreVersions.length !== resolvedVersions.length
    || preview.compatibleCoreVersions.some((version, index) => (
      version !== resolvedVersions[index]
    ))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['compatibleCoreVersions'],
      message: 'Compatible core versions must exactly match resolved attempts',
    });
  }
  if (preview.resolvable !== (resolvedVersions.length > 0)) {
    context.addIssue({
      code: 'custom',
      path: ['resolvable'],
      message: 'Resolution preview status must match resolved attempts',
    });
  }
});

export type WorkshopDraftResolutionPreviewAttemptV1 = z.infer<
  typeof workshopDraftResolutionPreviewAttemptSchemaV1
>;
export type WorkshopDraftResolutionPreviewVersionV1 = z.infer<
  typeof workshopDraftResolutionPreviewVersionSchemaV1
>;
export type WorkshopDraftResolutionPreviewV1 = z.infer<
  typeof workshopDraftResolutionPreviewSchemaV1
>;

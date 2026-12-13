import 'server-only';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
  workshopRoleGrantIdSchema,
  workshopRoleSchema,
  workshopSecurityAuditEventIdSchema,
  type WorkshopPublisherAdminMutationResultV1,
  type WorkshopProfileStatus,
  type WorkshopRole,
} from '@daoyuan/workshop-governance/identity/domain';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export { WORKSHOP_OPERATOR_ROLE_GRANT_REASON } from '@daoyuan/workshop-governance/identity/domain';

const operatorRoleGrantInputSchema = z.strictObject({
  apply: z.boolean(),
  role: workshopRoleSchema,
  targetPublisherId: publisherIdSchema,
});

const canonicalRoleOrder = Object.freeze({
  moderator: 0,
  admin: 1,
} satisfies Record<WorkshopRole, number>);

function canonicalRoles(roles: Iterable<WorkshopRole>): WorkshopRole[] {
  return [...new Set(roles)].sort(
    (left, right) => canonicalRoleOrder[left] - canonicalRoleOrder[right],
  );
}

export type WorkshopOperatorRoleGrantTarget = Readonly<{
  bootstrapCompleted: boolean;
  profileId: string;
  publisherId: string;
  roles: readonly WorkshopRole[];
  securityRevision: number;
  status: WorkshopProfileStatus;
}>;

export type WorkshopOperatorRoleGrantRecord = Readonly<{
  createOccurredAt: () => Date;
  createRoleGrantId: () => string;
  expectedSecurityRevision: number;
  mutationId: string;
  publisherId: string;
  reason: typeof WORKSHOP_OPERATOR_ROLE_GRANT_REASON;
  role: WorkshopRole;
}>;

export interface WorkshopOperatorRoleGrantPersistence<Transaction> {
  inspectRoleGrant(
    transaction: Transaction,
    targetPublisherId: string,
  ): Promise<WorkshopOperatorRoleGrantTarget | null>;
  grantRole(
    transaction: Transaction,
    record: WorkshopOperatorRoleGrantRecord,
  ): Promise<WorkshopPublisherAdminMutationResultV1>;
}

export type WorkshopOperatorRoleGrantOutcome = Readonly<{
  changed: boolean;
  mode: 'applied' | 'dry-run' | 'unchanged';
  mutationId: string | null;
  publisherId: string;
  reason: typeof WORKSHOP_OPERATOR_ROLE_GRANT_REASON;
  role: WorkshopRole;
  roles: readonly WorkshopRole[];
  securityRevision: number;
  status: WorkshopProfileStatus;
}>;

type WorkshopOperatorRoleGrantErrorCode =
  | 'BOOTSTRAP_REQUIRED'
  | 'TARGET_PROFILE_NOT_FOUND';

export class WorkshopOperatorRoleGrantError extends Error {
  constructor(
    readonly code: WorkshopOperatorRoleGrantErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopOperatorRoleGrantError';
  }
}

type WorkshopOperatorRoleGrantIdGenerator = () => string;
type WorkshopOperatorRoleGrantClock = () => Date;

function currentTime(now: WorkshopOperatorRoleGrantClock): Date {
  const value = now();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new TypeError('Workshop operator role grant clock returned an invalid date');
  }
  return new Date(value);
}

export function createWorkshopOperatorRoleGrantService<Transaction>(
  persistence: WorkshopOperatorRoleGrantPersistence<Transaction>,
  generateId: WorkshopOperatorRoleGrantIdGenerator = uuidV7,
  now: WorkshopOperatorRoleGrantClock = () => new Date(),
) {
  return Object.freeze({
    grantRole(
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopOperatorRoleGrantOutcome> {
      return runPromise(Effect.gen(function* () {
        const parsed = operatorRoleGrantInputSchema.parse(input);
        const target = yield* awaitPort(persistence.inspectRoleGrant(
          transaction,
          parsed.targetPublisherId,
        ));
        if (!target) {
          throw new WorkshopOperatorRoleGrantError(
            'TARGET_PROFILE_NOT_FOUND',
            'The target Workshop publisher profile does not exist',
          );
        }
        if (!target.bootstrapCompleted) {
          throw new WorkshopOperatorRoleGrantError(
            'BOOTSTRAP_REQUIRED',
            'The first Workshop administrator must be bootstrapped before operator grants',
          );
        }

        if (target.roles.includes(parsed.role)) {
          return Object.freeze({
            changed: false,
            mode: 'unchanged' as const,
            mutationId: null,
            publisherId: target.publisherId,
            reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
            role: parsed.role,
            roles: [...target.roles],
            securityRevision: target.securityRevision,
            status: target.status,
          });
        }

        if (!parsed.apply) {
          return Object.freeze({
            changed: false,
            mode: 'dry-run' as const,
            mutationId: null,
            publisherId: target.publisherId,
            reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
            role: parsed.role,
            roles: canonicalRoles([...target.roles, parsed.role]),
            securityRevision: target.securityRevision,
            status: target.status,
          });
        }

        const mutationId = workshopSecurityAuditEventIdSchema.parse(generateId());
        const result = yield* awaitPort(persistence.grantRole(transaction, {
          createOccurredAt: () => currentTime(now),
          createRoleGrantId: () => workshopRoleGrantIdSchema.parse(generateId()),
          expectedSecurityRevision: target.securityRevision,
          mutationId,
          publisherId: target.publisherId,
          reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
          role: parsed.role,
        }));
        return Object.freeze({
          changed: true,
          mode: 'applied' as const,
          mutationId: result.mutationId,
          publisherId: result.publisherId,
          reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
          role: parsed.role,
          roles: [...result.roles],
          securityRevision: result.securityRevision,
          status: result.status,
        });
      }));
    },
  });
}

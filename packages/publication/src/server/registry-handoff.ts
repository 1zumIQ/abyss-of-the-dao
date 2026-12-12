import 'server-only';

import type { SQL, SQLWrapper } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

/**
 * Registry's acceptance of a publication's release: once Registry holds a
 * handoff it has not failed, its Queue owns the attempt's settlement and
 * Publication must not fail it. Registry implements this stage and Workshop
 * binds it. Both reads run in the caller's transaction; Registry's
 * preparation takes the same publication row lock, so a read made under that
 * lock sees every committed handoff.
 */
export type PublicationRegistryHandoff = Readonly<{
  /**
   * A condition for one Publication query, true while Registry holds no
   * handoff for the publication `releasePublicationId` names, such as a
   * column of the query's own publication row.
   */
  notHandedOff(transaction: WorkshopDatabaseTransaction, releasePublicationId: SQLWrapper): SQL;
  /** The handoff Registry holds for this publication, or null. */
  readRequestId(
    transaction: WorkshopDatabaseTransaction,
    releasePublicationId: string,
  ): Promise<string | null>;
}>;

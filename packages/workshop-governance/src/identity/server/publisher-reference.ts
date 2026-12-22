import 'server-only';

import type { AnyPgColumn } from 'drizzle-orm/pg-core';

/**
 * The columns of an account reference, for a nested selection of a left-joined
 * profile: Drizzle reads the whole object as null when no profile joined.
 */
export function publisherReferenceColumns<
  PublisherId extends AnyPgColumn,
  DisplayName extends AnyPgColumn,
  Username extends AnyPgColumn,
>(profile: Readonly<{
  publisherId: PublisherId;
  lastKnownDisplayName: DisplayName;
  lastKnownUsername: Username;
}>) {
  return {
    publisherId: profile.publisherId,
    displayName: profile.lastKnownDisplayName,
    username: profile.lastKnownUsername,
  };
}

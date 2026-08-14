import { z } from 'zod';

const endpointIdSchema = z.string().regex(/^ep-[a-z0-9-]+$/u);
const databaseIdentifierSchema = z.string().min(1).max(63).refine(
  (value) => !value.includes('\0'),
);

export type WorkshopRebaselineNeonConnectionIdentity = Readonly<{
  endpointId: string;
  endpointHost: string;
  databaseName: string;
  roleName: string;
}>;

function endpointIdFromHost(host: string): string {
  const label = host.split('.')[0]?.replace(/-pooler$/u, '');
  return endpointIdSchema.parse(label);
}

export function readWorkshopRebaselineNeonConnectionIdentity(
  connectionString: string,
): WorkshopRebaselineNeonConnectionIdentity {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch (error) {
    throw new Error(
      'Workshop rebaseline Neon connection identity is invalid',
      { cause: error },
    );
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol)
    || !url.username
    || !url.password
    || !url.hostname
    || url.hostname.includes('-pooler.')
    || url.pathname === '/'
    || url.hash
  ) {
    throw new Error('Workshop rebaseline Neon connection identity is invalid');
  }
  let databaseName: string;
  let roleName: string;
  try {
    databaseName = decodeURIComponent(url.pathname.slice(1));
    roleName = decodeURIComponent(url.username);
  } catch (error) {
    throw new Error(
      'Workshop rebaseline Neon connection identity is invalid',
      { cause: error },
    );
  }
  return Object.freeze({
    endpointId: endpointIdFromHost(url.hostname),
    endpointHost: url.hostname,
    databaseName: databaseIdentifierSchema.parse(databaseName),
    roleName: databaseIdentifierSchema.parse(roleName),
  });
}

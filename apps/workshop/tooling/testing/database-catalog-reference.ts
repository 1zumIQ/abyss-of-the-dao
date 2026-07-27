import type { WorkshopCatalogSummary } from './database-catalog';

export const workshopPrelaunchCatalogReference = {
  contractVersion: 2,
  source: {
    commit: '95e73f91d5f27114c5b8d0049ad0f0344b8ffdd6',
    migrationsTreeOid: '0aba1778d9e719cd1da299ebe159c5ee2228b783',
    sqlFileCount: 25,
    journal: {
      path: 'apps/workshop/drizzle/meta/_journal.json',
      entryCount: 25,
      sha256: '3b0e113f2bdf41bd933216fc6a6a904d89487fbb2da83d154bde1833ea667361',
    },
    waterline: {
      path: 'apps/workshop/drizzle/20260726031029_graceful_paladin.sql',
      sha256: '63c84efe93b392d205f6698f6f998929da6a6ac437647eb92db8df164f097676',
    },
  },
  generator: {
    contract: 'workshop-catalog-parity-v2',
    sourcePath: 'apps/workshop/tooling/testing/database-catalog.ts',
    sourceSha256: '6f63a22f856f9848d4ef20cdd7407e515c27ec923204d34ae63e52058ae28b00',
    serialization:
      'query-ordered rows -> JSON.stringify -> LF join -> UTF-8 SHA-256',
    normalization: [
      'exclude PostgreSQL 18 pg_constraint contype=n; columns.not_null owns parity',
      'strip only the exact pinned function search_path hardening from parity; enforce it separately',
    ],
  },
  runtime: {
    pglite: '0.5.4',
    embeddedPostgres: '18.3',
    drizzleOrm: '0.45.2',
    lockfilePath: 'pnpm-lock.yaml',
    lockfileSha256:
      'b04553208963b25a8fca4f1efbfca7b08a88a9be3a95ee5e90533668d7a57744',
  },
  summary: {
    namespace: {
      count: 1,
      sha256: '5bfa6b69933831c3d1ae692dceaf55b1e5adaf5906cc6b5ca810a960093c7b0f',
    },
    enums: {
      count: 101,
      sha256: 'f3e365d5c0efea683a0edd66e24d6b8f218c84b2fd72e3b1823c90a42581925d',
    },
    sequences: {
      count: 2,
      sha256: '6c159aff17d194d7cac698c5eefa5811f9c25c49f1440283dbdf178e7fea7862',
    },
    tables: {
      count: 43,
      sha256: '6bc797a424d7b9f0490d3f5f2397dce24fd8463c2798c0eee375491964264925',
    },
    columns: {
      count: 647,
      sha256: '08b23020b25fca071ca7b37848501b7d0386d0e0b76a3d7ecc6897937871896c',
    },
    constraints: {
      count: 484,
      sha256: '29ecf3ac89892451d43b98671869b22f54c96295b54d7bfe9dbbc7c97206eecf',
    },
    indexes: {
      count: 200,
      sha256: '6805b6eb885d982b46b41d4dec7a29bfb2075090e39e14390b921969ba80c078',
    },
    functions: {
      count: 77,
      sha256: 'af7d3d95d30d402bcfd641ebb1290c4dbfa5b2926403c3595d4ff468f0b41212',
    },
    triggers: {
      count: 86,
      sha256: '2ad597b0deec06dd308ccc43a8d5d7d884d4608b5d7fb16734e29065d4d200f8',
    },
    defaultPrivileges: {
      count: 0,
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    },
  } satisfies WorkshopCatalogSummary,
} as const;

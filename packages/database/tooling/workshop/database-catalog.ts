import { createHash } from 'node:crypto';

import * as z from 'zod';

export const workshopCatalogCategories = [
  'namespace',
  'enums',
  'sequences',
  'tables',
  'columns',
  'constraints',
  'indexes',
  'functions',
  'triggers',
  'defaultPrivileges',
] as const;

export type WorkshopCatalogCategory =
  (typeof workshopCatalogCategories)[number];
export type WorkshopCatalog = Readonly<
  Record<WorkshopCatalogCategory, readonly string[]>
>;
export type WorkshopCatalogSummary = Readonly<
  Record<
    WorkshopCatalogCategory,
    Readonly<{
      count: number;
      sha256: string;
    }>
  >
>;
export type WorkshopCatalogManifestEntry = Readonly<{
  key: string;
  sha256: string;
}>;
export type WorkshopCatalogManifest = Readonly<
  Record<
    WorkshopCatalogCategory,
    readonly WorkshopCatalogManifestEntry[]
  >
>;
export type WorkshopCatalogDifference = Readonly<{
  category: WorkshopCatalogCategory;
  key: string;
  kind: 'added' | 'removed' | 'changed';
  referenceSha256?: string;
  candidateSha256?: string;
}>;

const catalogIdentityFields: Readonly<
  Record<WorkshopCatalogCategory, readonly string[]>
> = {
  namespace: ['schema_name'],
  enums: ['type_name', 'enumlabel'],
  sequences: ['sequence_name'],
  tables: ['table_name'],
  columns: ['table_name', 'column_name'],
  constraints: ['table_name', 'constraint_name'],
  indexes: ['table_name', 'index_name'],
  functions: ['function_name', 'identity_arguments'],
  triggers: ['table_name', 'trigger_name'],
  defaultPrivileges: ['owner_name', 'schema_name', 'object_type'],
};

const catalogRowSchema = z.record(z.string(), z.unknown());
const functionCatalogRowSchema = z.object({
  configuration: z.string().nullable(),
  definition: z.string(),
});

export const workshopFunctionSearchPathConfiguration =
  '{"search_path=pg_catalog, public, pg_temp"}';
const workshopFunctionSearchPathDefinitionClause =
  " SET search_path TO 'pg_catalog', 'public', 'pg_temp'\n";

export const workshopCatalogQueries: Readonly<
  Record<WorkshopCatalogCategory, string>
> = {
  namespace: `
    select
      n.nspname as schema_name,
      pg_get_userbyid(n.nspowner) as owner_name,
      n.nspacl::text as acl
    from pg_namespace n
    where n.nspname = 'public'
  `,
  enums: `
    select
      t.typname as type_name,
      e.enumsortorder::text as sort_order,
      e.enumlabel,
      pg_get_userbyid(t.typowner) as owner_name,
      t.typacl::text as acl
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_enum e on e.enumtypid = t.oid
    where n.nspname = 'public'
      and t.typname like 'workshop_%'
    order by t.typname, e.enumsortorder
  `,
  sequences: `
    select
      c.relname as sequence_name,
      format_type(s.seqtypid, null) as data_type,
      s.seqstart::text as start_value,
      s.seqincrement::text as increment_by,
      s.seqmin::text as min_value,
      s.seqmax::text as max_value,
      s.seqcache::text as cache_size,
      s.seqcycle as cycles,
      case
        when owned_table.oid is null then null
        else owned_table.relname || '.' || owned_column.attname
      end as owned_by,
      pg_get_userbyid(c.relowner) as owner_name,
      c.relacl::text as acl
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_sequence s on s.seqrelid = c.oid
    left join pg_depend ownership
      on ownership.classid = 'pg_class'::regclass
      and ownership.objid = c.oid
      and ownership.deptype = 'a'
    left join pg_class owned_table on owned_table.oid = ownership.refobjid
    left join pg_attribute owned_column
      on owned_column.attrelid = ownership.refobjid
      and owned_column.attnum = ownership.refobjsubid
    where n.nspname = 'public'
      and c.relname like 'workshop_%'
    order by c.relname
  `,
  tables: `
    select
      c.relname as table_name,
      c.relpersistence,
      c.relreplident,
      c.relrowsecurity,
      c.relforcerowsecurity,
      pg_get_userbyid(c.relowner) as owner_name,
      c.relacl::text as acl
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relname like 'workshop_%'
    order by c.relname
  `,
  columns: `
    select
      c.relname as table_name,
      a.attnum::int as ordinal,
      a.attname as column_name,
      format_type(a.atttypid, a.atttypmod) as data_type,
      a.attnotnull as not_null,
      pg_get_expr(d.adbin, d.adrelid) as default_expression,
      a.attidentity as identity_kind,
      a.attgenerated as generated_kind,
      case
        when a.attcollation = 0 then null
        else coll.collname
      end as collation_name,
      a.attacl::text as acl
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d
      on d.adrelid = a.attrelid
      and d.adnum = a.attnum
    left join pg_collation coll on coll.oid = a.attcollation
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relname like 'workshop_%'
      and a.attnum > 0
      and not a.attisdropped
    order by c.relname, a.attnum
  `,
  constraints: `
    select
      c.relname as table_name,
      con.conname as constraint_name,
      con.contype as constraint_type,
      con.condeferrable as deferrable,
      con.condeferred as initially_deferred,
      con.convalidated as validated,
      con.connoinherit as no_inherit,
      pg_get_constraintdef(con.oid, true) as definition
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname like 'workshop_%'
      -- PostgreSQL 18 exposes NOT NULL constraints in pg_constraint while
      -- PostgreSQL 17 represents the same invariant only on pg_attribute.
      and con.contype <> 'n'
    order by c.relname, con.conname
  `,
  indexes: `
    select
      table_class.relname as table_name,
      index_class.relname as index_name,
      index.indisunique as is_unique,
      index.indisprimary as is_primary,
      index.indisexclusion as is_exclusion,
      index.indimmediate as is_immediate,
      index.indisclustered as is_clustered,
      index.indisvalid as is_valid,
      index.indisready as is_ready,
      index.indisreplident as is_replica_identity,
      pg_get_userbyid(index_class.relowner) as owner_name,
      pg_get_indexdef(index.indexrelid, 0, true) as definition
    from pg_index index
    join pg_class table_class on table_class.oid = index.indrelid
    join pg_namespace n on n.oid = table_class.relnamespace
    join pg_class index_class on index_class.oid = index.indexrelid
    where n.nspname = 'public'
      and table_class.relname like 'workshop_%'
    order by table_class.relname, index_class.relname
  `,
  functions: `
    select
      p.proname as function_name,
      pg_get_function_identity_arguments(p.oid) as identity_arguments,
      pg_get_function_result(p.oid) as result_type,
      p.prokind as function_kind,
      language.lanname as language_name,
      p.provolatile as volatility,
      p.proparallel as parallel_safety,
      p.proisstrict as is_strict,
      p.prosecdef as security_definer,
      p.proleakproof as leakproof,
      p.proretset as returns_set,
      p.proconfig::text as configuration,
      pg_get_userbyid(p.proowner) as owner_name,
      p.proacl::text as acl,
      pg_get_functiondef(p.oid) as definition
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_language language on language.oid = p.prolang
    where n.nspname = 'public'
      and p.proname like 'workshop_%'
    order by p.proname, pg_get_function_identity_arguments(p.oid)
  `,
  triggers: `
    select
      c.relname as table_name,
      trigger.tgname as trigger_name,
      trigger.tgenabled as enabled_state,
      constraint_row.condeferrable as deferrable,
      constraint_row.condeferred as initially_deferred,
      pg_get_triggerdef(trigger.oid, true) as definition
    from pg_trigger trigger
    join pg_class c on c.oid = trigger.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_constraint constraint_row
      on constraint_row.oid = trigger.tgconstraint
    where n.nspname = 'public'
      and c.relname like 'workshop_%'
      and not trigger.tgisinternal
    order by c.relname, trigger.tgname
  `,
  defaultPrivileges: `
    select
      pg_get_userbyid(privilege.defaclrole) as owner_name,
      coalesce(n.nspname, '') as schema_name,
      privilege.defaclobjtype as object_type,
      privilege.defaclacl::text as acl
    from pg_default_acl privilege
    left join pg_namespace n on n.oid = privilege.defaclnamespace
    where pg_get_userbyid(privilege.defaclrole) = current_user
      and (privilege.defaclnamespace = 0 or n.nspname = 'public')
    order by owner_name, schema_name, object_type
  `,
};

export type WorkshopCatalogQueryPort = Readonly<{
  query: <Row extends Record<string, unknown>>(
    sql: string,
  ) => Promise<Readonly<{ rows: readonly Row[] }>>;
}>;

export async function readWorkshopCatalog(
  database: WorkshopCatalogQueryPort,
): Promise<WorkshopCatalog> {
  const readCategory = async (
    category: WorkshopCatalogCategory,
  ): Promise<readonly string[]> => {
    const result = await database.query<Record<string, unknown>>(
      workshopCatalogQueries[category],
    );
    return result.rows.map((row) => JSON.stringify(row));
  };
  // A catalog snapshot uses one transaction/session. pg does not support
  // overlapping queries on the same Client; these queries are serial anyway.
  return {
    namespace: await readCategory('namespace'),
    enums: await readCategory('enums'),
    sequences: await readCategory('sequences'),
    tables: await readCategory('tables'),
    columns: await readCategory('columns'),
    constraints: await readCategory('constraints'),
    indexes: await readCategory('indexes'),
    functions: await readCategory('functions'),
    triggers: await readCategory('triggers'),
    defaultPrivileges: await readCategory('defaultPrivileges'),
  };
}

/**
 * Runtime providers assign their own database owner role. Structural parity
 * compares the owned catalog independently from that provider-local identity;
 * the remote verifier enforces exact ownership and grants as a separate policy.
 */
export function normalizeWorkshopCatalogRuntimeOwnership(
  catalog: WorkshopCatalog,
): WorkshopCatalog {
  const normalized = Object.fromEntries(
    workshopCatalogCategories.map((category) => [
      category,
      catalog[category].map((canonicalRow) => {
        const row = catalogRowSchema.parse(JSON.parse(canonicalRow) as unknown);
        return JSON.stringify(Object.fromEntries(
          Object.entries(row).filter(([field]) =>
            field !== 'owner_name' && field !== 'acl'),
        ));
      }),
    ]),
  );
  return {
    namespace: normalized.namespace ?? [],
    enums: normalized.enums ?? [],
    sequences: normalized.sequences ?? [],
    tables: normalized.tables ?? [],
    columns: normalized.columns ?? [],
    constraints: normalized.constraints ?? [],
    indexes: normalized.indexes ?? [],
    functions: normalized.functions ?? [],
    triggers: normalized.triggers ?? [],
    defaultPrivileges: normalized.defaultPrivileges ?? [],
  };
}

export function summarizeWorkshopCatalog(
  catalog: WorkshopCatalog,
): WorkshopCatalogSummary {
  return Object.fromEntries(
    workshopCatalogCategories.map((category) => [
      category,
      {
        count: catalog[category].length,
        sha256: createHash('sha256')
          .update(catalog[category].join('\n'))
          .digest('hex'),
      },
    ]),
  ) as WorkshopCatalogSummary;
}

export function normalizeWorkshopCatalogForPrelaunchParity(
  catalog: WorkshopCatalog,
): WorkshopCatalog {
  const functions = catalog.functions.map((canonicalRow) => {
    const row = catalogRowSchema.parse(
      JSON.parse(canonicalRow) as unknown,
    );
    const functionFields = functionCatalogRowSchema.parse(row);
    if (
      functionFields.configuration
      !== workshopFunctionSearchPathConfiguration
    ) {
      return canonicalRow;
    }
    return JSON.stringify({
      ...row,
      configuration: null,
      definition: functionFields.definition.replace(
        workshopFunctionSearchPathDefinitionClause,
        '',
      ),
    });
  });

  return {
    namespace: catalog.namespace,
    enums: catalog.enums,
    sequences: catalog.sequences,
    tables: catalog.tables,
    columns: catalog.columns,
    constraints: catalog.constraints,
    indexes: catalog.indexes,
    functions,
    triggers: catalog.triggers,
    defaultPrivileges: catalog.defaultPrivileges,
  };
}

export function createWorkshopCatalogManifest(
  catalog: WorkshopCatalog,
): WorkshopCatalogManifest {
  const manifest = Object.fromEntries(
    workshopCatalogCategories.map((category) => [
      category,
      catalog[category].map((canonicalRow) => {
        const row = catalogRowSchema.parse(
          JSON.parse(canonicalRow) as unknown,
        );
        const key = JSON.stringify(
          catalogIdentityFields[category].map((field) => row[field]),
        );
        return {
          key,
          sha256: createHash('sha256').update(canonicalRow).digest('hex'),
        };
      }),
    ]),
  );
  const result = {
    namespace: manifest.namespace ?? [],
    enums: manifest.enums ?? [],
    sequences: manifest.sequences ?? [],
    tables: manifest.tables ?? [],
    columns: manifest.columns ?? [],
    constraints: manifest.constraints ?? [],
    indexes: manifest.indexes ?? [],
    functions: manifest.functions ?? [],
    triggers: manifest.triggers ?? [],
    defaultPrivileges: manifest.defaultPrivileges ?? [],
  };
  for (const category of workshopCatalogCategories) {
    const keys = result[category].map(({ key }) => key);
    if (new Set(keys).size !== keys.length) {
      throw new Error(`Workshop catalog has duplicate ${category} identities`);
    }
  }
  return result;
}

export function compareWorkshopCatalogManifests(
  reference: WorkshopCatalogManifest,
  candidate: WorkshopCatalogManifest,
): readonly WorkshopCatalogDifference[] {
  const differences: WorkshopCatalogDifference[] = [];
  for (const category of workshopCatalogCategories) {
    const referenceEntries = new Map(
      reference[category].map((entry) => [entry.key, entry.sha256]),
    );
    const candidateEntries = new Map(
      candidate[category].map((entry) => [entry.key, entry.sha256]),
    );
    const keys = [...new Set([
      ...referenceEntries.keys(),
      ...candidateEntries.keys(),
    ])].sort();
    for (const key of keys) {
      const referenceSha256 = referenceEntries.get(key);
      const candidateSha256 = candidateEntries.get(key);
      if (referenceSha256 === candidateSha256) {
        continue;
      }
      differences.push({
        category,
        key,
        kind: referenceSha256 === undefined
          ? 'added'
          : candidateSha256 === undefined
            ? 'removed'
            : 'changed',
        ...(referenceSha256 === undefined ? {} : { referenceSha256 }),
        ...(candidateSha256 === undefined ? {} : { candidateSha256 }),
      });
    }
  }
  return differences;
}

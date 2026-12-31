import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import semver from 'semver';
import * as z from 'zod';

export const CARD_SOURCE_NAME_MAX_LENGTH = 256;

/** An exact formal name or alias that identifies one game card version. */
export const cardSourceNameSchema = normalizedTextSchema
  .min(1)
  .max(CARD_SOURCE_NAME_MAX_LENGTH);

/** The canonical exact core version of one game card. */
export const cardCoreVersionSchema = z.string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, 'Expected an exact major.minor.patch version')
  .refine(
    (value) => semver.valid(value) === value,
    'Expected a canonical core SemVer',
  );

export const seriesKeySchema = z.string().regex(/^v\d+$/u, 'Expected a series key such as v55');

/** The component set of a card's Manifest. */
export const cardComponentProfileSchema = z.enum(['base', 'treasure', 'expanded']);

/** Local authoring configuration; never a persisted or publicly served wire format. */
export const versionDefinitionsBaseSchema = z.object({
  catalog: z.array(z.object({
    key: seriesKeySchema,
    label: z.string().min(1),
    coreVersion: cardCoreVersionSchema,
  })).min(1),
  catalogPolicy: z.object({
    published: z.array(seriesKeySchema).min(1),
    default: seriesKeySchema,
    termIndexLatest: seriesKeySchema,
  }),
  cards: z.array(z.object({
    coreVersion: cardCoreVersionSchema,
    catalogVersion: seriesKeySchema,
    formalName: cardSourceNameSchema,
    aliases: z.array(cardSourceNameSchema),
    manifest: z.union([
      z.literal(false),
      z.object({
        componentProfile: cardComponentProfileSchema,
        inheritsFrom: cardCoreVersionSchema.optional(),
      }),
    ]),
    characterPools: z.boolean(),
    opening: z.boolean(),
  })).min(1),
});

export type VersionDefinitions = ReadonlyData<z.output<typeof versionDefinitionsBaseSchema>>;

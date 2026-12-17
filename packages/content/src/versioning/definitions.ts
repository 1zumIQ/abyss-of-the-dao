export type CardComponentProfile = 'base' | 'treasure' | 'expanded';

export type CardDefinition = Readonly<{
  coreVersion: string;
  catalogVersion: string;
  formalName: string;
  aliases: readonly string[];
  manifest: false | Readonly<{
    componentProfile: CardComponentProfile;
    inheritsFrom?: string;
  }>;
  characterPools: boolean;
  opening: boolean;
}>;

type VersionDefinitions = Readonly<{
  catalog: readonly Readonly<{ key: string; label: string; coreVersion: string }>[];
  catalogPolicy: Readonly<{
    published: readonly string[];
    default: string;
    termIndexLatest: string;
  }>;
  cards: readonly CardDefinition[];
}>;

/**
 * The only handwritten game-version registration. Keep cards in release order;
 * capabilities require review and are independent of Wiki selection/publication.
 */
export const VERSION_DEFINITIONS = {
  catalog: [
    { key: 'v49', label: '4.9', coreVersion: '4.9.0' },
    { key: 'v50', label: '5.0', coreVersion: '5.0.0' },
    { key: 'v51', label: '5.1', coreVersion: '5.1.0' },
    { key: 'v52', label: '5.2', coreVersion: '5.2.0' },
    { key: 'v53', label: '5.3', coreVersion: '5.3.0' },
    { key: 'v54', label: '5.4', coreVersion: '5.4.2' },
    { key: 'v55', label: '5.5', coreVersion: '5.5.7' },
    { key: 'v56', label: '5.6', coreVersion: '5.6.0' },
    { key: 'v57', label: '5.7', coreVersion: '5.7.0' },
  ],
  catalogPolicy: {
    published: ['v49', 'v50', 'v51', 'v52', 'v53', 'v54', 'v55', 'v56', 'v57'],
    default: 'v57',
    termIndexLatest: 'v57',
  },
  cards: [
    {
      coreVersion: '4.9.0',
      catalogVersion: 'v49',
      formalName: '《道渊》4.9版本',
      aliases: [],
      manifest: { componentProfile: 'base' },
      characterPools: false,
      opening: false,
    },
    {
      coreVersion: '5.0.0',
      catalogVersion: 'v50',
      formalName: '《道渊》v5.0',
      aliases: [],
      manifest: { componentProfile: 'treasure' },
      characterPools: false,
      opening: false,
    },
    {
      coreVersion: '5.1.0',
      catalogVersion: 'v51',
      formalName: '《道渊》v5.1',
      aliases: [],
      manifest: { componentProfile: 'treasure' },
      characterPools: false,
      opening: false,
    },
    {
      coreVersion: '5.2.0',
      catalogVersion: 'v52',
      formalName: '《道渊》v5.2',
      aliases: [],
      manifest: { componentProfile: 'expanded' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.3.0',
      catalogVersion: 'v53',
      formalName: '《道渊》v5.3',
      aliases: ['《道渊》v5.31'],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.2.0' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.4.0',
      catalogVersion: 'v54',
      formalName: '《道渊》v5.4',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.3.0' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.4.2',
      catalogVersion: 'v54',
      formalName: '《道渊》v5.4.2',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.4.0' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.0',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.4.2' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.1',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.1',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.0' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.2',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.2',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.1' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.3',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.3',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.2' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.4',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.4',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.3' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.5',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.5',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.4' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.6',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.6',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.5' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.5.7',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.7',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.6' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.6.0',
      catalogVersion: 'v56',
      formalName: '《道渊》v5.6',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.7' },
      characterPools: true,
      opening: true,
    },
    {
      coreVersion: '5.7.0',
      catalogVersion: 'v57',
      formalName: '《道渊》v5.7',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.6.0' },
      characterPools: true,
      opening: true,
    },
  ],
} as const satisfies VersionDefinitions;

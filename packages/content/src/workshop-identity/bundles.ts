/** Source identities and directory anchors reviewed against the complete card. */
type Characters = Readonly<Record<string, number>>;

type CardBundle = {
  packageId: string;
  displayName: string;
  heading?: string;
  factions: readonly { name: string; uid: number; characters: Characters }[];
  factionSuffix?: { name: string; uid: number; text: string };
  characters?: Characters;
  immortalCharacters?: Characters;
  unlisted?: Characters;
};

const bundles570: readonly CardBundle[] = [
  {
    packageId: 'dlc:daoyuan.jubaoqiankun',
    displayName: '聚宝乾坤',
    heading: '# 顶尖商会势力关键人物',
    factions: [
      { name: '万宝楼', uid: 273, characters: { 万金柝: 278, 万璇玑: 279, 小翠: 277 } },
      { name: '黑金阁', uid: 274, characters: { 金玉满: 276, 百铃: 288, 谭茜: 341 } },
    ],
  },
  {
    packageId: 'dlc:daoyuan.taohuazhuozhuo',
    displayName: '桃花灼灼',
    factions: [
      { name: '桃花宗', uid: 302, characters: { 桃幽: 293, 颜小落: 294, 桃夭诺: 295 } },
    ],
  },
  {
    packageId: 'dlc:daoyuan.xingluowanxiang',
    displayName: '星罗万象',
    factions: [
      { name: '星道宗', uid: 238, characters: { 星宿: 232, 凤灵儿: 236, 公孙清: 237 } },
    ],
  },
] as const;

// Permanent release entry identities. Reordering source entries must not change them.
const entryIds = new Map<number, string>([
  [273, 'entry_01a28d4a-6b3f-7117-889c-7f4846692a50'],
  [278, 'entry_01a28d4a-6b3f-77cd-8b4d-93b5be25abe4'],
  [279, 'entry_01a28d4a-6b3f-767d-8850-13f21d19e788'],
  [277, 'entry_01a28d4a-6b3f-7240-8589-3f0e32b85ce9'],
  [274, 'entry_01a28d4a-6b3f-7dff-87cf-871a47dc89d2'],
  [276, 'entry_01a28d4a-6b3f-7417-813b-600d7462ebd2'],
  [288, 'entry_01a28d4a-6b3f-76a2-8b49-69967f56b689'],
  [341, 'entry_01a28d4a-6b3f-7fb2-8652-91eb866a6e1c'],
  [302, 'entry_01a28d4a-6b3f-73e4-86fa-60ed49095778'],
  [293, 'entry_01a28d4a-6b3f-74e5-8d20-65787983fca1'],
  [294, 'entry_01a28d4a-6b3f-799c-861d-de10195ff2b2'],
  [295, 'entry_01a28d4a-6b3f-7025-8a47-eec764cecf16'],
  [238, 'entry_01a28d4a-6b3f-7568-82c0-49200c2a13d5'],
  [232, 'entry_01a28d4a-6b3f-71ee-894a-e74be1837c3e'],
  [236, 'entry_01a28d4a-6b3f-7eba-8765-585499873886'],
  [237, 'entry_01a28d4a-6b3f-76fd-80fd-19b67f7cb518'],
]);

export const BUNDLE_CORE_VERSION = '5.7.0';
// The 5.6.0 and 5.7.0 source titles can differ from the rendered directory labels.
const sourceTitles = new Map<number, string>();

export const bundledReleases = bundles570.map(bundle => {
  const titles = new Map<number, string>();
  function addCharacters(characters: Characters) {
    for (const [name, uid] of Object.entries(characters)) {
      titles.set(uid, sourceTitles.get(uid) ?? '人物详情：' + name);
    }
  }
  for (const faction of bundle.factions) {
    titles.set(faction.uid, '势力详情：' + faction.name);
    addCharacters(faction.characters);
  }
  if (bundle.factionSuffix) titles.set(bundle.factionSuffix.uid, '势力详情：' + bundle.factionSuffix.name);
  if (bundle.characters) addCharacters(bundle.characters);
  if (bundle.immortalCharacters) addCharacters(bundle.immortalCharacters);
  if (bundle.unlisted) addCharacters(bundle.unlisted);
  return { ...bundle, version: BUNDLE_CORE_VERSION, titles, uids: [...titles.keys()] };
});

export function cardBundles(version: string) {
  return version === BUNDLE_CORE_VERSION ? bundledReleases : [];
}

export function bundleOwner(version: string, uid: number) {
  return cardBundles(version).find(bundle => bundle.uids.includes(uid));
}

export function bundleEntryId(uid: number): string {
  const id = entryIds.get(uid);
  if (!id) throw new RangeError('Unknown bundled entry UID');
  return id;
}

export function bundleUid(packageId: string, entryId: string) {
  return bundledReleases.find(bundle => bundle.packageId === packageId)?.uids.find(uid => bundleEntryId(uid) === entryId);
}

/** A bundle identity belongs only to its exact card release. */
export function cardBundleRelease(release: { packageId: string; version: string }) {
  return cardBundles(release.version).find(bundle => bundle.packageId === release.packageId);
}

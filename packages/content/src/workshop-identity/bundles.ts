import { CARD_MANIFEST_CORE_VERSIONS, injectionId, WORKSHOP_CHARACTER_POOL_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { componentOwners, builtinRegexes, builtinUids } from './generated';
import jubaoqiankun from './preinstalled-dlcs/5.7.0/jubaoqiankun.json' with { type: 'json' };
import taohuazhuozhuo from './preinstalled-dlcs/5.7.0/taohuazhuozhuo.json' with { type: 'json' };
import xingluowanxiang from './preinstalled-dlcs/5.7.0/xingluowanxiang.json' with { type: 'json' };
import zhutianguren from './preinstalled-dlcs/5.7.0/zhutianguren.json' with { type: 'json' };
import jiewaixinke from './preinstalled-dlcs/5.7.0/jiewaixinke.json' with { type: 'json' };
import zhongshengbaixiang from './preinstalled-dlcs/5.7.0/zhongshengbaixiang.json' with { type: 'json' };
import zhanxianmeng from './preinstalled-dlcs/5.7.0/zhanxianmeng.json' with { type: 'json' };
import characterCreator from './preinstalled-dlcs/5.7.0/character_creator.json' with { type: 'json' };
import mvuStatusbar from './preinstalled-dlcs/5.7.0/mvu_statusbar.json' with { type: 'json' };
import chiyuStatusbar from './preinstalled-dlcs/5.7.0/chiyu_statusbar.json' with { type: 'json' };
import qiyueStatusbar from './preinstalled-dlcs/5.7.0/qiyue_statusbar.json' with { type: 'json' };

export const BUNDLE_CORE_VERSION = '5.7.0';
export const BUNDLE_MIGRATION_SOURCE_VERSION = '5.6.0';

/**
 * Cards that ship built-in DLCs. 5.7.0 adds the Worldbook content DLCs;
 * earlier cards from 5.4.2 offer the Regex-only DLCs their source carries.
 */
export const BUILTIN_DLC_CORE_VERSIONS = CARD_MANIFEST_CORE_VERSIONS.slice(
  CARD_MANIFEST_CORE_VERSIONS.indexOf('5.4.2'),
  CARD_MANIFEST_CORE_VERSIONS.indexOf(BUNDLE_CORE_VERSION) + 1,
);

export const builtinDlcDefinitions = [
  jubaoqiankun, taohuazhuozhuo, xingluowanxiang, zhutianguren, jiewaixinke, zhongshengbaixiang, zhanxianmeng,
  characterCreator, mvuStatusbar, chiyuStatusbar, qiyueStatusbar,
];

function regexIdsOf(version: string, memberEntryIds: readonly string[]) {
  return memberEntryIds.flatMap(entryId => builtinRegexes.get(version)?.get(entryId)?.[0] ?? []);
}

export const builtinDlcs = builtinDlcDefinitions.map(bundle => ({
  ...bundle,
  version: BUNDLE_CORE_VERSION,
  uids: bundle.memberEntryIds.flatMap(entryId => builtinUids.get(entryId) ?? []),
  regexIds: regexIdsOf(BUNDLE_CORE_VERSION, bundle.memberEntryIds),
}));

type BuiltinDlc = (typeof builtinDlcs)[number];

/**
 * An earlier card offers each Regex-only DLC whose members it carries, named
 * after its own Regex. Its Worldbook entries stay with the core.
 */
const bundlesByVersion = new Map<string, BuiltinDlc[]>(BUILTIN_DLC_CORE_VERSIONS.map(version => [
  version,
  version === BUNDLE_CORE_VERSION ? builtinDlcs : builtinDlcDefinitions.flatMap(({ packageId, memberEntryIds }) => {
    const regexes = builtinRegexes.get(version);
    const [first] = memberEntryIds;
    if (!regexes || !first || !memberEntryIds.every(entryId => regexes.has(entryId))) return [];
    return [{ packageId, displayName: regexes.get(first)![1], memberEntryIds, version, uids: [], regexIds: regexIdsOf(version, memberEntryIds) }];
  }),
]));

export { injectionId };

export function injectionForCard(version: string) {
  return WORKSHOP_CHARACTER_POOL_CORE_VERSIONS.some(v => v === version)
    ? { packageId: injectionId, displayName: '创意工坊注入', version }
    : undefined;
}

export function cardDlcs(version: string) {
  const pool = injectionForCard(version);
  return [...cardBundles(version), ...(pool ? [pool] : [])];
}

/**
 * The built-in DLCs a card has installed under a membership recorded on the
 * same or an earlier card: a recorded removal stands, while a preinstalled DLC
 * the recording card did not offer starts installed. Without a recording
 * card the membership was recorded on this one.
 */
export function installedBuiltinDlcsOn(version: string, recorded: readonly string[], recordedVersion = version) {
  const known = new Set(cardDlcs(recordedVersion).map(dlc => dlc.packageId));
  return cardDlcs(version).flatMap(({ packageId }) => (
    recorded.includes(packageId) || (packageId !== injectionId && !known.has(packageId)) ? [packageId] : []
  )).sort();
}

export function isBuiltinDlc(packageId: string): boolean {
  return packageId === injectionId || builtinDlcDefinitions.some(bundle => bundle.packageId === packageId);
}

export function builtinDlcsForManifest(version: string, hash: string) {
  if (cardBundles(version).length && hash !== registeredCardHash(version)) {
    throw new Error('Unexpected CardManifest hash for built-in DLCs');
  }
  return cardBundles(version);
}

export function registeredCardHash(version: string) {
  return componentOwners.get(version)?.hash;
}

/** Every owner of a historical component's members on one card, or undefined when a member is missing. */
export function historicalOwners(version: string, id: string, hash?: string): readonly string[] | undefined {
  const card = componentOwners.get(version);
  if (hash && card?.hash !== hash) throw new Error('Unexpected historical CardManifest hash');
  return card?.owners.get(id);
}

export function bundleOwnerByEntryId(version: string, entryId: string) {
  return cardBundles(version).find(bundle => bundle.memberEntryIds.includes(entryId));
}

export function cardBundles(version: string): BuiltinDlc[] {
  return bundlesByVersion.get(version) ?? [];
}

/** A card's built-in DLC Regexes by entry ID, each with that card's own Regex ID and script name. */
export function cardBuiltinRegexes(version: string): ReadonlyMap<string, readonly [id: string, name: string]> {
  return builtinRegexes.get(version) ?? new Map();
}

export function bundleUid(packageId: string, entryId: string) {
  return bundleOwnerByEntryId(BUNDLE_CORE_VERSION, entryId)?.packageId === packageId ? builtinUids.get(entryId) : undefined;
}

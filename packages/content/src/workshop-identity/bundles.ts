import { CARD_MANIFEST_CORE_VERSIONS, injectionId, isWorkshopCharacterPoolCoreVersion } from '@daoyuan/content/versioning/cards';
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

/**
 * Cards that ship built-in DLCs. 5.7.0 adds the Worldbook content DLCs;
 * earlier cards from 5.4.2 offer the Regex-only DLCs their source carries.
 */
export const BUILTIN_DLC_CORE_VERSIONS = CARD_MANIFEST_CORE_VERSIONS.slice(
  CARD_MANIFEST_CORE_VERSIONS.indexOf('5.4.2'),
);

const fullDlcVersions = new Set<string>(BUILTIN_DLC_CORE_VERSIONS.slice(BUILTIN_DLC_CORE_VERSIONS.indexOf(BUNDLE_CORE_VERSION)));

export function hasFullBuiltinDlcs(version: string) {
  return fullDlcVersions.has(version);
}

export const builtinDlcDefinitions = [
  jubaoqiankun, taohuazhuozhuo, xingluowanxiang, zhutianguren, jiewaixinke, zhongshengbaixiang, zhanxianmeng,
  characterCreator, mvuStatusbar, chiyuStatusbar, qiyueStatusbar,
];

/** Generation supplies the current source bindings. Runtime uses their compact projection. */
export function builtinDlcOffers(version: string, regexes = cardBuiltinRegexes(version)) {
  if (!BUILTIN_DLC_CORE_VERSIONS.some(v => v === version)) return [];
  return builtinDlcDefinitions.flatMap(bundle => {
    const { memberEntryIds } = bundle;
    if (!hasFullBuiltinDlcs(version) && !memberEntryIds.every(id => regexes.has(id))) return [];
    const [first] = memberEntryIds;
    const displayName = first && regexes.get(first)?.[1];
    return [{ ...bundle, displayName: displayName || bundle.displayName }];
  });
}

const bundlesByVersion = new Map(BUILTIN_DLC_CORE_VERSIONS.map(version => {
  const regexes = cardBuiltinRegexes(version);
  return [version as string, builtinDlcOffers(version, regexes).map(bundle => ({
    ...bundle,
    version,
    uids: bundle.memberEntryIds.flatMap(entryId => builtinUids.get(entryId) ?? []),
    regexIds: bundle.memberEntryIds.flatMap(entryId => regexes.get(entryId)?.[0] ?? []),
  }))] as const;
}));

export const builtinDlcs = cardBundles(BUNDLE_CORE_VERSION);

export { injectionId };

/** Whether Workshop Injection is one of the packages a replacement declares. */
export function declaresInjection(declarations: readonly Readonly<{ packageId: string }>[]): boolean {
  return declarations.some(({ packageId }) => packageId === injectionId);
}

export function injectionForCard(version: string) {
  return isWorkshopCharacterPoolCoreVersion(version)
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
 * the recording card did not offer starts installed.
 */
export function installedBuiltinDlcsOn(version: string, recorded: readonly string[], recordedVersion: string) {
  const known = new Set(cardDlcs(recordedVersion).map(dlc => dlc.packageId));
  return cardDlcs(version).flatMap(({ packageId }) => (
    recorded.includes(packageId) || (packageId !== injectionId && !known.has(packageId)) ? [packageId] : []
  )).sort();
}

export function isBuiltinDlc(packageId: string): boolean {
  return packageId === injectionId || builtinDlcDefinitions.some(bundle => bundle.packageId === packageId);
}

/**
 * The built-in DLCs installed on a card. A recorded membership is read on
 * this card as `installedBuiltinDlcsOn` reads it. Without a record, the
 * card's preinstalled DLCs are installed, and on-demand injection only where
 * the caller's evidence proves a historical effect of it. Undefined when the
 * card offers no built-in DLC, or records none and has nothing installed: an
 * apply then records a membership only once one is chosen.
 */
export function effectiveBuiltinDlcs(
  version: string,
  recorded: Readonly<{ installedBuiltinDlcs?: readonly string[]; coreVersion?: string }> | null | undefined,
  historicalInjection = false,
): readonly string[] | undefined {
  if (!cardDlcs(version).length) return undefined;
  if (recorded?.installedBuiltinDlcs && recorded.coreVersion) {
    return installedBuiltinDlcsOn(version, recorded.installedBuiltinDlcs, recorded.coreVersion);
  }
  const installed = cardBundles(version).map(({ packageId }) => packageId);
  if (historicalInjection && injectionForCard(version)) installed.push(injectionId);
  return installed.length ? installed.sort() : undefined;
}

export function builtinDlcsForManifest(version: string, hash: string) {
  if (cardBundles(version).length && hash !== registeredCardHash(version)) {
    throw new Error('Unexpected CardManifest hash for built-in DLCs');
  }
  return cardBundles(version);
}

/** A registered card's published CardManifest hash, from the one generated table of them. */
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

export function cardBundles(version: string) {
  return bundlesByVersion.get(version) ?? [];
}

/** A card's built-in DLC Regexes by entry ID, each with that card's own Regex ID and script name. */
export function cardBuiltinRegexes(version: string): ReadonlyMap<string, readonly [id: string, name: string]> {
  return builtinRegexes.get(version) ?? new Map();
}

export function bundleUid(packageId: string, entryId: string) {
  return bundleOwnerByEntryId(BUNDLE_CORE_VERSION, entryId)?.packageId === packageId ? builtinUids.get(entryId) : undefined;
}

import jubaoqiankun from './preinstalled-dlcs/5.7.0/jubaoqiankun.json' with { type: 'json' };
import taohuazhuozhuo from './preinstalled-dlcs/5.7.0/taohuazhuozhuo.json' with { type: 'json' };
import xingluowanxiang from './preinstalled-dlcs/5.7.0/xingluowanxiang.json' with { type: 'json' };
import zhutianguren from './preinstalled-dlcs/5.7.0/zhutianguren.json' with { type: 'json' };
import jiewaixinke from './preinstalled-dlcs/5.7.0/jiewaixinke.json' with { type: 'json' };
import zhongshengbaixiang from './preinstalled-dlcs/5.7.0/zhongshengbaixiang.json' with { type: 'json' };
import zhanxianmeng from './preinstalled-dlcs/5.7.0/zhanxianmeng.json' with { type: 'json' };

export const BUNDLE_CORE_VERSION = '5.7.0';
export const BUNDLE_MIGRATION_SOURCE_VERSION = '5.6.0';

const bundles = [
  jubaoqiankun, taohuazhuozhuo, xingluowanxiang, zhutianguren, jiewaixinke, zhongshengbaixiang, zhanxianmeng,
];

const entryIds = new Map<number, string>();
export const bundledReleases = bundles.map(({ packageId, displayName, entries }) => {
  const uids = entries.map(({ uid, entryId }) => {
    if (entryIds.has(uid)) throw new Error(`Duplicate bundled UID ${uid} in ${packageId}`);
    entryIds.set(uid, entryId);
    return uid;
  });
  return { packageId, displayName, version: BUNDLE_CORE_VERSION, uids };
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

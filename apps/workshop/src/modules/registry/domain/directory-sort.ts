import { mixUint32 } from '@daoyuan/ui/stable-random';

/**
 * 公开目录的展示排序词表。排序只决定浏览器内的展示顺序,不进入 Registry 查询
 * 契约、游标语义或签名快照字节。
 */
export const publicDirectorySorts = ['latest', 'random', 'downloads'] as const;

export type PublicDirectorySort = (typeof publicDirectorySorts)[number];

/** 默认随机:每次进入目录都从不同组合开始发现内容,而不是永远最新优先。 */
export const DEFAULT_PUBLIC_DIRECTORY_SORT: PublicDirectorySort = 'random';

/**
 * 只有下载量排序要求先拿到完整目录:它是全目录排名,只对当前已加载或已筛选出的
 * 子集排序,会把子集内的最高误读成目录最高。随机排序不需要完整目录就能给出稳定
 * 总序,不在此列——但它的**展示**仍要等集合到齐才是最终排列(续读会插到可见卡片
 * 之前),那段等待由揭示门控处理,见 ConsumerPackageDirectory。
 */
export function needsCompleteDirectory(sort: PublicDirectorySort): boolean {
  return sort === 'downloads';
}

export type DirectoryOrderOptions = Readonly<{
  /** 当前 document 的随机 seed;未知(服务端与 hydration)时不排序。 */
  seed: number | null;
  downloadCounts: ReadonlyMap<string, number> | null;
}>;

function seededPackageScore(seed: number, packageId: string): number {
  let hash = 0x811c_9dc5;
  for (let index = 0; index < packageId.length; index += 1) {
    hash = Math.imul(hash ^ packageId.charCodeAt(index), 0x0100_0193);
  }
  return mixUint32((seed >>> 0) ^ (hash >>> 0));
}

/** 碰撞兜底只需要稳定,不需要 ICU,所以按二进制序而不是 locale 序比较。 */
function comparePackageIds(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * 稳定随机总序:`seed + packageId` 决定 score,packageId 作为碰撞兜底。同一
 * seed 和同一集合总得到同一顺序,与输入顺序无关;筛选成子集后剩余项的相对顺序
 * 不变,所以搜索与筛选不会重新洗牌。续读分页只插入新条目、不改既有条目的相对
 * 顺序,但插入会落在可见卡片之前,所以展示仍要等集合到齐才是最终排列。
 */
function orderedByStableRandom<Item extends { packageId: string }>(
  items: readonly Item[],
  seed: number,
): Item[] {
  const scores = new Map<string, number>();
  for (const item of items) {
    scores.set(item.packageId, seededPackageScore(seed, item.packageId));
  }

  return [...items].sort((left, right) => {
    const scoreDelta = (scores.get(left.packageId) ?? 0) - (scores.get(right.packageId) ?? 0);
    return scoreDelta !== 0 ? scoreDelta : comparePackageIds(left.packageId, right.packageId);
  });
}

/**
 * 目录展示顺序的唯一实现:`latest` 保持 Registry 的游标顺序,`random` 使用稳定
 * 随机总序,`downloads` 按下载量降序且同量保持 Registry 顺序。随机 seed 或下载量
 * 尚未就绪时保持 Registry 顺序,不会先发布一版稍后会被替换的顺序。
 */
export function orderDirectoryItems<Item extends { packageId: string }>(
  items: readonly Item[],
  sort: PublicDirectorySort,
  options: DirectoryOrderOptions,
): readonly Item[] {
  if (sort === 'random') {
    return options.seed === null ? items : orderedByStableRandom(items, options.seed);
  }

  const { downloadCounts } = options;
  if (sort === 'downloads' && downloadCounts) {
    return [...items].sort((left, right) => (
      (downloadCounts.get(right.packageId) ?? 0) - (downloadCounts.get(left.packageId) ?? 0)
    ));
  }

  return items;
}

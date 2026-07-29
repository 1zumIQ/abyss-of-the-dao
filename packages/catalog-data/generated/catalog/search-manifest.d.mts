import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';

type SearchArtifactLoader = () => Promise<unknown>;

export const catalogSearchManifestLoaders: Record<ConcreteVersionKey, SearchArtifactLoader>;
export const catalogSearchArtifactLoaders: Record<ConcreteVersionKey, Record<"characters" | "lore" | "fortunes", Record<"orama" | "legacy", SearchArtifactLoader>>>;

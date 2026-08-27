import type { ImageIndexV2 } from '@daoyuan/catalog/images';

export type DaoyuanWorkshopPublicApi = Readonly<{
  open(): void;
  getImages(): Promise<ImageIndexV2>;
}>;

type DaoyuanWorkshopPublicApiCapabilities = Readonly<{
  open: () => void;
  getImages: () => Promise<ImageIndexV2>;
}>;

export function createDaoyuanWorkshopPublicApi(
  capabilities: DaoyuanWorkshopPublicApiCapabilities,
): DaoyuanWorkshopPublicApi {
  return Object.freeze({
    open: capabilities.open,
    getImages: capabilities.getImages,
  });
}

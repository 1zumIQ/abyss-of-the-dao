import type { ImageIndexV2 } from '@daoyuan/catalog/images';

export type DaoyuanWorkshopPublicApi = Readonly<{
  open(): void;
  readonly images: ImageIndexV2;
}>;

type DaoyuanWorkshopPublicApiCapabilities = Readonly<{
  open: () => void;
  readImages: () => ImageIndexV2;
}>;

export function createDaoyuanWorkshopPublicApi(
  capabilities: DaoyuanWorkshopPublicApiCapabilities,
): DaoyuanWorkshopPublicApi {
  return Object.freeze({
    open: capabilities.open,
    get images(): ImageIndexV2 {
      return capabilities.readImages();
    },
  });
}

import type {
  CharacterPortraitAsset,
  CharacterRecord,
} from '@daoyuan/catalog/character/domain';

type GalleryPortraitAsset = Pick<
  CharacterPortraitAsset,
  'image' | 'imageSize' | 'imageThumb' | 'imageThumbSize'
>;

export type GalleryCharacter = Pick<
  CharacterRecord,
  | 'id'
  | 'name'
  | 'aliases'
  | 'affiliation'
  | 'affiliations'
  | 'gender'
  | 'world'
  | 'realm'
  | 'realmTier'
  | 'image'
  | 'imageSize'
  | 'imageThumb'
  | 'imageThumbSize'
> & {
  cardSummary: string;
  searchText: string;
  portraitVariants?: {
    female?: GalleryPortraitAsset;
  };
};

export type GalleryData = {
  characters: GalleryCharacter[];
};

export const GALLERY_ORDER_MODES = ['legacy', 'discovery', 'ranked'] as const;

export type GalleryOrderMode = (typeof GALLERY_ORDER_MODES)[number];

export type GalleryFeaturedRow =
  | { state: 'loading' }
  | { state: 'ready'; count: number; source: 'previous' | 'current' };

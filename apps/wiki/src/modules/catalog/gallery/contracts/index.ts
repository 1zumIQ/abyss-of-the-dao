export type CharacterPrefetchTrigger = 'viewport' | 'intent';

export type GalleryFeaturedRow =
  | { state: 'loading' }
  | { state: 'ready'; count: number; source: 'previous' | 'current' };

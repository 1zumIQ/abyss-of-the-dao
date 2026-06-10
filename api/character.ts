export const IMAGE_VERSIONS = ['v51', 'v50', 'v49'] as const;
export type ImageVersion = (typeof IMAGE_VERSIONS)[number];

type CharacterWithImages = {
  images: Record<ImageVersion, string>;
};

export function characterImageFor(character: CharacterWithImages, version: ImageVersion): string {
  const fallbackVersions = [version, ...IMAGE_VERSIONS.filter((item) => item !== version)];
  return fallbackVersions.map((item) => character.images[item]).find(Boolean) ?? '';
}

export function normalizeImageVersion(value: unknown): ImageVersion | undefined {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : undefined;
  return IMAGE_VERSIONS.includes(normalized as ImageVersion) ? normalized as ImageVersion : undefined;
}

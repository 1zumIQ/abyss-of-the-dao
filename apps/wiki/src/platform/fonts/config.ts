import {
  parseBareHttpOriginConfig,
  type OriginConfig,
} from '@/platform/assets/config';

export const FONT_ORIGIN_VARIABLES = Object.freeze([
  'DAOYUAN_FONT_ORIGIN',
  'NEXT_PUBLIC_FONT_CDN_BASE_URL',
] as const);

export type FontOriginVariable = typeof FONT_ORIGIN_VARIABLES[number];

export const OG_FONT_WEIGHTS = Object.freeze([400, 700, 900] as const);

export type OgFontWeight = typeof OG_FONT_WEIGHTS[number];

const OG_FONT_FILENAMES = Object.freeze({
  400: 'noto-sans-sc-chinese-simplified-400-normal.woff',
  700: 'noto-sans-sc-chinese-simplified-700-normal.woff',
  900: 'noto-sans-sc-chinese-simplified-900-normal.woff',
} as const) satisfies Readonly<Record<OgFontWeight, string>>;

export function ogFontUrl(origin: string, weight: OgFontWeight): string {
  return new URL(`/fonts/${OG_FONT_FILENAMES[weight]}`, origin).toString();
}

export function parseFontOriginConfig(
  env: Readonly<Record<string, string | undefined>>,
  variable: FontOriginVariable,
): OriginConfig {
  return parseBareHttpOriginConfig(env, variable);
}

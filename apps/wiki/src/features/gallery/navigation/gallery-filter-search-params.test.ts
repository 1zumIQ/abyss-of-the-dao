import { describe, expect, it } from 'vitest';
import { createLoader, createSerializer } from 'nuqs';
import {
  buildGalleryFilterBackgroundSearch,
  GALLERY_FILTER_RESET,
  galleryFilterSearchParams,
  mergeGalleryFilterSearch,
} from "./gallery-filter-search-params";
import { buildGalleryModalBackgroundSearch } from "./gallery-modal-routes";

const loadGalleryUrl = createLoader(galleryFilterSearchParams);
const serializeGalleryUrl = createSerializer(galleryFilterSearchParams);

function backgroundSearchForGalleryUrl(search: string) {
  return buildGalleryFilterBackgroundSearch(loadGalleryUrl(search));
}

function backgroundSearchRoundTrip(backgroundSearch: string) {
  const values = mergeGalleryFilterSearch(loadGalleryUrl(''), new URLSearchParams(backgroundSearch));
  return buildGalleryFilterBackgroundSearch(values);
}

describe('Gallery filter search params', () => {
  it('omits every default filter from the background search', () => {
    expect(backgroundSearchForGalleryUrl('')).toBeUndefined();
    expect(backgroundSearchForGalleryUrl(
      '?q=&searchMode=keywords&gender=%E5%A5%B3,%E7%94%B7,%E6%9C%AA%E7%9F%A5&favorites=false&sort=discovery',
    )).toBeUndefined();
  });

  it('turns Gallery URL filter lists into repeated background params in domain order', () => {
    expect(backgroundSearchForGalleryUrl(
      '?sort=ranked&world=%E4%BB%99%E7%95%8C,%E7%8E%84%E5%A4%A9%E7%95%8C&favorites=true&q=%E6%9E%97+%E8%8B%A5&searchMode=fulltext&share=x',
    )).toBe(
      '?q=%E6%9E%97+%E8%8B%A5&searchMode=fulltext&world=%E7%8E%84%E5%A4%A9%E7%95%8C&world=%E4%BB%99%E7%95%8C&favorites=true&sort=ranked',
    );
  });

  it('keeps values outside the filter domain after the domain values', () => {
    expect(backgroundSearchForGalleryUrl('?gender=x,%E5%A5%B3,x')).toBe('?gender=%E5%A5%B3&gender=x');
  });

  it('round-trips background searches it produced', () => {
    const search = '?q=%E7%8E%89&searchMode=fulltext&gender=%E5%A5%B3&world=%E7%8E%84%E5%A4%A9%E7%95%8C&world=%E4%BB%99%E7%95%8C&realm=%E5%90%88%E4%BD%93%E6%9C%9F&affiliation=&favorites=true&sort=legacy';

    expect(backgroundSearchRoundTrip(search)).toBe(search);
    expect(buildGalleryModalBackgroundSearch(search)).toBe(search);
  });

  it('reads comma lists and drops unknown values from preserved background searches', () => {
    expect(backgroundSearchRoundTrip(
      '?world=%E4%BB%99%E7%95%8C,%E7%8E%84%E5%A4%A9%E7%95%8C&gender=x&sort=weekly&searchMode=brief',
    )).toBe('?gender=&world=%E7%8E%84%E5%A4%A9%E7%95%8C&world=%E4%BB%99%E7%95%8C');
  });

  it('keeps every selected Workshop faction when restoring or reopening a modal background URL', () => {
    const search = new URLSearchParams('?affiliation=Sky%252CSea&affiliation=Sun+Hall');
    const factions = ['Sky%2CSea', 'Sun Hall'];

    expect(mergeGalleryFilterSearch(loadGalleryUrl(''), search).affiliation).toEqual(factions);
    expect(loadGalleryUrl(search).affiliation).toEqual(factions);
    expect(backgroundSearchForGalleryUrl(serializeGalleryUrl({ affiliation: factions }))).toBe(`?${search}`);
  });

  it('round-trips a custom Workshop world containing a comma as one background filter value', () => {
    const gallerySearch = '?' + new URLSearchParams({ world: 'Sky%2C Sea' }).toString();
    const backgroundSearch = backgroundSearchForGalleryUrl(gallerySearch);

    expect(backgroundSearch).toBe('?world=Sky%252C+Sea');
    expect(mergeGalleryFilterSearch(loadGalleryUrl(''), new URLSearchParams(backgroundSearch)).world)
      .toEqual(['Sky, Sea']);
  });

  it('preserves an explicit list of game worlds so it can exclude custom worlds', () => {
    const search = '?' + new URLSearchParams({ world: '玄天界,仙界,未知' }).toString();

    expect(loadGalleryUrl('').world).toBeNull();
    const backgroundSearch = backgroundSearchForGalleryUrl(search);
    expect(new URLSearchParams(backgroundSearch).getAll('world')).toEqual(['玄天界', '仙界', '未知']);
    expect(loadGalleryUrl(backgroundSearch ?? '').world).toEqual(['玄天界', '仙界', '未知']);
    expect(new URLSearchParams(serializeGalleryUrl(loadGalleryUrl(search))).getAll('world'))
      .toEqual(['玄天界,仙界,未知']);
  });

  it('keeps a comma and literal %2C distinct when reopening a filtered gallery', () => {
    const worlds = ['Sky,Sea', 'Sky%2CSea'];
    const gallerySearch = serializeGalleryUrl({ world: worlds });
    const background = new URLSearchParams(backgroundSearchForGalleryUrl(gallerySearch));

    expect(loadGalleryUrl(gallerySearch).world).toEqual(worlds);
    expect(mergeGalleryFilterSearch(loadGalleryUrl(''), background).world).toEqual(worlds);
    expect(loadGalleryUrl(background).world).toEqual(worlds);
  });

  it('lets preserved values override only the filters the background search carries', () => {
    const current = loadGalleryUrl('?q=%E6%9E%97&sort=legacy&favorites=true');
    const merged = mergeGalleryFilterSearch(current, new URLSearchParams('?q=%E7%8E%89&favorites=false'));

    expect(buildGalleryFilterBackgroundSearch(merged)).toBe('?q=%E7%8E%89&sort=legacy');
  });

  it('keeps sorting and search mode when filters reset', () => {
    const values = loadGalleryUrl(
      '?q=%E6%9E%97&searchMode=fulltext&gender=%E5%A5%B3&favorites=true&sort=ranked',
    );

    expect(buildGalleryFilterBackgroundSearch({ ...values, ...GALLERY_FILTER_RESET }))
      .toBe('?searchMode=fulltext&sort=ranked');
    expect(buildGalleryFilterBackgroundSearch({
      ...loadGalleryUrl('?q=%E6%9E%97&gender=%E5%A5%B3'),
      ...GALLERY_FILTER_RESET,
    })).toBeUndefined();
  });

  it('carries the Workshop package filter as a list, absent while every package is selected', () => {
    expect(loadGalleryUrl('').package).toBeNull();
    expect(loadGalleryUrl('?package=dlc%3Aa,dlc%3Ab').package).toEqual(['dlc:a', 'dlc:b']);
    expect(loadGalleryUrl('?package=').package).toEqual([]);
    expect(backgroundSearchRoundTrip('?package=dlc%3Aa&favorites=true')).toBe('?package=dlc%3Aa&favorites=true');
    expect(buildGalleryFilterBackgroundSearch({ ...loadGalleryUrl('?package=dlc%3Aa'), ...GALLERY_FILTER_RESET })).toBeUndefined();
  });
});


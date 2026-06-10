import React from 'react';
import { pathToFileURL } from 'node:url';
import type { CharacterData, CharacterRecord } from '../src/domain/character';
import rawData from '../public/data.json';
import { getQueryParam, getRequestOrigin } from './http';
import { normalizeShareId, upstashShareStore } from './share-store';

type OgModule = typeof import('@vercel/og');
type ImageResponseConstructor = OgModule['ImageResponse'];

// Resolve through CommonJS so Vercel's tracer bundles @vercel/og, then import
// the resolved ESM file URL at runtime without calling require() on the module.
const imageResponseModuleUrl = pathToFileURL(require.resolve("@vercel/og")).href;

// Keep this as a real dynamic import. TypeScript downlevels import() to require()
// in CommonJS output, which fails for @vercel/og in Vercel's Node runtime.
const importModule = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<OgModule>;
let imageResponseConstructor: Promise<ImageResponseConstructor> | undefined;

function loadImageResponse(): Promise<ImageResponseConstructor> {
  imageResponseConstructor ??= importModule(imageResponseModuleUrl).then((module) => module.ImageResponse);
  return imageResponseConstructor;
}

function displayRealmLabel(realm: string | undefined, realmTier: string): string {
  const label = (realm ?? '').replace(/[（(][^）)]*[）)]/g, '').trim();
  return label || realmTier;
}

async function getNotoSansSCFonts(text: string) {
  try {
    const uniqueText = Array.from(new Set([...text])).join('');
    const url = `https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;600;900&text=${encodeURIComponent(uniqueText)}`;
    
    // Force TTF format by sending an old/unknown User-Agent. Satori Edge has issues decoding some WOFF2 subsets.
    const cssResponse = await fetch(url, { headers: { 'User-Agent': 'curl/7.68.0' } });
    if (!cssResponse.ok) return [];
    const css = await cssResponse.text();
    
    const fontDefinitions = [...css.matchAll(/font-weight: (\d+);[\s\S]*?src: url\((https:\/\/[^)]+)\)/g)];
    
    const fonts = await Promise.all(
      fontDefinitions.map(async (m) => {
        const weight = parseInt(m[1], 10) as 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
        const fontUrl = m[2];
        const res = await fetch(fontUrl);
        const data = await res.arrayBuffer();
        return {
          name: 'Noto Sans SC',
          data,
          weight,
          style: 'normal' as const,
        };
      })
    );
    return fonts;
  } catch (e) {
    console.error('Failed to fetch Noto Sans SC fonts', e);
    return [];
  }
}

export async function GET(request: Request) {
  try {
    const origin = getRequestOrigin(request);
    const shareId = normalizeShareId(getQueryParam(request, 'share'));
    const sharePayload = shareId ? await upstashShareStore.get(shareId) : null;
    const name = sharePayload?.name ?? getQueryParam(request, 'name');
    const messageParam = sharePayload?.message ?? getQueryParam(request, 'message');

    if (!name) {
      return new Response('Name is required', { status: 400 });
    }

    const data = rawData as CharacterData;
    const character = data.characters.find(
      (c: CharacterRecord) => c.name === name || c.aliases.includes(name)
    );

    if (!character) {
      return new Response('Character not found', { status: 404 });
    }

    const imageUrl = character.images?.v50 || character.images?.v49;
    const fullImageUrl = imageUrl ? (imageUrl.startsWith('http') ? imageUrl : `${origin}${imageUrl}`) : null;

    const aliasesStr = character.aliases.join('、') || '未载';
    const affiliationStr = character.affiliation || '未载';
    const realmStr = displayRealmLabel(character.realm, character.realmTier);

    const customMessage = messageParam || '这个人什么都没有说喵~';
    const isMale = character.gender === '男';
    const isFemale = character.gender === '女';
    const genderColor = isMale ? '#00AFF4' : isFemale ? '#ed4245' : '#b5bac1';
    const embedBorderColor = isMale ? '#00AFF4' : isFemale ? '#ed4245' : '#5865F2';

    const getRealmColor = (tier: string) => {
      switch (tier) {
        case '超脱境':
        case '半步超脱境':
        case '仙帝境':
          return '#eb459e'; // Discord Fuchsia/Pink
        case '玄仙境':
        case '金仙境':
        case '真仙境':
          return '#fee75c'; // Discord Gold/Yellow
        case '渡劫期':
        case '大乘期':
        case '合体期':
          return '#57f287'; // Discord Green
        case '炼虚期':
        case '化神期':
        case '元婴期':
          return '#1abc9c'; // Discord Teal
        case '金丹期':
        case '筑基期':
        case '炼气期':
          return '#e67e22'; // Discord Orange
        case '凡人':
          return '#95a5a6'; // Discord Gray
        default:
          return '#7f8c8d'; // Unknown / Default
      }
    };
    const realmColor = getRealmColor(character.realmTier);
    const ImageResponse = await loadImageResponse();

    const allText = character.name + realmStr + aliasesStr + character.world + affiliationStr + customMessage + '别名世界宗门/势力';
    const fonts = await getNotoSansSCFonts(allText);

    const response = new ImageResponse(
      (
        <div
          style={{
            display: 'flex',
            width: '100%',
            height: '100%',
            backgroundColor: '#2b2d31', // Discord base background
            color: '#dbdee1',
            fontFamily: '"Noto Sans SC", sans-serif',
            flexDirection: 'row',
            borderLeft: `16px solid ${embedBorderColor}`, // Discord embed sidebar accent
          }}
        >
          {/* Left: Image Container (Direct proportional scale with no empty padding) */}
          {fullImageUrl ? (
            <img
              src={fullImageUrl}
              alt={character.name}
              style={{
                height: '100%',
                objectFit: 'contain',
              }}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                width: '420px',
                height: '100%',
                backgroundColor: '#2b2d31',
                justifyContent: 'center',
                alignItems: 'center',
                fontSize: '48px',
                color: '#666',
              }}
            >
              {character.name.slice(0, 2)}
            </div>
          )}

          {/* Right: Data Container */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              flex: 1, // Dynamically fill the remaining space
              height: '100%',
              padding: '64px 80px', // Premium padding
              backgroundColor: '#2b2d31',
              justifyContent: 'flex-start',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '48px',
                width: '100%',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  fontSize: '72px',
                  fontWeight: 900,
                  color: 'hsl(207, 96%, 69%)',
                  lineHeight: 1,
                }}
              >
                {character.name}
              </div>

              {/* Realm Role Badge (Discord Role style) */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  padding: '10px 20px',
                  borderRadius: '4px',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <div
                  style={{
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    backgroundColor: realmColor,
                    marginRight: '12px',
                  }}
                />
                <span style={{ fontSize: '26px', color: '#f2f3f5', fontWeight: 500 }}>
                  {realmStr}
                </span>
              </div>

              {/* Gender profile badge on the right */}
              <div
                style={{
                  display: 'flex',
                  width: '72px',
                  height: '72px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                {isMale && (
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 3h5v5" />
                    <path d="m21 3-6.75 6.75" />
                    <circle cx="10" cy="14" r="5" />
                  </svg>
                )}
                {isFemale && (
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="9" r="5" />
                    <path d="M12 14v7" />
                    <path d="M9 18h6" />
                  </svg>
                )}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '24px',
              }}
            >
              {/* Alias Row */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span style={{ fontSize: '20px', color: '#b5bac1', fontWeight: 600 }}>别名</span>
                <span style={{ fontSize: '28px', color: '#dbdee1', lineHeight: 1.4 }}>{aliasesStr}</span>
              </div>

              {/* Row 2: World & Affiliation */}
              <div style={{ display: 'flex', flexDirection: 'row', width: '100%' }}>
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '8px' }}>
                  <span style={{ fontSize: '20px', color: '#b5bac1', fontWeight: 600 }}>世界</span>
                  <span style={{ fontSize: '28px', color: '#dbdee1' }}>{character.world}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '8px' }}>
                  <span style={{ fontSize: '20px', color: '#b5bac1', fontWeight: 600 }}>宗门/势力</span>
                  <span style={{ fontSize: '28px', color: '#dbdee1' }}>{affiliationStr}</span>
                </div>
              </div>
            </div>

            {/* Custom Message */}
            <div
              style={{
                display: 'flex',
                marginTop: '36px',
                padding: '24px 32px',
                backgroundColor: '#1e1f22',
                borderLeft: `6px solid ${embedBorderColor}`, // Match embed border color
                borderRadius: '8px',
                fontSize: '28px',
                color: '#f2f3f5',
                lineHeight: 1.5,
              }}
            >
              {customMessage}
            </div>
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
        fonts: fonts.length > 0 ? fonts : undefined,
      }
    );

    return response;
  } catch (e: any) {
    console.error(e);
    return new Response('Failed to generate image', { status: 500 });
  }
}

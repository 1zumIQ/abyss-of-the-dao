import React from 'react';
import { ImageResponse } from '@vercel/og';
import type { CharacterData, CharacterRecord } from '../src/domain/character';
import rawData from '../public/data.json';

function displayRealmLabel(realm: string | undefined, realmTier: string): string {
  const label = (realm ?? '').replace(/[（(][^）)]*[）)]/g, '').trim();
  return label || realmTier;
}

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null;
}

function getRequestOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const host = firstHeaderValue(request.headers.get('x-forwarded-host')) ?? request.headers.get('host') ?? requestUrl.host;
  const protocol = firstHeaderValue(request.headers.get('x-forwarded-proto')) ?? requestUrl.protocol.replace(/:$/, '');

  return `${protocol}://${host}`;
}

async function loadDynamicFont(text: string): Promise<ArrayBuffer | null> {
  try {
    const url = `https://fonts.googleapis.com/css2?family=Noto+Sans+SC&text=${encodeURIComponent(text)}`;
    // Using a specific User-Agent that triggers Google Fonts to serve WOFF (which Satori supports perfectly), instead of WOFF2
    const css = await fetch(url, { 
      headers: { 
        'User-Agent': 'Mozilla/5.0 (Windows NT 6.1; Trident/7.0; rv:11.0) like Gecko' 
      } 
    }).then(res => res.text());
    
    const resource = css.match(/src:\s*url\((.+?)\)\s*format\('(woff2|woff)'\)/);
    if (resource) {
      const res = await fetch(resource[1]);
      if (res.status === 200) {
        return await res.arrayBuffer();
      }
    }
  } catch (err) {
    console.error('Failed to load dynamic font', err);
  }
  return null;
}

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const origin = getRequestOrigin(request);
    const name = requestUrl.searchParams.get('name') || undefined;
    const messageParam = requestUrl.searchParams.get('message') || undefined;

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

    const customMessage = messageParam || '快来和我一起探索玄天界吧喵~';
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

    // Dynamically subset the Chinese characters we actually need for this specific image
    const textToRender = character.name + aliasesStr + character.world + affiliationStr + realmStr + customMessage + '别名世界宗门势力境界未载';
    const uniqueChars = Array.from(new Set(textToRender.split(''))).join('');
    const fontData = await loadDynamicFont(uniqueChars);

    const response = new ImageResponse(
      (
        <div
          style={{
            display: 'flex',
            width: '100%',
            height: '100%',
            backgroundColor: '#2b2d31', // Discord base background
            color: '#dbdee1',
            fontFamily: fontData ? '"Noto Sans SC", sans-serif' : 'sans-serif',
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
                  fontWeight: 'bold',
                  color: '#00a8fc', // Discord link blue (embed title)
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
        fonts: fontData ? [
          {
            name: 'Noto Sans SC',
            data: fontData,
            style: 'normal',
            weight: 400,
          }
        ] : undefined,
      }
    );

    return response;
  } catch (e: any) {
    console.error(e);
    return new Response('Failed to generate image', { status: 500 });
  }
}

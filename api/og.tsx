import React from 'react';
import { ImageResponse } from '@vercel/og';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { CharacterData, CharacterRecord } from '../src/domain/character';
import { displayRealmLabel } from '../src/domain/character';
import rawData from '../public/data.json';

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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const host = req.headers.host || 'localhost';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const origin = `${protocol}://${host}`;
    
    // Node.js API runtime has a relative req.url
    const url = new URL(req.url!, origin);
    const name = url.searchParams.get('name');

    if (!name) {
      return res.status(400).send('Name is required');
    }

    const data = rawData as CharacterData;
    const character = data.characters.find(
      (c: CharacterRecord) => c.name === name || c.aliases.includes(name)
    );

    if (!character) {
      return res.status(404).send('Character not found');
    }

    const imageUrl = character.images?.v50 || character.images?.v49;
    const fullImageUrl = imageUrl ? (imageUrl.startsWith('http') ? imageUrl : `${origin}${imageUrl}`) : null;

    const aliasesStr = character.aliases.join('、') || '未载';
    const affiliationStr = character.affiliation || '未载';
    const realmStr = displayRealmLabel(character.realm, character.realmTier);

    // Dynamically subset the Chinese characters we actually need for this specific image
    const textToRender = character.name + aliasesStr + character.world + affiliationStr + realmStr + character.gender + '别名世界宗门势力境界性别未载';
    const uniqueChars = Array.from(new Set(textToRender.split(''))).join('');
    const fontData = await loadDynamicFont(uniqueChars);

    const response = new ImageResponse(
      (
        <div
          style={{
            display: 'flex',
            width: '100%',
            height: '100%',
            backgroundColor: '#111113', // A dark premium background
            color: '#e2e2e2',
            fontFamily: fontData ? '"Noto Sans SC", sans-serif' : 'sans-serif',
            flexDirection: 'row',
          }}
        >
          {/* Left: Image Container */}
          <div
            style={{
              display: 'flex',
              width: '50%',
              height: '100%',
              padding: '40px',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            {fullImageUrl ? (
              <img
                src={fullImageUrl}
                alt={character.name}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  borderRadius: '16px',
                  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.5)',
                }}
              />
            ) : (
              <div
                style={{
                  display: 'flex',
                  width: '100%',
                  height: '100%',
                  backgroundColor: '#222',
                  borderRadius: '16px',
                  justifyContent: 'center',
                  alignItems: 'center',
                  fontSize: '48px',
                  color: '#666',
                }}
              >
                {character.name.slice(0, 2)}
              </div>
            )}
          </div>

          {/* Right: Data Container */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              width: '50%',
              height: '100%',
              padding: '60px 60px 60px 20px',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                fontSize: '64px',
                fontWeight: 'bold',
                color: '#fff',
                marginBottom: '40px',
                lineHeight: 1.2,
              }}
            >
              {character.name}
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '24px',
              }}
            >
              {[
                { label: '别名', value: aliasesStr },
                { label: '世界', value: character.world },
                { label: '宗门/势力', value: affiliationStr },
                { label: '境界', value: realmStr },
                { label: '性别', value: character.gender },
              ].map(({ label, value }) => (
                <div
                  key={label}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <span
                    style={{
                      fontSize: '24px',
                      color: '#888',
                      textTransform: 'uppercase',
                      letterSpacing: '2px',
                    }}
                  >
                    {label}
                  </span>
                  <span
                    style={{
                      fontSize: '32px',
                      color: '#ddd',
                    }}
                  >
                    {value}
                  </span>
                </div>
              ))}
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

    res.setHeader('Content-Type', response.headers.get('Content-Type') || 'image/png');
    res.setHeader('Cache-Control', response.headers.get('Cache-Control') || 'public, max-age=31536000');
    
    const buffer = await response.arrayBuffer();
    return res.end(Buffer.from(buffer));
  } catch (e: any) {
    console.error(e);
    return res.status(500).send('Failed to generate image');
  }
}

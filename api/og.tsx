import React from 'react';
import { pathToFileURL } from 'node:url';
import { characterImageFor, normalizeImageVersion, type CharacterData, type CharacterRecord } from '../src/domain/character';
import rawData from '../public/data.json';
import { getQueryParam, getRequestOrigin } from './http';
import { normalizeShareFragment, normalizeShareId, normalizeShareMessage, upstashShareStore } from './share-store';

type OgModule = typeof import('@vercel/og');
type ImageResponseConstructor = OgModule['ImageResponse'];
type FragmentLine = {
  kind: 'heading' | 'quote' | 'list' | 'text';
  text: string;
  role: 'selected' | 'before' | 'after';
};
type OgTag = {
  value: string;
  color: string;
  limit: number;
};

const DISCORD = {
  appBg: '#313338',
  panelBg: '#2b2d31',
  panelRaised: '#232428',
  panelDeep: '#1e1f22',
  text: '#f2f3f5',
  textNormal: '#dbdee1',
  textMuted: '#b5bac1',
  textSubtle: '#949ba4',
  link: 'hsl(207, 96%, 69%)',
  blurple: '#5865f2',
  border: 'rgba(78, 80, 88, 0.72)',
};
const WIKI_AVATAR_URL = 'https://free-img.400040.xyz/4/2026/05/24/6a12e754abb38.png';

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

function getRealmColor(tier: string): string {
  switch (tier) {
    case '超脱境':
    case '半步超脱境':
    case '仙帝境':
      return '#eb459e';
    case '玄仙境':
    case '金仙境':
    case '真仙境':
      return '#fee75c';
    case '渡劫期':
    case '大乘期':
    case '合体期':
      return '#57f287';
    case '炼虚期':
    case '化神期':
    case '元婴期':
      return '#1abc9c';
    case '金丹期':
    case '筑基期':
    case '炼气期':
      return '#e67e22';
    case '凡人':
      return '#95a5a6';
    default:
      return DISCORD.blurple;
  }
}

function getGenderColor(gender: string): string {
  if (gender === '男') return '#00aff4';
  if (gender === '女') return '#eb459e';
  return DISCORD.blurple;
}

function resolveImageUrl(origin: string, imageUrl: string | undefined): string | null {
  if (!imageUrl) return null;
  try {
    return new URL(imageUrl, origin).toString();
  } catch {
    return imageUrl;
  }
}

function normalizeOgRev(value: unknown): 2 | undefined {
  return value === 2 || value === '2' ? 2 : undefined;
}

function normalizeDirectQueryText(value: string | undefined): string | undefined {
  return value?.replace(/\+/g, ' ');
}

function truncateText(text: string, maxLength: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  return `${chars.slice(0, maxLength - 3).join('')}...`;
}

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function getFragmentLines(fragment: string | undefined, sourceText?: string): FragmentLine[] {
  const selectedRawLines = (fragment || '未选择设定片段')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const context = fragment ? findFragmentContext(sourceText, fragment) : undefined;
  const selectedLimit = context ? 5 : 7;
  const parsed: FragmentLine[] = [];

  if (context?.before) {
    parsed.push(parseFragmentLine(context.before, 'before'));
  }

  parsed.push(...selectedRawLines.slice(0, selectedLimit).map((line) => parseFragmentLine(line, 'selected')));

  if (selectedRawLines.length > selectedLimit) {
    parsed.push({ kind: 'text', text: '...', role: 'selected' });
  }

  if (context?.after) {
    parsed.push(parseFragmentLine(context.after, 'after'));
  }

  return parsed;
}

function parseFragmentLine(line: string, role: FragmentLine['role']): FragmentLine {
  const isContext = role !== 'selected';
  const headingLimit = isContext ? 26 : 30;
  const quoteLimit = isContext ? 44 : 54;
  const listLimit = isContext ? 42 : 50;
  const textLimit = isContext ? 46 : 58;
  const heading = line.match(/^#{1,6}\s+(.+)$/);
  if (heading) {
    return { kind: 'heading', text: truncateText(cleanInlineMarkdown(heading[1]), headingLimit), role };
  }

  const quote = line.match(/^>\s*(.+)$/);
  if (quote) {
    return { kind: 'quote', text: truncateText(cleanInlineMarkdown(quote[1]), quoteLimit), role };
  }

  const list = line.match(/^(?:[-*+]|\d+[.)])\s+(.+)$/);
  if (list) {
    return { kind: 'list', text: truncateText(cleanInlineMarkdown(list[1]), listLimit), role };
  }

  return { kind: 'text', text: truncateText(cleanInlineMarkdown(line), textLimit), role };
}

function findFragmentContext(sourceText: string | undefined, fragment: string): { before?: string; after?: string } | undefined {
  if (!sourceText) return undefined;

  const sourceLines = sourceText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => ({ raw: raw.trim(), comparable: comparableFragmentLine(raw) }))
    .filter((line) => line.raw && line.comparable);
  const fragmentLines = fragment
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(comparableFragmentLine)
    .filter(Boolean);

  if (!sourceLines.length || !fragmentLines.length) return undefined;

  let bestMatch: { sourceStart: number; sourceEnd: number; count: number } | undefined;
  for (let sourceStart = 0; sourceStart < sourceLines.length; sourceStart += 1) {
    for (let fragmentStart = 0; fragmentStart < fragmentLines.length; fragmentStart += 1) {
      let sourceIndex = sourceStart;
      let fragmentIndex = fragmentStart;
      while (
        sourceIndex < sourceLines.length &&
        fragmentIndex < fragmentLines.length &&
        linesReferToSameFragment(fragmentLines[fragmentIndex], sourceLines[sourceIndex].comparable)
      ) {
        sourceIndex += 1;
        fragmentIndex += 1;
      }

      const count = sourceIndex - sourceStart;
      if (count > (bestMatch?.count ?? 0)) {
        bestMatch = { sourceStart, sourceEnd: sourceIndex - 1, count };
      }
    }
  }

  if (!bestMatch?.count) return undefined;
  return {
    before: sourceLines[bestMatch.sourceStart - 1]?.raw,
    after: sourceLines[bestMatch.sourceEnd + 1]?.raw,
  };
}

function comparableFragmentLine(line: string): string {
  return cleanInlineMarkdown(line).replace(/\s+/g, '').trim();
}

function linesReferToSameFragment(fragmentLine: string, sourceLine: string): boolean {
  if (!fragmentLine || !sourceLine) return false;
  if (fragmentLine === sourceLine) return true;

  const shorter = fragmentLine.length < sourceLine.length ? fragmentLine : sourceLine;
  const longer = fragmentLine.length < sourceLine.length ? sourceLine : fragmentLine;
  return shorter.length >= 4 && longer.includes(shorter);
}

export async function GET(request: Request) {
  try {
    const origin = getRequestOrigin(request);
    const shareId = normalizeShareId(getQueryParam(request, 'share'));
    const sharePayload = shareId ? await upstashShareStore.get(shareId) : null;
    const directFragment = normalizeShareFragment(normalizeDirectQueryText(getQueryParam(request, 'fragment')));
    const name = sharePayload?.name ?? getQueryParam(request, 'name');
    const messageParam = sharePayload?.message ?? normalizeShareMessage(normalizeDirectQueryText(getQueryParam(request, 'message')));
    const fragment = sharePayload?.fragment ?? directFragment;
    const imageVersion = sharePayload?.version ?? normalizeImageVersion(getQueryParam(request, 'version')) ?? 'v51';
    const rev = sharePayload?.rev ?? normalizeOgRev(getQueryParam(request, 'rev')) ?? (fragment ? 2 : undefined);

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

    const imageUrl = characterImageFor(character, imageVersion);
    const fullImageUrl = resolveImageUrl(origin, imageUrl);
    const customMessage = messageParam || '这个人什么都没有说喵~';
    const ImageResponse = await loadImageResponse();

    return new ImageResponse(
      rev === 2
        ? renderDiscordFragmentOg({ character, fullImageUrl, message: customMessage, fragment })
        : renderDiscordDefaultOg({ character, fullImageUrl, message: customMessage }),
      {
        width: 1200,
        height: 630,
      }
    );
  } catch (e: any) {
    console.error(e);
    return new Response('Failed to generate image', { status: 500 });
  }
}

function renderDiscordDefaultOg({
  character,
  fullImageUrl,
  message,
}: {
  character: CharacterRecord;
  fullImageUrl: string | null;
  message: string;
}) {
  const aliasesStr = character.aliases.join('、') || '未载';
  const affiliationStr = character.affiliation || '未载';
  const realmStr = displayRealmLabel(character.realm, character.realmTier);
  const isMale = character.gender === '男';
  const isFemale = character.gender === '女';
  const genderColor = getGenderColor(character.gender);
  const embedBorderColor = genderColor;
  const realmColor = getRealmColor(character.realmTier);
  const headerTags: OgTag[] = [
    { value: character.gender, color: genderColor, limit: 4 },
    { value: realmStr, color: realmColor, limit: 8 },
    { value: affiliationStr, color: DISCORD.textNormal, limit: 10 },
    { value: character.world, color: DISCORD.textNormal, limit: 8 },
  ];

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: '0',
        backgroundColor: DISCORD.panelBg,
        color: DISCORD.textNormal,
        fontFamily: 'Arial, PingFang SC, Microsoft YaHei, sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          borderRadius: '0',
          border: `1px solid ${DISCORD.border}`,
          borderLeft: 'none',
          backgroundColor: DISCORD.panelBg,
          boxShadow: '0 22px 56px rgba(0, 0, 0, 0.28)',
        }}
      >
        {/* Left colored bar */}
        <div
          style={{
            display: 'flex',
            width: '10px',
            height: '100%',
            backgroundColor: embedBorderColor,
          }}
        />
        <div
          style={{
            display: 'flex',
            flex: 1,
            minWidth: 0,
            padding: '38px 40px 32px',
            flexDirection: 'column',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                display: 'flex',
                width: '48px',
                height: '48px',
                borderRadius: '24px',
                alignItems: 'center',
                justifyContent: 'center',
                border: `2px solid ${embedBorderColor}`,
                overflow: 'hidden',
              }}
            >
              <img
                src={WIKI_AVATAR_URL}
                alt="道渊人物WIKI"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: '50% 30%',
                  borderRadius: '24px',
                }}
              />
            </div>
            <div style={{ display: 'flex', color: DISCORD.textMuted, fontSize: '18px', fontWeight: 800, textShadow: '0 1px 2px rgba(0, 0, 0, 0.4)' }}>
              分享自道渊人物WIKI
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '16px' }}>
            <div
              style={{
                display: 'flex',
                color: DISCORD.link,
                fontSize: '64px',
                fontWeight: 900,
                lineHeight: 1,
                textShadow: '0 2px 4px rgba(0, 0, 0, 0.35)',
              }}
            >
              {character.name}
            </div>
            <div style={{ display: 'flex', flex: 1, gap: '8px', flexWrap: 'wrap' }}>
              {headerTags.map((tag) => (
                <div
                  key={`${tag.value}-${tag.color}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 12px',
                    borderRadius: '4px',
                    backgroundColor: DISCORD.panelDeep,
                    border: `1px solid ${DISCORD.border}`,
                    boxShadow: '0 2px 5px rgba(0, 0, 0, 0.2)',
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      width: '10px',
                      height: '10px',
                      borderRadius: '5px',
                      backgroundColor: tag.color,
                      boxShadow: '0 1px 2px rgba(0, 0, 0, 0.35)',
                    }}
                  />
                  <span style={{ display: 'flex', color: DISCORD.text, fontSize: '19px', fontWeight: 900, textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
                    {truncateText(tag.value, tag.limit)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              marginTop: '18px',
              padding: '14px 17px',
              borderRadius: '5px',
              backgroundColor: DISCORD.panelRaised,
              border: `1px solid ${DISCORD.border}`,
              alignItems: 'center',
              gap: '12px',
              boxShadow: '0 3px 6px rgba(0, 0, 0, 0.2)',
            }}
          >
            <span style={{ display: 'flex', color: DISCORD.textSubtle, fontSize: '17px', fontWeight: 800, textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
              别名
            </span>
            <span style={{ display: 'flex', color: DISCORD.textNormal, fontSize: '24px', fontWeight: 800, lineHeight: 1.22, textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
              {truncateText(aliasesStr, 44)}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              flex: 1,
              minHeight: 0,
              padding: '24px 0 18px',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                width: '100%',
                minHeight: '134px',
                padding: '24px 28px',
                borderRadius: '6px',
                borderLeft: `5px solid ${DISCORD.blurple}`,
                backgroundColor: DISCORD.panelDeep,
                color: DISCORD.text,
                fontSize: '27px',
                lineHeight: 1.36,
                alignItems: 'center',
                boxShadow: '0 4px 10px rgba(0, 0, 0, 0.2)',
              }}
            >
              <span style={{ display: 'flex', textShadow: '0 1px 2px rgba(0, 0, 0, 0.2)' }}>
                {truncateText(message, 112)}
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              color: DISCORD.textSubtle,
              fontSize: '17px',
              alignItems: 'center',
              gap: '9px',
              textShadow: '0 1px 2px rgba(0, 0, 0, 0.3)',
            }}
          >
            <span
              style={{
                display: 'flex',
                width: '18px',
                height: '18px',
                borderRadius: '9px',
                backgroundColor: DISCORD.blurple,
                boxShadow: '0 1px 2px rgba(0, 0, 0, 0.35)',
              }}
            />
            分享角色 · 道渊
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            width: '356px',
            height: '100%',
            position: 'relative',
            backgroundColor: DISCORD.panelDeep,
            borderLeft: `1px solid ${DISCORD.border}`,
            overflow: 'hidden',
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
              }}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                alignItems: 'center',
                justifyContent: 'center',
                color: DISCORD.textSubtle,
                fontSize: '76px',
                fontWeight: 900,
              }}
            >
              {character.name.slice(0, 2)}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: '128px',
              background: 'linear-gradient(180deg, rgba(30, 31, 34, 0), rgba(30, 31, 34, 0.92))',
            }}
          />
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              right: '22px',
              bottom: '22px',
              width: '46px',
              height: '46px',
              borderRadius: '23px',
              backgroundColor: DISCORD.panelBg,
              border: '4px solid #1e1f22',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.4)',
            }}
          >
            {isMale && (
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 3h5v5" />
                <path d="m21 3-6.75 6.75" />
                <circle cx="10" cy="14" r="5" />
              </svg>
            )}
            {isFemale && (
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="9" r="5" />
                <path d="M12 14v7" />
                <path d="M9 18h6" />
              </svg>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function renderDiscordFragmentOg({
  character,
  fullImageUrl,
  message,
  fragment,
}: {
  character: CharacterRecord;
  fullImageUrl: string | null;
  message: string;
  fragment: string | undefined;
}) {
  const affiliationStr = character.affiliation || '未载';
  const realmStr = displayRealmLabel(character.realm, character.realmTier);
  const realmColor = getRealmColor(character.realmTier);
  const genderColor = getGenderColor(character.gender);
  const isMale = character.gender === '男';
  const isFemale = character.gender === '女';
  const embedBorderColor = genderColor;
  const lines = getFragmentLines(fragment, character.rawText);
  const beforeLines = lines.filter((line) => line.role === 'before');
  const selectedLines = lines.filter((line) => line.role === 'selected');
  const afterLines = lines.filter((line) => line.role === 'after');
  const tags: OgTag[] = [
    { value: realmStr, color: realmColor, limit: 8 },
    { value: affiliationStr, color: DISCORD.textNormal, limit: 10 },
  ];

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: '0',
        backgroundColor: DISCORD.panelBg,
        color: DISCORD.textNormal,
        fontFamily: 'Arial, PingFang SC, Microsoft YaHei, sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          borderRadius: '0',
          border: `1px solid ${DISCORD.border}`,
          borderLeft: 'none',
          backgroundColor: DISCORD.panelBg,
          boxShadow: '0 22px 56px rgba(0, 0, 0, 0.28)',
        }}
      >
        <div
          style={{
            display: 'flex',
            width: '322px',
            height: '100%',
            position: 'relative',
            backgroundColor: DISCORD.panelDeep,
            borderRight: `1px solid ${DISCORD.border}`,
            overflow: 'hidden',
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
              }}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                alignItems: 'center',
                justifyContent: 'center',
                color: DISCORD.textSubtle,
                fontSize: '72px',
                fontWeight: 900,
              }}
            >
              {character.name.slice(0, 2)}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(180deg, rgba(30, 31, 34, 0) 42%, rgba(30, 31, 34, 0.9) 100%)',
            }}
          />
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              left: '18px',
              right: '18px',
              bottom: '18px',
              alignItems: 'center',
              gap: '11px',
            }}
          >
            <div
              style={{
                display: 'flex',
                width: '42px',
                height: '42px',
                borderRadius: '21px',
                backgroundColor: DISCORD.panelBg,
                border: '4px solid #1e1f22',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {isMale && (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 3h5v5" />
                  <path d="m21 3-6.75 6.75" />
                  <circle cx="10" cy="14" r="5" />
                </svg>
              )}
              {isFemale && (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={genderColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="9" r="5" />
                  <path d="M12 14v7" />
                  <path d="M9 18h6" />
                </svg>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: '8px' }}>
              <span
                style={{
                  display: 'flex',
                  color: DISCORD.text,
                  fontSize: '34px',
                  fontWeight: 900,
                  lineHeight: 1,
                  fontFamily: '"Noto Serif Simplified Chinese", "Noto Serif CJK SC", "Source Han Serif SC", "Source Han Serif CN", Georgia, serif',
                  textShadow: '0 2px 6px rgba(0, 0, 0, 0.7)',
                }}
              >
                {character.name}
              </span>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {tags.map((tag) => (
                  <div
                    key={`${tag.value}-${tag.color}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 8px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(35, 36, 40, 0.92)',
                      border: `1px solid ${DISCORD.border}`,
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        width: '8px',
                        height: '8px',
                        borderRadius: '4px',
                        backgroundColor: tag.color,
                      }}
                    />
                    <span style={{ display: 'flex', color: DISCORD.text, fontSize: '16px', fontWeight: 900 }}>
                      {truncateText(tag.value, tag.limit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flex: 1,
            minWidth: 0,
            padding: '26px 34px 24px',
            flexDirection: 'column',
            gap: '14px',
            borderLeft: `6px solid ${embedBorderColor}`,
          }}
        >
          <div
            style={{
              display: 'flex',
              width: '100%',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', color: DISCORD.textMuted, fontSize: '18px', fontWeight: 800 }}>
              分享自道渊人物WIKI
            </div>
            <div
              style={{
                display: 'flex',
                width: '48px',
                height: '48px',
                borderRadius: '24px',
                alignItems: 'center',
                justifyContent: 'center',
                border: `2px solid ${embedBorderColor}`,
                overflow: 'hidden',
              }}
            >
              <img
                src={WIKI_AVATAR_URL}
                alt="道渊人物WIKI"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: '50% 30%',
                  borderRadius: '24px',
                }}
              />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              height: '378px',
              padding: '0 18px',
              borderRadius: '6px',
              border: `1px solid ${DISCORD.border}`,
              backgroundColor: DISCORD.panelDeep,
              boxShadow: 'inset 4px 0 0 rgba(148, 155, 164, 0.5)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                flex: 1,
                minHeight: 0,
                flexDirection: 'column',
                justifyContent: 'flex-end',
                gap: '6px',
                padding: '12px 0 8px',
                overflow: 'hidden',
              }}
            >
              {beforeLines.map((line, index) => (
                <FragmentLineView key={`before-${line.kind}-${index}`} line={line} index={index} />
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                padding: '13px 14px',
                borderRadius: '5px',
                border: '1px solid rgba(88, 101, 242, 0.28)',
                borderLeft: `4px solid ${DISCORD.blurple}`,
                backgroundColor: 'rgba(88, 101, 242, 0.08)',
                overflow: 'hidden',
              }}
            >
              {selectedLines.map((line, index) => (
                <FragmentLineView key={`selected-${line.kind}-${index}`} line={line} index={index} />
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                flex: 1,
                minHeight: 0,
                flexDirection: 'column',
                justifyContent: 'flex-start',
                gap: '6px',
                padding: '8px 0 12px',
                overflow: 'hidden',
              }}
            >
              {afterLines.map((line, index) => (
                <FragmentLineView key={`after-${line.kind}-${index}`} line={line} index={index} />
              ))}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              height: '80px',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                width: '100%',
                height: '80px',
                padding: '12px 18px',
                borderRadius: '5px',
                borderLeft: `4px solid ${DISCORD.blurple}`,
                backgroundColor: DISCORD.panelDeep,
                color: DISCORD.text,
                fontSize: '18px',
                lineHeight: 1.35,
                alignItems: 'center',
                overflow: 'hidden',
              }}
            >
              {truncateText(message, 72)}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              color: DISCORD.textSubtle,
              fontSize: '16px',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span
              style={{
                display: 'flex',
                width: '16px',
                height: '16px',
                borderRadius: '8px',
                backgroundColor: DISCORD.blurple,
              }}
            />
            选区分享·道渊
          </div>
        </div>
      </div>
    </div>
  );
}

function FragmentLineView({ line, index }: { line: FragmentLine; index: number }) {
  const isContext = line.role !== 'selected';
  const contextStyle = isContext
    ? {
        color: DISCORD.textSubtle,
        opacity: 0.65,
        fontSize: '15px',
        fontWeight: 500,
      }
    : {};

  if (line.kind === 'heading') {
    return (
      <div
        style={{
          display: 'flex',
          color: isContext ? DISCORD.textSubtle : DISCORD.link,
          fontSize: isContext ? '15px' : index === 0 ? '22px' : '20px',
          fontWeight: isContext ? 600 : 900,
          lineHeight: 1.18,
          ...contextStyle,
        }}
      >
        {line.text}
      </div>
    );
  }

  if (line.kind === 'quote') {
    return (
      <div
        style={{
          display: 'flex',
          paddingLeft: '12px',
          borderLeft: `3px solid ${isContext ? 'rgba(181, 186, 193, 0.45)' : DISCORD.textSubtle}`,
          color: isContext ? DISCORD.textSubtle : DISCORD.textNormal,
          fontSize: isContext ? '15px' : '18px',
          fontWeight: isContext ? 500 : 600,
          lineHeight: 1.38,
          ...contextStyle,
        }}
      >
        {line.text}
      </div>
    );
  }

  if (line.kind === 'list') {
    return (
      <div
        style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'flex-start',
          color: isContext ? DISCORD.textSubtle : DISCORD.textNormal,
          fontSize: isContext ? '15px' : '18px',
          lineHeight: 1.35,
          ...contextStyle,
        }}
      >
        <span style={{ display: 'flex', color: DISCORD.textSubtle, fontSize: isContext ? '15px' : '18px', fontWeight: 900 }}>•</span>
        <span style={{ display: 'flex' }}>{line.text}</span>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        color: isContext ? DISCORD.textSubtle : DISCORD.textNormal,
        fontSize: isContext ? '15px' : '18px',
        lineHeight: 1.34,
        ...contextStyle,
      }}
    >
      {line.text}
    </div>
  );
}

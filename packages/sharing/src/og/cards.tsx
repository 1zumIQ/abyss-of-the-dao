import 'server-only';

/* The image renderer reads raw img elements, not next/image components. */
import React from 'react';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { SHARE_OG_IMAGE_SIZE, type SiteSubject } from '@daoyuan/sharing/domain';

import type { OgCard, OgPicture, OgWords } from './card';
import type { Excerpt } from './excerpt';
import { breakableRuns, clampEms, emWidth, graphemesOf, verticalName, type VerticalName } from './fit';
import { OG_SANS_FONT, OG_SERIF_FONT } from './fonts';
import { ogMessages } from './messages';
import { WIKI_SITE_COLUMNS, WORKSHOP_SITE_COLUMNS } from './site-art';

const { width: WIDTH, height: HEIGHT } = SHARE_OG_IMAGE_SIZE;
const COLOR = Object.freeze({
  background: '#0a0a0a',
  panel: '#151515',
  text: '#dedede',
  muted: '#a3a3a3',
  context: '#939393',
  gold: '#c8a45a',
  mark: 'rgba(200, 164, 90, 0.2)',
  rule: 'rgba(255, 255, 255, 0.1)',
});
const SERIF = `"${OG_SERIF_FONT}", "${OG_SANS_FONT}"`;

type Style = React.CSSProperties;
type Copy = (key: keyof typeof ogMessages.en, parameters?: Readonly<Record<string, string>>) => string;
/** What every card needs beside its own content. */
type CardContext = Readonly<{ t: Copy; locale: Locale }> & OgCardImages;

/** The images a card draws: the site emblem as a data URL, and the bytes of the card's own picture. */
type OgCardImages = Readonly<{ logo: string; picture: ArrayBuffer | null }>;

const row = (style: Style): Style => ({ display: 'flex', ...style });
const column = (style: Style): Style => ({ display: 'flex', flexDirection: 'column', ...style });
/** Text cut with an ellipsis on its last allowed line. */
const lines = (count: number, style: Style): Style => ({ display: 'block', lineClamp: count, wordBreak: 'break-word', ...style });

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={row({
        width: WIDTH,
        height: HEIGHT,
        overflow: 'hidden',
        backgroundColor: COLOR.background,
        color: COLOR.text,
        fontFamily: `"${OG_SANS_FONT}"`,
      })}
    >
      {children}
    </div>
  );
}

function Brand({ site, context: { t, locale, logo } }: { site: SiteSubject['site']; context: CardContext }) {
  // The Chinese Workshop name is one word; every other brand is two.
  const spaced = site === 'wiki' || locale !== 'zh';
  return (
    <div style={row({ alignItems: 'center', gap: 14, flexShrink: 0 })}>
      <img src={logo} alt="" width={68} height={68} />
      <div style={row({ fontFamily: SERIF, fontSize: 34, fontWeight: 700, lineHeight: 1 })}>
        <span>{t('siteName')}</span>
        <span style={{ color: COLOR.gold, marginLeft: spaced ? 10 : 0 }}>{t(site)}</span>
      </div>
    </div>
  );
}

/** The site's emblem on a panel, where a card has no picture. */
function Emblem({ size, width, logo }: { size: number; width: number; logo: string }) {
  return (
    <div style={row({ flexShrink: 0, width, height: HEIGHT, alignItems: 'center', justifyContent: 'center', backgroundColor: COLOR.panel })}>
      <img src={logo} alt="" width={size} height={size} />
    </div>
  );
}

/**
 * The card's picture at the card's height: cropped to `width`, or whole on a
 * panel. This is the only way a card draws one. The renderer reads the
 * proportions from the bytes, and fails the image when it cannot; giving the
 * element a size attribute, or no `objectFit`, would let it stretch instead.
 */
function Picture({ bytes, width, fit = 'cover', position = 'center' }: {
  bytes: ArrayBuffer | null;
  width: number;
  fit?: 'cover' | 'contain';
  position?: string;
}) {
  return (
    <img
      // The renderer takes bytes, which the DOM's own type does not allow.
      src={bytes as unknown as string}
      alt=""
      style={{ flexShrink: 0, width, height: HEIGHT, objectFit: fit, objectPosition: position, backgroundColor: COLOR.panel }}
    />
  );
}

/** The renderer sets no vertical text: one character a line, in a box one character wide, reads the same. */
function UprightText({ text, fontSize, advance }: { text: string; fontSize: number; advance: number }) {
  return (
    <div
      style={{
        display: 'block',
        flexShrink: 0,
        width: fontSize,
        fontFamily: SERIF,
        fontSize,
        fontWeight: 700,
        lineHeight: advance / fontSize,
        wordBreak: 'break-all',
      }}
    >
      {text}
    </div>
  );
}

function VerticalTitle({ name: { columns, fontSize }, top }: { name: VerticalName; top: number }) {
  return (
    <div style={row({ flexShrink: 0, flexDirection: 'row-reverse', gap: nameColumnGap(fontSize), paddingTop: top })}>
      {columns.map((text) => <UprightText key={text} text={text} fontSize={fontSize} advance={fontSize * 1.06} />)}
    </div>
  );
}

const nameColumnGap = (fontSize: number) => Math.round(fontSize * 0.1);

function verticalTitleWidth({ columns, fontSize }: VerticalName): number {
  return columns.length * fontSize + (columns.length - 1) * nameColumnGap(fontSize);
}

/** A title at the largest of `steps` that sets it within `maxLines`, or at the smallest, cut. */
function Title({ text, width, steps, maxLines, lineHeight }: {
  text: string;
  width: number;
  steps: readonly number[];
  maxLines: number;
  lineHeight: number;
}) {
  const { size } = titleFit(text, width, steps, maxLines);
  return (
    <div
      style={lines(maxLines, {
        fontFamily: SERIF,
        fontSize: size,
        fontWeight: 700,
        lineHeight,
      })}
    >
      {text}
    </div>
  );
}

/** A line never sets quite full, because words and closing punctuation move whole. */
const LINE_FILL = 0.92;

function lineCountOf(text: string, width: number, size: number): number {
  const length = emWidth(text) * size;
  return length <= width ? 1 : Math.ceil(length / (width * LINE_FILL));
}

function titleFit(text: string, width: number, steps: readonly number[], maxLines: number): { size: number; lineCount: number } {
  const size = steps.find((step) => lineCountOf(text, width, step) <= maxLines) ?? steps[steps.length - 1]!;
  return { size, lineCount: Math.min(maxLines, lineCountOf(text, width, size)) };
}

const MESSAGE_STEPS = [40, 32, 28] as const;

function CharacterWords({ words, width, height, t }: { words: OgWords; width: number; height: number; t: Copy }) {
  const message = words.kind === 'message';
  const text = message ? t('message', { text: words.text }) : words.text;
  const lineHeight = message ? 1.5 : 1.6;
  const size = message
    ? MESSAGE_STEPS.find((step) => lineCountOf(text, width, step) <= Math.floor(height / (step * lineHeight))) ?? 28
    : 34;
  return <div style={lines(Math.floor(height / (size * lineHeight)), { fontSize: size, lineHeight })}>{text}</div>;
}

const PORTRAIT_WIDTH = 420;

function CharacterCard({ card, context }: { card: Extract<OgCard, { kind: 'character' }>; context: CardContext }) {
  const name = verticalName(card.name, { large: 128, small: 88 });
  const nameWidth = name ? 44 + verticalTitleWidth(name) : 0;
  const width = WIDTH - PORTRAIT_WIDTH - nameWidth - 80;
  // A name that cannot stand upright takes two lines of the column that the words then lack.
  const wordsHeight = name ? 300 : 160;
  return (
    <Frame>
      {card.picture
        ? <Picture bytes={context.picture} width={PORTRAIT_WIDTH} />
        : <Emblem size={280} width={PORTRAIT_WIDTH} logo={context.logo} />}
      {name ? <div style={row({ margin: '0 0 0 44px', flexShrink: 0 })}><VerticalTitle name={name} top={56} /></div> : null}
      <div style={column({ width: width + 80, height: HEIGHT, justifyContent: 'space-between', padding: '62px 40px 48px' })}>
        <div style={column({ gap: 14 })}>
          {name ? null : <Title text={card.name} width={width} steps={[72, 56]} maxLines={2} lineHeight={1.18} />}
          {card.realm ? <div style={lines(1, { fontSize: 40, fontWeight: 700, lineHeight: 1.2 })}>{card.realm}</div> : null}
          {card.places.length > 0
            ? <div style={lines(2, { fontSize: 32, lineHeight: 1.3, color: COLOR.muted })}>{card.places.join(' · ')}</div>
            : null}
        </div>
        {card.words ? <CharacterWords words={card.words} width={width} height={wordsHeight} t={context.t} /> : null}
        <Brand site="wiki" context={context} />
      </div>
    </Frame>
  );
}

const EXCERPT_PICTURE_WIDTH = 248;

/** The selected passage: one marked box per run, so the mark follows the text through every line. */
function MarkedPassage({ text, width }: { text: string; width: number }) {
  const { size, lineCount } = titleFit(text, width, [40, 34, 30], 4);
  const shown = clampEms(text, width * LINE_FILL * 4 / size);
  return (
    <div style={row({ flexWrap: 'wrap', fontSize: size, fontWeight: 700, lineHeight: 1.6, maxHeight: Math.round(size * 1.6 * Math.max(lineCount + 1, 2)) })}>
      {breakableRuns(shown).map((run, index) => (
        <span key={index} style={{ backgroundColor: COLOR.mark, whiteSpace: 'pre' }}>{run}</span>
      ))}
    </div>
  );
}

/** The end of the text before a passage, which is the part that reads into it. */
function clampStart(text: string, ems: number): string {
  if (emWidth(text) <= ems) return text;
  const reversed = (value: string) => graphemesOf(value).reverse().join('');
  return `…${reversed(clampEms(reversed(text), ems).slice(0, -1))}`;
}

function ExcerptPassage({ excerpt, width }: { excerpt: Excerpt; width: number }) {
  // The surrounding text gives its second line to a passage that needs four.
  const contextLines = emWidth(excerpt.selected) * 40 > width * LINE_FILL * 2 ? 1 : 2;
  const contextEms = width / 26 * (contextLines === 1 ? 1 : 2 * LINE_FILL);
  const contextStyle: Style = { fontSize: 26, lineHeight: 1.5, color: COLOR.context };
  return (
    <div style={column({ gap: 16 })}>
      {excerpt.before ? <div style={{ ...contextStyle, display: 'flex' }}>{clampStart(excerpt.before, contextEms)}</div> : null}
      <MarkedPassage text={excerpt.selected} width={width} />
      {excerpt.after ? <div style={lines(contextLines, contextStyle)}>{excerpt.after}</div> : null}
    </div>
  );
}

function ExcerptCard({ card, context }: { card: Extract<OgCard, { kind: 'excerpt' }>; context: CardContext }) {
  const name = verticalName(card.name, { large: 84, small: 60 });
  const nameWidth = name ? 36 + verticalTitleWidth(name) : 0;
  const pictureWidth = card.picture ? EXCERPT_PICTURE_WIDTH : 0;
  const width = WIDTH - pictureWidth - nameWidth - 88;
  const facts = [...(name ? [] : [card.name]), ...card.facts].join(' · ');
  return (
    <Frame>
      {card.picture ? <Picture bytes={context.picture} width={EXCERPT_PICTURE_WIDTH} position="62% 50%" /> : null}
      {name ? <div style={row({ margin: '0 0 0 36px', flexShrink: 0 })}><VerticalTitle name={name} top={54} /></div> : null}
      <div style={column({ width: width + 88, height: HEIGHT, justifyContent: 'space-between', padding: '58px 56px 40px 32px' })}>
        <div style={lines(1, { fontSize: 30, lineHeight: 1.3, color: COLOR.muted })}>{facts}</div>
        <ExcerptPassage excerpt={card.excerpt} width={width} />
        <div
          style={row({
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 32,
            paddingTop: 24,
            borderTop: `1px solid ${COLOR.rule}`,
          })}
        >
          <div style={lines(2, { flex: 1, fontSize: 32, lineHeight: 1.4 })}>
            {card.message ? context.t('message', { text: card.message }) : ''}
          </div>
          <Brand site="wiki" context={context} />
        </div>
      </div>
    </Frame>
  );
}

const BADGE = {
  mod: { text: 'MOD', style: { backgroundColor: '#262626', color: '#e5e5e5' } },
  dlc: { text: 'DLC', style: { backgroundColor: COLOR.gold, color: '#15110a' } },
} as const;
const WORK_PANEL_WIDTH = 420;
const LANDSCAPE_PANEL_WIDTH = 560;

/** An upright cover fills the height at its own ratio; a landscape one is shown whole on a panel. */
function WorkPicture({ picture, context }: { picture: OgPicture | null; context: CardContext }) {
  if (!picture) return <Emblem size={300} width={WORK_PANEL_WIDTH} logo={context.logo} />;
  return <Picture bytes={context.picture} width={workPictureWidth(picture)} fit={picture.width <= picture.height ? 'cover' : 'contain'} />;
}

function workPictureWidth(picture: OgPicture | null): number {
  if (!picture) return WORK_PANEL_WIDTH;
  return picture.width <= picture.height
    ? Math.round(HEIGHT * picture.width / picture.height)
    : LANDSCAPE_PANEL_WIDTH;
}

const WORK_TITLE_STEPS = [96, 72, 56] as const;
/** The height the title and the words share between the badge row above and the publisher below. */
const WORK_TEXT_HEIGHT = 280;

function WorkCard({ card, context }: { card: Extract<OgCard, { kind: 'work' }>; context: CardContext }) {
  const width = WIDTH - workPictureWidth(card.picture) - 112;
  const { size, lineCount } = titleFit(card.title, width, WORK_TITLE_STEPS, 2);
  const wordLines = Math.max(1, Math.min(3, Math.floor((WORK_TEXT_HEIGHT - size * 1.18 * lineCount) / 51)));
  const { words, badge } = card;
  return (
    <Frame>
      <div style={column({ width: width + 112, height: HEIGHT, justifyContent: 'space-between', padding: '44px 48px 52px 64px' })}>
        <Brand site={card.brand} context={context} />
        <div style={column({ gap: 22 })}>
          <div style={row({ alignItems: 'center', gap: 18 })}>
            {badge ? (
              <div style={row({ alignItems: 'center', height: 50, padding: '0 22px', borderRadius: 999, fontSize: 28, fontWeight: 700, lineHeight: 1, ...BADGE[badge].style })}>
                {BADGE[badge].text}
              </div>
            ) : null}
            {card.facts.length > 0
              ? <div style={lines(1, { fontSize: 30, lineHeight: 1.3, color: COLOR.muted })}>{card.facts.join(' · ')}</div>
              : null}
          </div>
          <Title text={card.title} width={width} steps={WORK_TITLE_STEPS} maxLines={2} lineHeight={1.18} />
          {words ? (
            <div style={lines(wordLines, { fontSize: 34, lineHeight: 1.5, color: words.kind === 'message' ? COLOR.text : COLOR.muted })}>
              {words.kind === 'message' ? context.t('message', { text: words.text }) : words.text}
            </div>
          ) : null}
        </div>
        {card.publisher ? (
          <div style={row({ alignItems: 'center', gap: 16 })}>
            <div style={row({ width: 52, height: 52, flexShrink: 0, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: '#d9c08a', color: '#15110a', fontSize: 26, fontWeight: 700, lineHeight: 1 })}>
              {graphemesOf(card.publisher)[0]?.toUpperCase()}
            </div>
            <div style={lines(1, { flex: 1, fontSize: 32, lineHeight: 1.2 })}>{card.publisher}</div>
          </div>
        ) : <div style={row({ height: 0 })} />}
      </div>
      <WorkPicture picture={card.picture} context={context} />
    </Frame>
  );
}

function ExpiredCard({ context }: { context: CardContext }) {
  return (
    <Frame>
      <div style={column({ flex: 1, justifyContent: 'space-between', padding: '150px 0 48px 64px' })}>
        <div style={column({ gap: 24 })}>
          <div style={row({ fontFamily: SERIF, fontSize: context.locale === 'zh' ? 104 : 84, fontWeight: 700, lineHeight: 1.15 })}>{context.t('shareExpired')}</div>
          <div style={row({ fontSize: 32, lineHeight: 1.5, color: COLOR.muted })}>{context.t('expiredContinue')}</div>
        </div>
        <Brand site="wiki" context={context} />
      </div>
      <div style={row({ width: 500, height: HEIGHT, alignItems: 'center', justifyContent: 'center' })}>
        <img src={context.logo} alt="" width={440} height={440} />
      </div>
    </Frame>
  );
}

const SITE_TEXT = {
  wiki: { introduction: 'wikiIntroduction', title: { en: 96, zh: 104 }, body: { en: 32, zh: 36 }, artWidth: 576 },
  workshop: { introduction: 'workshopIntroduction', title: { en: 88, zh: 104 }, body: { en: 34, zh: 36 }, artWidth: 608 },
} as const;

function FallingNames() {
  return (
    <div style={row({ width: SITE_TEXT.wiki.artWidth, height: HEIGHT, gap: 24, overflow: 'hidden' })}>
      {WIKI_SITE_COLUMNS.map(({ top, color, names }) => (
        <div key={top} style={column({ width: 48, flexShrink: 0, gap: 46, marginTop: top, alignItems: 'center', color })}>
          {names.map((name) => <UprightText key={name} text={name} fontSize={46} advance={46} />)}
        </div>
      ))}
    </div>
  );
}

function FallingCovers() {
  return (
    <div style={row({ width: SITE_TEXT.workshop.artWidth, height: HEIGHT, gap: 16, overflow: 'hidden' })}>
      {WORKSHOP_SITE_COLUMNS.map(({ top, covers }) => (
        <div key={top} style={column({ width: 192, flexShrink: 0, gap: 16, marginTop: top })}>
          {covers.map(({ height, background, viewBox, art }) => (
            <img
              key={art}
              src={`data:image/svg+xml;utf8,${encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="${height}" viewBox="${viewBox}" preserveAspectRatio="xMidYMax slice">${art}</svg>`,
              )}`}
              alt=""
              width={192}
              height={height}
              style={{ flexShrink: 0, borderRadius: 14, backgroundColor: background }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function SiteCard({ site, context: { t, locale, logo } }: { site: SiteSubject['site']; context: CardContext }) {
  const text = SITE_TEXT[site];
  return (
    <Frame>
      <div style={column({ width: WIDTH - text.artWidth, height: HEIGHT, justifyContent: 'center', padding: '0 40px 0 64px' })}>
        <img src={logo} alt="" width={150} height={150} style={{ marginLeft: -14 }} />
        <div style={column({ marginTop: 20, fontFamily: SERIF, fontSize: text.title[locale], fontWeight: 700, lineHeight: 1.12 })}>
          <span>{t('siteName')}</span>
          <span style={{ color: COLOR.gold }}>{t(site)}</span>
        </div>
        <div style={{ display: 'block', marginTop: 28, textWrap: 'balance', fontSize: text.body[locale], lineHeight: 1.45, color: COLOR.muted }}>{t(text.introduction)}</div>
      </div>
      {site === 'wiki' ? <FallingNames /> : <FallingCovers />}
    </Frame>
  );
}

/** The element tree of a card in one language, for the image renderer. */
export function ogCardElement(card: OgCard, locale: Locale, images: OgCardImages): React.ReactElement {
  const context: CardContext = {
    t: (key, parameters) => translate(ogMessages, locale, key, parameters),
    locale,
    ...images,
  };
  switch (card.kind) {
    case 'site':
      return <SiteCard site={card.site} context={context} />;
    case 'expired':
      return <ExpiredCard context={context} />;
    case 'character':
      return <CharacterCard card={card} context={context} />;
    case 'excerpt':
      return <ExcerptCard card={card} context={context} />;
    case 'work':
      return <WorkCard card={card} context={context} />;
  }
}

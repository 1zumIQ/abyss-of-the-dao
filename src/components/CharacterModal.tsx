import { type CSSProperties, type ReactNode, type SyntheticEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { displayRealmLabel } from '../domain/character';
import type { CharacterRecord, ImageVersion } from '../domain/character';
import ReactMarkdown, { type Components, defaultUrlTransform } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import type { Plugin, PluggableList } from 'unified';
import type { Root, Text, PhrasingContent } from 'mdast';
import { visit, SKIP } from 'unist-util-visit';

interface CharacterModalProps {
  character: CharacterRecord;
  allCharacters: CharacterRecord[];
  imageVersion: ImageVersion;
  onClose: () => void;
}

function imageFor(character: CharacterRecord, version: ImageVersion): string {
  return character.images[version] || character.images[version === 'v50' ? 'v49' : 'v50'];
}

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const DEFAULT_MODAL_MEDIA_ASPECT = 0.667;
const MIN_MODAL_MEDIA_ASPECT = 0.62;
const MAX_MODAL_MEDIA_ASPECT = 0.78;

type ModalMediaStyle = CSSProperties & {
  '--modal-media-aspect': string;
};

function clampModalMediaAspect(width: number, height: number): number {
  if (width <= 0 || height <= 0) return DEFAULT_MODAL_MEDIA_ASPECT;
  return Math.min(MAX_MODAL_MEDIA_ASPECT, Math.max(MIN_MODAL_MEDIA_ASPECT, width / height));
}

function formatModalMediaAspect(aspect: number): string {
  return aspect.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

// --- Character name linking via remark plugin ---

const CHARACTER_LINK_PROTOCOL = 'character://';

/** Build a regex that matches any character name in the given set, longest first. */
function buildNamePattern(names: string[]): RegExp | null {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return null;
  const sorted = unique.sort((a, b) => b.length - a.length);
  const escaped = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(${escaped.join('|')})`, 'g');
}

/** Allow character: protocol links through, sanitize everything else. */
function characterUrlTransform(url: string): string {
  return url.startsWith(CHARACTER_LINK_PROTOCOL) ? url : defaultUrlTransform(url);
}

/**
 * Remark plugin: converts character names found in text nodes into links
 * with a `character:` protocol so they can be intercepted by a custom
 * react-markdown link component.
 */
function remarkCharacterLinks(namePattern: RegExp, excludeNames: ReadonlySet<string>): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    visit(tree, 'text', (node: Text, index, parent) => {
      if (!parent || index == null) return;
      const text = node.value;
      namePattern.lastIndex = 0;
      const parts: PhrasingContent[] = [];
      let lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = namePattern.exec(text)) !== null) {
        const name = match[1];
        // Don't link the current character's own name or aliases
        if (excludeNames.has(name)) continue;
        const start = match.index;
        if (start > lastIndex) {
          parts.push({ type: 'text', value: text.slice(lastIndex, start) });
        }
        parts.push({
          type: 'link',
          url: `${CHARACTER_LINK_PROTOCOL}${name}`,
          children: [{ type: 'text', value: name }],
        });
        lastIndex = start + name.length;
      }

      if (parts.length === 0) return;
      if (lastIndex < text.length) {
        parts.push({ type: 'text', value: text.slice(lastIndex) });
      }
      parent.children.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
}

export function CharacterModal({ character: initialCharacter, allCharacters, imageVersion, onClose }: CharacterModalProps) {
  const [history, setHistory] = useState<CharacterRecord[]>([initialCharacter]);
  const character = history[history.length - 1];
  const canGoBack = history.length > 1;

  // Reset history when the externally-selected character changes
  useEffect(() => {
    setHistory([initialCharacter]);
  }, [initialCharacter]);

  const characterMap = useMemo(() => {
    const map = new Map<string, CharacterRecord>();
    for (const c of allCharacters) {
      map.set(c.name, c);
      for (const alias of c.aliases) {
        if (!map.has(alias)) map.set(alias, c);
      }
    }
    return map;
  }, [allCharacters]);

  /** All matchable names: primary names + aliases from every character. */
  const allMatchableNames = useMemo(() => {
    const names: string[] = [];
    for (const c of allCharacters) {
      names.push(c.name);
      for (const alias of c.aliases) {
        if (alias) names.push(alias);
      }
    }
    return names;
  }, [allCharacters]);

  /** Names to exclude from linking (current character's name + aliases). */
  const currentExcludeNames = useMemo(
    () => new Set([character.name, ...character.aliases.filter(Boolean)]),
    [character],
  );

  const navigateTo = useCallback(
    (name: string) => {
      const target = characterMap.get(name);
      if (target && target.name !== character.name) {
        setHistory((prev) => [...prev, target]);
      }
    },
    [character.name, characterMap],
  );

  const goBack = useCallback(() => {
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const image = imageFor(character, imageVersion);
  const [imageFailed, setImageFailed] = useState(false);
  const [mediaAspect, setMediaAspect] = useState(DEFAULT_MODAL_MEDIA_ASPECT);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setImageFailed(false);
    setMediaAspect(DEFAULT_MODAL_MEDIA_ASPECT);
    // Scroll content to top when navigating to a new character
    contentRef.current?.scrollTo(0, 0);
  }, [character.name, image]);

  useEffect(() => {
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scrollY = window.scrollY;
    const previousBodyStyle = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };
    closeButtonRef.current?.focus();
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';

    function focusableElements() {
      return Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).filter((element) => element.tabIndex >= 0);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousBodyStyle.overflow;
      document.body.style.position = previousBodyStyle.position;
      document.body.style.top = previousBodyStyle.top;
      document.body.style.width = previousBodyStyle.width;
      if (scrollY > 0) window.scrollTo(0, scrollY);
      priorFocusRef.current?.focus();
    };
  }, [onClose]);

  function handleImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    setMediaAspect(clampModalMediaAspect(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight));
  }

  function handleImageError() {
    setImageFailed(true);
    setMediaAspect(DEFAULT_MODAL_MEDIA_ASPECT);
  }

  const mediaStyle: ModalMediaStyle = {
    '--modal-media-aspect': formatModalMediaAspect(mediaAspect),
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={dialogRef} className="character-modal" role="dialog" aria-modal="true" aria-label={character.name} onMouseDown={(event) => event.stopPropagation()}>
        {canGoBack && (
          <Button type="button" variant="ghost" size="icon" className="icon-button modal-back" aria-label="返回上一角色" onClick={goBack}>
            <ArrowLeft aria-hidden="true" />
          </Button>
        )}
        <Button ref={closeButtonRef} type="button" variant="ghost" size="icon" className="icon-button modal-close" aria-label="关闭详情" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
        <div className="modal-media" style={mediaStyle}>
          {image && !imageFailed ? (
            <>
              <div className="media-blur-bg" style={{ backgroundImage: `url(${image})` }} />
              <img src={image} alt={character.name} onLoad={handleImageLoad} onError={handleImageError} />
            </>
          ) : (
            <div className="text-avatar large">{character.name.slice(0, 2)}</div>
          )}
        </div>
        <div ref={contentRef} className="modal-content">
          <h2>{character.name}</h2>
          <InfoGrid character={character} />
          <MarkdownSection value={character.rawText} characterNames={allMatchableNames} excludeNames={currentExcludeNames} onNavigate={navigateTo} />
        </div>
      </section>
    </div>
  );
}

function InfoGrid({ character }: { character: CharacterRecord }) {
  const rows = [
    ['别名', character.aliases.join('、') || '未载'],
    ['性别', character.gender],
    ['世界', character.world],
    ['宗门/势力', character.affiliation || '未载'],
    ['境界', displayRealmLabel(character.realm, character.realmTier)],
    ['启用状态', character.enabled ? '启用' : '未启用'],
  ];

  return (
    <dl className="info-grid">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface MarkdownSectionProps {
  value: string;
  characterNames: string[];
  excludeNames: ReadonlySet<string>;
  onNavigate: (name: string) => void;
}

/**
 * Strip leading whitespace from each line so that YAML-style indented content
 * (e.g. `    - list item`) is parsed as proper Markdown instead of code blocks.
 */
function normalizeMarkdown(text: string): string {
  return text.replace(/^[ \t]+/gm, '');
}

function MarkdownSection({ value, characterNames, excludeNames, onNavigate }: MarkdownSectionProps) {
  if (!value) return null;

  const normalized = useMemo(() => normalizeMarkdown(value), [value]);
  const namePattern = useMemo(() => buildNamePattern(characterNames), [characterNames]);
  const remarkPlugins = useMemo(() => {
    const plugins: PluggableList = [remarkBreaks];
    if (namePattern) {
      plugins.push(remarkCharacterLinks(namePattern, excludeNames));
    }
    return plugins;
  }, [namePattern, excludeNames]);

  const components = useMemo<Components>(
    () => ({
      h1: 'h4',
      h2: 'h4',
      h3: 'h4',
      h4: 'h4',
      h5: 'h4',
      h6: 'h4',
      a: ({ href, children }: { href?: string; children?: ReactNode }) => {
        if (href?.startsWith(CHARACTER_LINK_PROTOCOL)) {
          const name = decodeURIComponent(href.slice(CHARACTER_LINK_PROTOCOL.length));
          return (
            <a
              className="character-link"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(name);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onNavigate(name);
                }
              }}
            >
              {children}
            </a>
          );
        }
        return <a href={href}>{children}</a>;
      },
    }),
    [onNavigate],
  );

  return (
    <section className="markdown-section">
      <div className="markdown-body">
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          components={components}
          urlTransform={characterUrlTransform}
        >
          {normalized}
        </ReactMarkdown>
      </div>
    </section>
  );
}

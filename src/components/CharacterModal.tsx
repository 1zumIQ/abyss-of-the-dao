import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { displayRealmLabel } from '../domain/character';
import type { CharacterRecord, ImageVersion } from '../domain/character';

interface CharacterModalProps {
  character: CharacterRecord;
  imageVersion: ImageVersion;
  onClose: () => void;
}

function imageFor(character: CharacterRecord, version: ImageVersion): string {
  return character.images[version] || character.images[version === 'v50' ? 'v49' : 'v50'];
}

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function CharacterModal({ character, imageVersion, onClose }: CharacterModalProps) {
  const image = imageFor(character, imageVersion);
  const [imageFailed, setImageFailed] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setImageFailed(false);
  }, [character.name, image]);

  useEffect(() => {
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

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
      priorFocusRef.current?.focus();
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={dialogRef} className="character-modal" role="dialog" aria-modal="true" aria-label={character.name} onMouseDown={(event) => event.stopPropagation()}>
        <Button ref={closeButtonRef} type="button" variant="ghost" size="icon" className="icon-button modal-close" aria-label="关闭详情" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
        <div className="modal-media">{image && !imageFailed ? <img src={image} alt={character.name} onError={() => setImageFailed(true)} /> : <div className="text-avatar large">{character.name.slice(0, 2)}</div>}</div>
        <div className="modal-content">
          <h2>{character.name}</h2>
          <InfoGrid character={character} />
          <MarkdownSection value={character.rawText} />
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

type MarkdownBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: string[] };

function MarkdownSection({ value }: { value: string }) {
  if (!value) return null;
  return (
    <section className="markdown-section">
      <h3>原始设定</h3>
      <div className="markdown-body">{parseMarkdownBlocks(value).map(renderMarkdownBlock)}</div>
    </section>
  );
}

function parseMarkdownBlocks(value: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let paragraphLines: string[] = [];
  let listBlock: Extract<MarkdownBlock, { type: 'list' }> | null = null;

  function flushParagraph() {
    if (paragraphLines.length === 0) return;
    blocks.push({ type: 'paragraph', lines: paragraphLines });
    paragraphLines = [];
  }

  function flushList() {
    if (!listBlock) return;
    blocks.push(listBlock);
    listBlock = null;
  }

  for (const rawLine of value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s*(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'heading', text: heading[2].trim() });
      continue;
    }

    const bullet = trimmed.match(/^[-*·]\s*(.+)$/);
    const ordered = trimmed.match(/^\d+[.、]\s*(.+)$/);
    if (bullet || ordered) {
      flushParagraph();
      const nextOrdered = Boolean(ordered);
      if (listBlock && listBlock.ordered !== nextOrdered) flushList();
      listBlock ??= { type: 'list', ordered: nextOrdered, items: [] };
      listBlock.items.push((bullet?.[1] ?? ordered?.[1] ?? '').trim());
      continue;
    }

    flushList();
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  flushList();
  return blocks;
}

function renderMarkdownBlock(block: MarkdownBlock, index: number) {
  const keyPrefix = `md-${index}`;

  if (block.type === 'heading') {
    return <h4 key={keyPrefix}>{renderInlineMarkdown(block.text, keyPrefix)}</h4>;
  }

  if (block.type === 'list') {
    const ListTag = block.ordered ? 'ol' : 'ul';
    return (
      <ListTag key={keyPrefix}>
        {block.items.map((item, itemIndex) => (
          <li key={`${keyPrefix}-${itemIndex}`}>{renderInlineMarkdown(item, `${keyPrefix}-${itemIndex}`)}</li>
        ))}
      </ListTag>
    );
  }

  return (
    <p key={keyPrefix}>
      {block.lines.map((line, lineIndex) => (
        <Fragment key={`${keyPrefix}-${lineIndex}`}>
          {lineIndex > 0 ? <br /> : null}
          {renderInlineMarkdown(line, `${keyPrefix}-${lineIndex}`)}
        </Fragment>
      ))}
    </p>
  );
}

function renderInlineMarkdown(value: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(value))) {
    if (match.index > lastIndex) nodes.push(value.slice(lastIndex, match.index));
    nodes.push(<strong key={`${keyPrefix}-strong-${match.index}`}>{match[1]}</strong>);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < value.length) nodes.push(value.slice(lastIndex));
  return nodes;
}

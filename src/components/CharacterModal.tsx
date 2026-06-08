import { type CSSProperties, type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { displayRealmLabel } from '../domain/character';
import type { CharacterRecord, ImageVersion } from '../domain/character';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
interface CharacterModalProps {
  character: CharacterRecord;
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

export function CharacterModal({ character, imageVersion, onClose }: CharacterModalProps) {
  const image = imageFor(character, imageVersion);
  const [imageFailed, setImageFailed] = useState(false);
  const [mediaAspect, setMediaAspect] = useState(DEFAULT_MODAL_MEDIA_ASPECT);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setImageFailed(false);
    setMediaAspect(DEFAULT_MODAL_MEDIA_ASPECT);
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

function MarkdownSection({ value }: { value: string }) {
  if (!value) return null;
  return (
    <section className="markdown-section">
      <div className="markdown-body">
        <ReactMarkdown
          remarkPlugins={[remarkBreaks]}
          components={{
            h1: 'h4',
            h2: 'h4',
            h3: 'h4',
            h4: 'h4',
            h5: 'h4',
            h6: 'h4'
          }}
        >
          {value}
        </ReactMarkdown>
      </div>
    </section>
  );
}

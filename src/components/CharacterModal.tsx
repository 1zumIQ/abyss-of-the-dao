import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
          <TextSection title="外貌" value={character.appearance} />
          <TextSection title="性格" value={character.personality} />
          <TextSection title="功法/能力" value={character.ability} />
          <TextSection title="事迹" value={character.deeds} />
          <details className="raw-section" open>
            <summary>原始设定</summary>
            <pre>{character.rawText}</pre>
          </details>
        </div>
      </section>
    </div>
  );
}

function InfoGrid({ character }: { character: CharacterRecord }) {
  const rows = [
    ['别名', character.aliases.join('、')],
    ['性别', character.gender],
    ['世界', character.world],
    ['身份', character.identity],
    ['职位', character.position],
    ['种族', character.race],
    ['境界', character.realm || character.realmTier],
    ['启用状态', character.enabled ? '启用' : '未启用'],
  ].filter(([, value]) => value);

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

function TextSection({ title, value }: { title: string; value: string }) {
  if (!value) return null;
  return (
    <section className="text-section">
      <h3>{title}</h3>
      <p>{value}</p>
    </section>
  );
}

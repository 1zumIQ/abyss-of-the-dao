import { useEffect, useRef } from 'react';
import { Image, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { VERSION_LABELS, type VersionKey } from '../../shared/version';
import { VersionControl } from './FilterPanel';

type ModalStatus =
  | { kind: 'ready' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'unavailable'; message: string };

interface ModalVersionStateProps {
  selectedName: string;
  version: VersionKey;
  status: ModalStatus;
  onVersionChange: (value: VersionKey) => void;
  onClose: () => void;
}

export function ModalVersionState({
  selectedName,
  version,
  status,
  onVersionChange,
  onClose,
}: ModalVersionStateProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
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

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousBodyStyle.overflow;
      document.body.style.position = previousBodyStyle.position;
      document.body.style.top = previousBodyStyle.top;
      document.body.style.width = previousBodyStyle.width;
      if (scrollY > 0) window.scrollTo(0, scrollY);
    };
  }, [onClose]);

  const message = status.kind === 'loading'
    ? `正在读取 ${VERSION_LABELS[version]} 版本...`
    : status.kind === 'ready'
      ? ''
      : status.message;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div className="modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="character-modal character-modal-state is-fg-card"
          role="dialog"
          aria-modal="true"
          aria-label={selectedName}
          tabIndex={0}
        >
          <div className="modal-content modal-content-state">
            <div className="modal-summary">
              <div className="modal-header">
                <div className="modal-title-stack">
                  <h2>{selectedName}</h2>
                  <div className="modal-version-row">
                    <span className="modal-version-tag">{VERSION_LABELS[version]}</span>
                    <VersionControl version={version} onVersionChange={onVersionChange} label="详情版本" />
                  </div>
                </div>
                <div className="modal-header-actions">
                  <Button ref={closeButtonRef} type="button" variant="ghost" size="icon" className="icon-button modal-close" aria-label="关闭详情" onClick={onClose}>
                    <X aria-hidden="true" className="size-5" />
                  </Button>
                </div>
              </div>
              <section className="modal-state" role="status" data-tone={status.kind === 'error' ? 'danger' : 'muted'}>
                <Image aria-hidden="true" />
                <p>{message}</p>
              </section>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

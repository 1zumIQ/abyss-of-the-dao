import {
  isApplauseEmbedMessage,
  type ApplauseEmbedMessage,
  type ApplauseEmbedState,
} from './applause-embed-messages';
import {
  findAccessibleParentTavernWindow,
  injectWindowModule,
} from './daoyuan-term-widget-loader-helpers';

export const DAOYUAN_APPLAUSE_TAG = 'daoyuan-applause';

const DEFAULT_APP_ORIGIN = 'https://daoyuan.mayuworld.com';
const DEFAULT_VERSION = 'v52';
const SANDBOX_TOKENS = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-storage-access-by-user-activation',
].join(' ');

type ApplauseElementDetail = {
  appOrigin?: string;
  characterId?: string;
  message?: string;
  overlayOpen?: boolean;
  version?: string;
};

type FrameRegistration = {
  appOrigin: string;
  element: HTMLElement & { receiveFrameMessage(message: ApplauseEmbedMessage): void };
  iframe: HTMLIFrameElement;
  instanceId: string;
};

const frameRegistrations = new Set<FrameRegistration>();
let isListeningForMessages = false;

export function registerDaoyuanApplauseElement(): void {
  if (
    typeof HTMLElement === 'undefined'
    || typeof customElements === 'undefined'
    || customElements.get(DAOYUAN_APPLAUSE_TAG)
  ) return;

  class DaoyuanApplauseElement extends HTMLElement {
    static get observedAttributes(): string[] {
      return ['app-origin', 'character-id', 'version'];
    }

    private configKey?: string;
    private iframe?: HTMLIFrameElement;
    private removeFrameRegistration?: () => void;

    constructor() {
      super();
      const shadowRoot = this.attachShadow({ mode: 'open' });
      shadowRoot.innerHTML = `<style>
        :host {
          display: inline-grid;
          position: relative !important;
          vertical-align: middle;
        }

        :host([hidden]) {
          display: none;
        }

        .c-daoyuan-applause__surface {
          block-size: 100%;
          inline-size: 100%;
          position: relative;
        }

        .c-daoyuan-applause__visual {
          align-items: inherit;
          display: inherit;
          justify-content: inherit;
          pointer-events: none;
          position: relative;
          z-index: 1;
        }

        .c-daoyuan-applause__frame {
          background: transparent;
          block-size: 100%;
          border: 0;
          display: block;
          inline-size: 100%;
          inset: 0;
          opacity: 0;
          position: absolute;
        }

        :host([data-overlay-open]) {
          block-size: 100dvh !important;
          display: block !important;
          inline-size: 100vw !important;
          inset: 0 !important;
          margin: 0 !important;
          position: fixed !important;
          transform: none !important;
          z-index: 2147483000 !important;
        }

        :host([data-overlay-open]) .c-daoyuan-applause__visual {
          visibility: hidden;
        }

        :host([data-overlay-open]) .c-daoyuan-applause__frame {
          opacity: 1;
          position: fixed;
        }
      </style>
      <span class="c-daoyuan-applause__surface" part="surface">
        <span class="c-daoyuan-applause__visual" part="visual" aria-hidden="true"><slot>点赞</slot></span>
      </span>`;
    }

    connectedCallback(): void {
      this.setAttribute('data-daoyuan-term-ignore', '');
      this.render();
    }

    disconnectedCallback(): void {
      this.disposeFrame();
    }

    attributeChangedCallback(): void {
      if (this.isConnected) this.render();
    }

    receiveFrameMessage(message: ApplauseEmbedMessage): void {
      const detail = this.createDetail();

      switch (message.type) {
        case 'state':
          this.applyState(message.payload);
          this.dispatch('daoyuan-applause-state-change', {
            ...detail,
            ...message.payload,
          });
          return;
        case 'action':
          this.dispatch('daoyuan-applause-action', {
            ...detail,
            ...message.payload,
          });
          return;
        case 'overlay':
          this.toggleAttribute('data-overlay-open', message.payload.open);
          this.dispatch('daoyuan-applause-overlay-change', {
            ...detail,
            overlayOpen: message.payload.open,
          });
          return;
        case 'error':
          this.fail(message.payload.message);
          return;
        case 'ready':
          this.dataset.state = 'ready';
          this.dispatch('daoyuan-applause-ready', detail);
      }
    }

    private render(): void {
      const config = resolveConfig(this);
      const nextConfigKey = config.characterId
        ? `${config.appOrigin}|${config.version}|${config.characterId}`
        : undefined;
      if (nextConfigKey && nextConfigKey === this.configKey && this.iframe) return;

      this.disposeFrame();
      this.resetRuntimeState();
      if (!config.characterId) {
        this.fail('缺少 character-id');
        return;
      }

      const shadowRoot = this.shadowRoot;
      if (!shadowRoot) return;

      this.dataset.state = 'loading';
      this.configKey = nextConfigKey;
      const iframe = document.createElement('iframe');
      const instanceId = createInstanceId();
      const source = new URL(`/embed/applause/${config.version}`, config.appOrigin);
      source.searchParams.set('characterId', config.characterId);
      source.searchParams.set('instanceId', instanceId);
      if (isHttpOrigin(window.location.origin)) {
        source.searchParams.set('parentOrigin', window.location.origin);
      }

      iframe.className = 'c-daoyuan-applause__frame';
      iframe.setAttribute('part', 'frame');
      iframe.title = this.getAttribute('aria-label')?.trim() || 'DaoYuan 点赞';
      iframe.loading = 'lazy';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.setAttribute('sandbox', SANDBOX_TOKENS);
      iframe.allow = 'storage-access';
      iframe.src = source.href;
      iframe.addEventListener('error', () => this.fail('点赞控件加载失败'), { once: true });

      this.iframe = iframe;
      shadowRoot.append(iframe);
      this.removeFrameRegistration = registerFrame({
        appOrigin: config.appOrigin,
        element: this,
        iframe,
        instanceId,
      });
    }

    private applyState(state: ApplauseEmbedState): void {
      this.dataset.displayState = state.displayState;
      this.dataset.holdState = state.holdState;
      this.dataset.countText = state.countText;
      setOptionalDatasetValue(this, 'count', state.count);
      this.toggleAttribute('data-busy', state.busy);
      this.toggleAttribute('data-disabled', state.disabled);
    }

    private createDetail(): ApplauseElementDetail {
      return {
        appOrigin: resolveConfig(this).appOrigin,
        characterId: this.getAttribute('character-id') ?? undefined,
        version: this.getAttribute('version') ?? DEFAULT_VERSION,
      };
    }

    private dispatch(type: string, detail: Record<string, unknown>): void {
      this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
    }

    private fail(message: string): void {
      this.dataset.state = 'error';
      this.dataset.error = message;
      this.removeAttribute('data-overlay-open');
      this.dispatch('daoyuan-applause-error', {
        ...this.createDetail(),
        message,
      });
    }

    private resetRuntimeState(): void {
      for (const key of ['busy', 'count', 'countText', 'disabled', 'displayState', 'error', 'holdState']) {
        delete this.dataset[key];
      }
      this.removeAttribute('data-overlay-open');
    }

    private disposeFrame(): void {
      this.removeFrameRegistration?.();
      this.removeFrameRegistration = undefined;
      this.iframe?.remove();
      this.iframe = undefined;
      this.configKey = undefined;
    }
  }

  customElements.define(DAOYUAN_APPLAUSE_TAG, DaoyuanApplauseElement);
}

function registerFrame(registration: FrameRegistration): () => void {
  frameRegistrations.add(registration);
  if (!isListeningForMessages) {
    window.addEventListener('message', handleWindowMessage);
    isListeningForMessages = true;
  }
  return () => {
    frameRegistrations.delete(registration);
    if (frameRegistrations.size > 0 || !isListeningForMessages) return;
    window.removeEventListener('message', handleWindowMessage);
    isListeningForMessages = false;
  };
}

function handleWindowMessage(event: MessageEvent<unknown>): void {
  if (!isApplauseEmbedMessage(event.data)) return;
  for (const registration of frameRegistrations) {
    if (
      event.origin === registration.appOrigin
      && event.source === registration.iframe.contentWindow
      && event.data.instanceId === registration.instanceId
    ) {
      registration.element.receiveFrameMessage(event.data);
      return;
    }
  }
}

function resolveConfig(element: HTMLElement): {
  appOrigin: string;
  characterId?: string;
  version: string;
} {
  const appOrigin = normalizeOrigin(
    element.getAttribute('app-origin')
      ?? findScriptAppOrigin()
      ?? DEFAULT_APP_ORIGIN,
  ) ?? DEFAULT_APP_ORIGIN;
  const characterId = element.getAttribute('character-id')?.trim() || undefined;
  const versionValue = element.getAttribute('version')?.trim().toLowerCase();
  const version = /^v(?:49|50|51|52)$/.test(versionValue ?? '')
    ? versionValue ?? DEFAULT_VERSION
    : DEFAULT_VERSION;

  return {
    appOrigin,
    characterId: /^\d+$/.test(characterId ?? '') ? characterId : undefined,
    version,
  };
}

function findScriptAppOrigin(): string | undefined {
  return document.currentScript?.getAttribute('data-app-origin')
    ?? document.querySelector<HTMLScriptElement>('script[data-daoyuan-applause][data-app-origin]')
      ?.getAttribute('data-app-origin')
    ?? undefined;
}

function normalizeOrigin(value: string): string | undefined {
  try {
    const url = new URL(value);
    return isHttpOrigin(url.href) ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function setOptionalDatasetValue(
  element: HTMLElement,
  key: 'count',
  value: number | undefined,
): void {
  if (value === undefined) delete element.dataset[key];
  else element.dataset[key] = String(value);
}

function createInstanceId(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

async function boot(): Promise<void> {
  const parentWindow = findAccessibleParentTavernWindow(window);
  if (!parentWindow) {
    registerDaoyuanApplauseElement();
    return;
  }

  const appOrigin = findScriptAppOrigin();
  await injectWindowModule(
    parentWindow,
    `import ${JSON.stringify(import.meta.url)};`,
    {
      daoyuanApplause: '',
      ...(appOrigin ? { appOrigin } : {}),
    },
  );
}

void boot();

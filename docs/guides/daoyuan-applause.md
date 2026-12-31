# DaoYuan Applause Web Component

`<daoyuan-applause>` provides a DaoYuan applause button for third-party HTTPS
pages. The host owns visual styling; a shared DaoYuan iframe owns login, quota,
writes and feedback. The complete protocol/security contract belongs to the
[iframe Widget specification](../architecture/applause-iframe-widget-spec.md).

## Installation

Load one trusted script/origin per page. Production:

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
></script>
```

For Preview, replace the example origin with the configured Wiki origin once per document.

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
  data-app-origin="https://preview.example.com"
></script>
```

`data-app-origin` never belongs on component instances. `data-local-mode`
registers components in the current document, useful for srcdoc/nested iframes or
Regex-rendered status bars:

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
  data-local-mode
></script>
```

This changes registration location, not surface ownership. If the document can
access its SillyTavern host, the shared surface moves there for the full viewport
and anchors translate to host coordinates. Otherwise it stays in the current
document and remains constrained by a restricted embedding iframe. Script-level
app origin independently selects the Wiki iframe origin, defaulting to Production.

The public registry maps each currently eligible character's canonical game name
to a permanent positive integer ID. Version 2 returns the map under `data.characters`.
[Public registry](https://daoyuan.mayuworld.com/applause-character-registry.json)

```json
{ "schemaVersion": 2, "data": { "characters": { "林若悠": 2 } } }
```

The v1 registry put `characters` at the top level. Readers that support both
use `payload?.data?.characters ?? payload?.characters`.

Versioned integrations can pin the public mapping and render known IDs
immediately. Fetch the registry only when an unknown name becomes visible.
Share one in-flight request across those lookups and set a timeout. Cache the
mapping only if it is non-empty and every ID is a positive integer.

```html
<daoyuan-applause
  class="c-demo-applause"
  character-id="2"
  version="v52"
  aria-label="Applaud this character"
>
  <span class="c-demo-applause__icon" aria-hidden="true">👏</span>
  <span class="c-demo-applause__label">Applaud</span>
</daoyuan-applause>
```

Multiple components share one iframe; only one owns input at a time.

## Attributes, slots and styling

| Attribute | Default | Meaning |
| --- | --- | --- |
| `character-id` | Required | Public registry's positive numeric ID |
| `version` | Current default version | Supported version key; invalid values report `invalid-version` |
| `aria-label` | Localized applause label | Accessible name of the native button |
| `disabled` | Absent | Disables this instance, input arbitration and applause gestures |

All direct children project into the native button's default slot. Combine static
icons, text or counters freely without one enclosing span. The empty slot uses
the localized applause label. Never slot interactive buttons, links or form
controls. Supply an accessible aria-label and hide decorative icons. Light-DOM
children use host CSS directly. The only public parts are `surface` (button) and
`visual` (slot wrapper); the shared iframe is outside the style API.

```css
.c-demo-applause {
  display: inline-grid;
  min-block-size: 2.5rem;
  min-inline-size: 7rem;
}

.c-demo-applause::part(surface) {
  align-items: center;
  background: rgba(228, 200, 120, 0.12);
  border: 0.0625rem solid rgba(228, 200, 120, 0.55);
  border-radius: 999rem;
  color: #f8e8aa;
  cursor: pointer;
  display: inline-flex;
  font: inherit;
  inline-size: 100%;
  justify-content: center;
  min-block-size: 100%;
  padding: 0.5rem 0.875rem;
}

.c-demo-applause::part(visual) {
  gap: 0.375rem;
}

.c-demo-applause__icon {
  line-height: 1;
}

.c-demo-applause:focus-within {
  outline: 0.125rem solid rgba(228, 200, 120, 0.78);
  outline-offset: 0.1875rem;
}

.c-demo-applause[data-busy],
.c-demo-applause[data-runtime-blocked] {
  cursor: wait;
  opacity: 0.72;
}

.c-demo-applause[disabled],
.c-demo-applause[data-disabled] {
  cursor: not-allowed;
  opacity: 0.48;
}
```

Readonly state attributes:

| State | Meaning |
| --- | --- |
| `data-state="idle|loading|ready|error"` | Shared runtime lifecycle |
| `data-hold-state="idle|arming|active|complete"` | Current press phase |
| `data-surface="closed|feedback|auth"` | Current iframe UI |
| `data-busy` | This instance is authenticating |
| `data-disabled` | Writes currently unavailable, e.g. quota/auth |
| `data-runtime-blocked` | Another instance owns the shared iframe |

Never mutate state attributes to bypass permission/quota checks.

## Events

Events bubble from the component with `composed: true`:

| Event | Key fields |
| --- | --- |
| `daoyuan-applause-ready` | `appOrigin`, `characterId`, `version` |
| `daoyuan-applause-state-change` | `busy`, `disabled`, `holdState` |
| `daoyuan-applause-action` | `count`, `continuous` |
| `daoyuan-applause-surface-change` | `surface`: `closed`, `feedback`, `auth` |
| `daoyuan-applause-error` | `scope`, `code`, `message`, `retryable`, optional `evidence` |

```js
const applause = document.querySelector('daoyuan-applause');
const retryButton = document.querySelector('[data-applause-retry]');

applause?.addEventListener('daoyuan-applause-action', (event) => {
  console.log('accepted applause:', event.detail.count);
});
applause?.addEventListener('daoyuan-applause-error', (event) => {
  const canRetry = event.detail.scope === 'runtime' && event.detail.retryable;
  if (retryButton) retryButton.hidden = !canRetry;
});
retryButton?.addEventListener('click', () => applause?.retry());
```

Runtime errors may carry an `evidence` object of bounded strings, numbers and
booleans. `ready-timeout` reports `timeoutMs` and `loadEventFired`, whether the
iframe fired `load`. Browsers also fire it for network, CSP and error pages, so
it does not prove the applause page arrived. `protocol-error` reports the undecodable message's
`messageVersion` and `messageType`, and `receivedBeforeReady`.
`unsupported-top-layer` reports `stage` (`install` or `show`). Older runtimes
omit the field. Runtime errors are also written once to the console with
`console.warn`; instance attribute errors stay off the console.

Action errors (`scope: "action"`) describe applause the iframe did not
complete, once per failed write, on the element that applauded, even when the
write settles after its feedback closed. The iframe also shows them to the
user, so hosts need not repeat them. `retryable` says whether pressing again may succeed:

| Code | `retryable` | Meaning |
| --- | --- | --- |
| `applause-failed` | `true` | The applause was rejected and not counted |
| `applause-unconfirmed` | `false` | The response was lost, unreadable or a server error; the applause may already be counted |
| `rate-limited` | `true` | Applause was too fast; wait before pressing again |
| `quota-exhausted` | `false` | The account's or character's daily quota is used up |

Applause pages released before these codes send no action errors; any other
code from an older page is reported with `retryable: true`. Scripts runtimes
released before the field report every action error as retryable.

## Interaction

Short press adds one; a roughly 0.4-second hold starts continuous applause.
Enter/Space are supported. Capture-phase protection keeps parent cards, dragging
and decoration from consuming button input; a genuinely covering independent
overlay still takes priority.

Open feedback uses a transparent full-viewport iframe with the same anchored
short/long-press button. Further presses neither close feedback nor pass through
to the host. Only a new pointerdown outside the anchor or Escape closes the UI.
The transparent iframe follows the host's normal color scheme; host overflow,
transforms, hover animation and ordinary z-index do not resize/crop its viewport.

Authentication is centered inside the iframe. Ordinary browsers use the explicit
Discord action for Storage Access, then a second one that opens Discord in a new
tab. When the official runtime verifies the stable TauriTavern ABI, the first
action asks the top-level host to open the system browser instead. Bounded polling
completes the original partitioned session after return. Neither path replays the
discarded applause.
The relay was released with Wiki V5.2-0726; installed macOS/real iOS acceptance
remains required.

## Requirements and troubleshooting

Use HTTPS (local localhost HTTP is allowed). CSP must allow the CDN script and
chosen Wiki origin's `/embed/applause` iframe. Popover/top layer is required;
unsupported hosts report `unsupported-top-layer` rather than a clipped fixed
iframe. Hosts never read Wiki cookies, grants, session keys or account identities.
Do not forge Tauri capability or forward arbitrary URLs: the official bridge
validates the exact iframe window/origin/bridge ID and server-generated Auth URL.

| Code | Action |
| --- | --- |
| `missing-character-id`, `invalid-character-id` | Correct attributes |
| `invalid-version` | Use a supported key |
| `iframe-load-failed`, `ready-timeout`, `protocol-error` | Check origin/CSP/network, then `retry()` |

Before release, verify one trusted origin; valid IDs; static noninteractive slots;
focus/busy/disabled/blocked visuals; real-host overflow/transform/card overlays;
repeated short/long presses and outside closure while feedback is open; Discord,
Storage Access, the new tab, and recoverable network/CSP failures. Tauri releases also
require macOS/real-iOS browser-open, return-login and reload-session acceptance.

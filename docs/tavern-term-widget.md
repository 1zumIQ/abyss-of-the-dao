# Daoyuan Tavern Term Widget

This widget highlights Daoyuan terms in Tavern-style assistant replies, shows a compact popover, and opens the full Daoyuan detail modal in an iframe.

## Injection Snippet

```js
await import('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js');
```

That single import is the standard JS-Slash-Runner / Tavern Helper integration. The loader auto-installs into the real Tavern page, including when the script runs inside JS-Slash-Runner's hidden iframe.

For local development, import the same path from the local server:

```js
await import('http://127.0.0.1:3000/scripts/prod/latest/daoyuan-term-widget.min.js');
await import('http://localhost:3000/scripts/prod/latest/daoyuan-term-widget.min.js');
```

When loaded from localhost or `127.0.0.1`, the widget uses local term indexes and local embed pages by default.

## Options

- `root`: DOM root to observe. Defaults to `document.body`.
- `version`: Daoyuan data version. Defaults to `v52`.
- `messageSelector`: selector for assistant message containers.
- `indexUrl`: custom term-index URL.
- `origin`: Daoyuan origin. Defaults to the script URL origin.
- `maxMatchesPerRoot`: maximum replacements per scanned message root.
- `debug`: enables concise console warnings.

`autoInstall()` is called by the public loader. `install()` remains available for advanced overrides and resolves to an instance with `uninstall()` for repeated injection or hot reload cleanup.

## Privacy

Term matching runs in the browser. Chat text is not sent to Daoyuan for matching. The widget fetches public term-index JSON and opens Daoyuan embed pages only when the user activates a detail modal.

# Daoyuan Tavern Term Widget

This widget highlights Daoyuan terms in Tavern-style assistant replies, shows a compact popover, and opens the full Daoyuan detail modal in an iframe.

## Injection Snippet

```js
(async () => {
  await import('https://daoyuan.mayuworld.com/widgets/daoyuan-term-widget.js');

  await window.DaoYuanTermWidget.install({
    root: document.body,
    version: 'v52',
    messageSelector: '.mes_text',
  });
})();
```

This async IIFE is safe for classic userscript injection contexts.

## Options

- `root`: DOM root to observe. Defaults to `document.body`.
- `version`: Daoyuan data version. Defaults to `v52`.
- `messageSelector`: selector for assistant message containers.
- `indexUrl`: custom term-index URL.
- `origin`: Daoyuan origin. Defaults to the script URL origin.
- `maxMatchesPerRoot`: maximum replacements per scanned message root.
- `debug`: enables concise console warnings.

`install()` resolves to an instance with `uninstall()` for repeated injection or hot reload cleanup.

## Privacy

Term matching runs in the browser. Chat text is not sent to Daoyuan for matching. The widget fetches public term-index JSON and opens Daoyuan embed pages only when the user activates a detail modal.

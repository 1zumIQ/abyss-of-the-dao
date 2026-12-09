import { getHostThemeObserver, resolveHostTheme } from '@daoyuan/embed/protocol/host-theme';

/** Reuse the same Tavern theme source as the Wiki and Workshop embeds. */
export function connectCharacterCreatorTheme(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};
  let hostDocument = doc;
  try { hostDocument = view.parent.document; }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A cross-origin parent is expected: such a preview follows its own theme.
  catch {}

  if (hostDocument !== doc) {
    const observer = getHostThemeObserver(hostDocument);
    const apply = (theme: string) => { doc.documentElement.dataset.theme = theme; };
    apply(observer.getTheme());
    return observer.subscribe(apply);
  }

  // In a standalone preview, don't feed our output back into the resolver as
  // an explicit host preference. Keep the shell transparent for the same reason.
  const root = doc.documentElement;
  const explicitTheme = root.getAttribute('data-theme');
  const apply = () => {
    if (explicitTheme === null) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', explicitTheme);
    root.dataset.theme = resolveHostTheme(doc);
  };
  apply();
  const media = view.matchMedia?.('(prefers-color-scheme: light)');
  media?.addEventListener('change', apply);
  return () => {
    media?.removeEventListener('change', apply);
    if (explicitTheme === null) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', explicitTheme);
  };
}

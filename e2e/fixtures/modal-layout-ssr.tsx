import { renderToStaticMarkup } from 'react-dom/server.browser';
import { ModalEntryLayout } from '@daoyuan/content/modal/entry';

/** No hydration: known asset dimensions must already reserve the cover on first paint. */
export function renderPendingPortrait(width: number, height: number) {
  return renderToStaticMarkup(
    <ModalEntryLayout
      ariaLabel="Server portrait"
      resetKey="server-portrait"
      onRequestClose={() => undefined}
      summary={<h1>Server portrait</h1>}
      media={{
        label: 'Server portrait', placement: 'side',
        groups: [{ id: 'male', label: 'Portrait', images: [{ url: `https://modal-layout.example/${width}x${height}-1.webp`, width, height }] }],
        renderImage: (request) => (
          <img src={request.image.url} alt={request.alt} width={request.image.width} height={request.image.height} className={request.className} style={request.style} />
        ),
        fallback: null,
      }}
    >
      <p>Server-rendered content is readable on this page.</p>
    </ModalEntryLayout>,
  );
}

import { renderToStaticMarkup } from 'react-dom/server.browser';
import { ModalEntryLayout } from '@daoyuan/catalog/modal/entry';

/** No hydration: known asset dimensions must already reserve the cover on first paint. */
export function renderPendingPortrait(width: number, height: number) {
  return renderToStaticMarkup(
    <ModalEntryLayout
      ariaLabel="服务端画像"
      resetKey="server-portrait"
      onRequestClose={() => undefined}
      summary={<h1>服务端画像</h1>}
      media={{
        label: '服务端画像', placement: 'side',
        groups: [{ id: 'male', label: '画像', images: [{ url: `https://modal-layout.example/${width}x${height}-1.webp`, width, height }] }],
        renderImage: (request) => (
          <img src={request.image.url} alt={request.alt} width={request.image.width} height={request.image.height} className={request.className} style={request.style} />
        ),
        fallback: null,
      }}
    >
      <p>服务端正文可在页面中阅读。</p>
    </ModalEntryLayout>,
  );
}

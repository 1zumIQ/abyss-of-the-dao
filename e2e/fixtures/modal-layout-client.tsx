import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { WorkshopEntryModalContent } from '@daoyuan/registry/ui/client/WorkshopEntryModalContent';
// This isolated browser fixture exercises the owning adapter without a production route or API.
// oxlint-disable-next-line daoyuan-boundaries/path-imports
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';

const params = new URLSearchParams(location.search);
const kind = params.get('kind') ?? 'character';
const name = params.get('name') ?? '霖仙怡';
const image = (width: number, height: number, index: number) => ({
  url: `https://modal-layout.example/${kind === 'missing' ? 'missing' : `${width}x${height}`}-${index}.webp`,
  width, height, theme: 'default', tags: [], comment: name,
});
const document = createWorkshopModalTestDocument();
const asset = workshopModalAssetCodecV4.encode({
  type: 'workshop', ...workshopModalTestIds,
  entryType: kind === 'character' || kind === 'missing' ? 'character' : 'worldbook',
  document: {
    ...document, displayName: name,
    images: kind === 'text' ? [] : kind === 'lore'
      ? [image(1672, 941, 1), image(1672, 941, 2)]
      : params.has('many')
        ? Array.from({ length: 6 }, (_, index) => image(1000, 1500, index + 1))
        : [image(1000, 1500, 1), image(941, params.has('elongated') ? 3000 : 1672, 2)],
    worldbook: {
      ...document.worldbook,
      content: '## 正文起点\n\n这是可阅读的词条内容。\n\n'
        + Array.from({ length: 35 }, (_, index) => `第 ${index + 1} 段：沿山路前行，记录山川和人物的故事。`).join('\n\n'),
    },
  },
});

function Fixture() {
  const [open, setOpen] = useState(true);
  return open ? <WorkshopEntryModalContent
    asset={asset}
    onRequestClose={() => setOpen(false)}
    renderSummaryMeta={params.has('metadata') ? () => (
      <dl aria-label="Character profile">
        <div><dt>Identity</dt><dd>巡行山川、记录各地风土的访客</dd></div>
        <div><dt>Sect</dt><dd>隐于云海深处的问道书院</dd></div>
        <div><dt>History</dt><dd>行过北境雪山与南方海岸，仍在寻找归途</dd></div>
      </dl>
    ) : undefined}
  />
    : <p role="status">Entry closed</p>;
}

createRoot(window.document.getElementById('root')!).render(<Fixture />);

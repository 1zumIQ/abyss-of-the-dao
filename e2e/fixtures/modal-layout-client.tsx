import { createRoot } from 'react-dom/client';
import { forwardRef, useState, type SVGProps } from 'react';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { EmbedFrameHost } from '@daoyuan/modal/embed/ui/frame-host';
import { EmbedModalBridge, postEmbedClose } from '@daoyuan/modal/embed/ui/modal-bridge';
import { WorkshopEntryModalContent } from '@daoyuan/registry/ui/client/WorkshopEntryModalContent';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
// This isolated browser fixture exercises the owning adapter without a production route or API.
// oxlint-disable-next-line daoyuan-boundaries/path-imports
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';

const params = new URLSearchParams(location.search);
const kind = params.get('kind') ?? 'character';
const name = params.get('name') ?? '霖仙怡';
const FixtureIcon = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>((props, ref) => (
  <svg ref={ref} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
    <circle cx="12" cy="12" r="8" />
  </svg>
));
const image = (width: number, height: number, index: number) => ({
  url: `https://modal-layout.example/${kind === 'missing' ? 'missing' : `${width}x${height}`}-${index}.webp`,
  width, height, theme: 'default', tags: [], comment: name,
});
const manyPortraits = [
  image(1000, 1500, 1),
  image(941, 1672, 2),
  image(1200, 1200, 3),
  image(1672, 941, 4),
  image(900, 1800, 5),
  image(1400, 1000, 6),
];
// `portraits=N` images in one theme; proportions alternate so each selection
// also resizes the media around the index controls.
const portraitCount = Number(params.get('portraits') ?? 0);
const portraitSet = Array.from({ length: portraitCount }, (_, index) => (
  index % 2 === 0 ? image(1000, 1500, index + 1) : image(941, 1672, index + 1)
));
const document = createWorkshopModalTestDocument();
const asset = workshopModalAssetCodecV4.encode({
  type: 'workshop', ...workshopModalTestIds,
  entryType: kind === 'text' || kind === 'lore' ? 'worldbook' : 'character',
  document: {
    ...document, displayName: name,
    images: kind === 'text' || kind === 'plain-character' ? [] : kind === 'lore'
      ? [image(1672, 941, 1), image(1672, 941, 2)]
      : params.has('variants')
        ? [image(1000, 1500, 1), { ...image(1000, 1500, 3), theme: 'female' }, { ...image(1000, 1500, 4), theme: 'special' }]
        : params.has('many')
        ? manyPortraits
        : portraitCount > 0
        ? portraitSet
        : [image(1000, 1500, 1), image(941, params.has('elongated') ? 3000 : 1672, 2)],
    worldbook: {
      ...document.worldbook,
      // A sparse summary is a title and its badges; keywords are the metadata that makes it grow.
      keys: params.has('metadata') ? [
        '巡行山川、记录各地风土的访客',
        '隐于云海深处的问道书院',
        '行过北境雪山与南方海岸，仍在寻找归途',
      ] : [],
      content: params.has('short') ? '这是可阅读的词条内容。' : '## 正文起点\n\n这是可阅读的词条内容。\n\n'
        + Array.from({ length: 35 }, (_, index) => `第 ${index + 1} 段：沿山路前行，记录山川和人物的故事。`).join('\n\n'),
    },
  },
});

function Fixture() {
  const [open, setOpen] = useState(true);
  const embedded = params.has('embedded');
  const content = open ? <WorkshopEntryModalContent
    asset={asset.data}
    detailHref={kind === 'plain-character' ? '/release' : undefined}
    onRequestClose={embedded ? postEmbedClose : () => setOpen(false)}
    work={{ packageId: workshopModalTestIds.packageId, version: workshopModalTestIds.version, name: 'Layout fixture', cover: null }}
  />
    : <p role="status">Entry closed</p>;
  if (embedded) return <EmbedModalBridge canonicalPath="/">{content}</EmbedModalBridge>;
  if (!params.has('shell')) return content;

  return (
    <MobileShell
      tabs={[
        { key: 'characters', label: 'Characters', icon: FixtureIcon, href: '#characters', active: true },
        { key: 'lore', label: 'Lore', icon: FixtureIcon, href: '#lore' },
      ]}
      title="Modal layout fixture"
      brand="DaoYuan"
      navigationLabel="Mobile navigation"
      linkComponent={({ href, ...props }: MobileShellLinkComponentProps) => (
        <a href={href} {...props} />
      )}
    >
      {content}
    </MobileShell>
  );
}

function EmbedHostFixture() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const embedQuery = new URLSearchParams({ stylesheet: 'wiki', kind: 'text', name, short: '', embedded: '' });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>{name}</button>
      {open ? (
        <EmbedFrameHost
          src={`/?${embedQuery}`}
          title={name}
          loading={<span role="status">{name}</span>}
          onClose={close}
          onUnavailable={close}
        />
      ) : null}
    </>
  );
}

createRoot(window.document.getElementById('root')!).render(params.has('frame-host') ? <EmbedHostFixture /> : <Fixture />);

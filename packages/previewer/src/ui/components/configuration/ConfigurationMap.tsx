'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import {
  ChevronRight,
  ChevronsDown,
  Gift,
  Layers,
  Layers3,
  Map as MapIcon,
  Maximize,
  Minus,
  Package,
  Plus,
  Shapes,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

import type {
  ConfigurationFocusDepthV1,
  ConfigurationItemTypeV1,
  ConfigurationOverviewEdgeV1,
  ConfigurationOverviewMissingNodeV1,
  ConfigurationOverviewNodeV1,
  ConfigurationOverviewV1,
} from '@daoyuan/previewer/view-model';

import {
  configurationGroupFacts,
  configurationGroupName,
  configurationGroupStatus,
  configurationItemFacts,
  configurationItemRemoving,
  configurationItemStatusText,
  configurationItemVersion,
  configurationRangeText,
  configurationTypeText,
} from './configuration-text';
import {
  CONFIGURATION_MAP_PADDING,
  configurationMapPhoneGeometry,
  layoutConfigurationMap,
  type ConfigurationMapEdgeRoute,
} from './configuration-map-layout';
import { ConfigurationCoreFrame, useCorePage, type ConfigurationCoreContents } from './ConfigurationCoreFrame';
import styles from './configuration.module.css';

/** Each item type's icon, on its map card and the inspector's tile. */
export const configurationTypeIcons: Readonly<Record<ConfigurationItemTypeV1, LucideIcon>> = {
  core: Layers,
  dlc: Gift,
  mod: Package,
};

const MIN_SCALE = 0.3;
const MAX_SCALE = 1.6;
const FIT_PADDING = 12;
/** On a phone the fit never shrinks cards: the map pans instead. */
const PHONE_MIN_FIT_SCALE = 1;
/** Room above a phone map that is taller than the screen, for the focus chip. */
const FOCUS_TOP_CLEARANCE = 52;
/** The board's left edge for a phone overview's first column. */
const PHONE_LEFT_INSET = 8;

type ConfigurationMapFocus = Readonly<{
  name: string;
  depth: ConfigurationFocusDepthV1;
  shown: number;
  total: number;
  onDepthChange(depth: ConfigurationFocusDepthV1): void;
  onBack(): void;
}>;

export type ConfigurationMapStat = Readonly<{
  id: string;
  label: string;
  value: string;
  /** Dimmed: nothing known yet, or a count at zero. */
  empty: boolean;
}>;

/** What the host says about a card it has not read yet, or about one on screen that is no longer current. */
export type ConfigurationSourceStatus = Readonly<{ title: string; text: string }>;

/** The stat line under the map's head; nothing without stats. */
export function ConfigurationMapStats({ stats = [] }: Readonly<{ stats?: readonly ConfigurationMapStat[] }>) {
  return stats.length === 0 ? null : (
    <dl className={styles.stats}>
      {stats.map((stat) => (
        <div data-empty={stat.empty || undefined} key={stat.id}>
          <dt>{stat.label}</dt>
          <dd>{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A missing requirement's type: a package has its own; the core, and a card component a historical release names,
 * belong to the card.
 */
function missingTargetType(
  ownerId: string,
  kind: ConfigurationOverviewMissingNodeV1['targetKind'],
): ConfigurationItemTypeV1 {
  if (kind !== 'package') return 'core';
  return workshopPackageTypeOf(ownerId) === 'dlc' ? 'dlc' : 'mod';
}

interface ConfigurationMapProps {
  overview: ConfigurationOverviewV1;
  contents: ConfigurationCoreContents | null;
  builtinCount: number;
  builtinAttention: 'action' | 'changed' | null;
  labelOf(nodeId: string): string;
  isCore(nodeId: string): boolean;
  selectedId: string | null;
  /** Overview nodes to emphasise, such as the open category's; the rest dim. */
  highlightIds: ReadonlySet<string> | null;
  focus: ConfigurationMapFocus | null;
  stats?: readonly ConfigurationMapStat[];
  sourceStatus: ConfigurationSourceStatus | undefined;
  onSelect(nodeId: string): void;
  /** Overlays drawn over the canvas edge, such as a category's list. */
  children?: ReactNode;
  /**
   * The phone map has no head or stats: the page's status line and find row stand in for them. It draws smaller
   * cards and never fits below full size; it pans instead, and the legend opens from the page menu.
   */
  variant?: 'desktop' | 'phone';
  /**
   * A phone draws no view controls on the canvas: its Fit view sits in the shell's float slot. Each new value asks
   * the map to fit again.
   */
  fitRequest?: number;
  /** Controlled legend; uncontrolled when omitted. */
  legendOpen?: boolean;
  onLegendOpenChange?(open: boolean): void;
}

type Viewport = Readonly<{ x: number; y: number; scale: number }>;

function pathOf(route: ConfigurationMapEdgeRoute): string {
  const [first, ...rest] = route.points;
  if (!first) return '';
  return `M${first.x} ${first.y}${rest.map(({ x, y }) => ` L${x} ${y}`).join('')}`;
}

function edgeTone(edge: ConfigurationOverviewEdgeV1): string {
  if (edge.kind === 'conflict' || edge.kind === 'missing') return 'danger';
  if (edge.change === 'added') return 'added';
  if (edge.change === 'removed') return 'removed';
  return edge.kind === 'bundle' ? 'bundle' : 'dependency';
}

const MINIMAP_WIDTH = 180;
const MINIMAP_HEIGHT = 120;

/**
 * The whole map in miniature, with the part in view outlined: a press centres the view there. It draws every card
 * in its status tone, so a large overview shows where its attention lies.
 */
function Minimap({
  layout,
  nodes,
  viewport,
  canvas,
  onCenter,
}: Readonly<{
  layout: ReturnType<typeof layoutConfigurationMap>;
  nodes: readonly ConfigurationOverviewNodeV1[];
  viewport: Viewport;
  canvas: Readonly<{ width: number; height: number }>;
  onCenter(x: number, y: number): void;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const scale = Math.min(MINIMAP_WIDTH / layout.width, MINIMAP_HEIGHT / layout.height);
  const width = layout.width * scale;
  const height = layout.height * scale;
  const tone = (node: ConfigurationOverviewNodeV1) => (
    node.kind === 'missing' ? 'action' : node.status
  );
  const view = {
    x: (-viewport.x / viewport.scale) * scale,
    y: (-viewport.y / viewport.scale) * scale,
    width: (canvas.width / viewport.scale) * scale,
    height: (canvas.height / viewport.scale) * scale,
  };
  return (
    <div aria-label={t('map.minimap')} className={styles.minimap} id="configuration-map-minimap" role="dialog">
      <svg
        aria-hidden="true"
        height={height}
        onPointerDown={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          onCenter((event.clientX - bounds.left) / scale, (event.clientY - bounds.top) / scale);
        }}
        width={width}
      >
        {nodes.map((node) => {
          const position = layout.nodes.get(node.id);
          if (!position) return null;
          return (
            <rect
              data-tone={tone(node)}
              height={position.height * scale}
              key={node.id}
              rx={2}
              width={position.width * scale}
              x={position.x * scale}
              y={position.y * scale}
            />
          );
        })}
        <rect className={styles.minimap__view} height={view.height} width={view.width} x={view.x} y={view.y} />
      </svg>
    </div>
  );
}

function Legend({ onClose }: Readonly<{ onClose(): void }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const nodes = [
    ['action', t('legend.action')],
    ['changed', t('legend.changed')],
    ['ok', t('legend.ok')],
    ['removed', t('legend.removed')],
    ['missing', t('legend.missing')],
    ['group', t('legend.group')],
  ] as const;
  const lines = [
    ['dependency', t('legend.dependency')],
    ['bundle', t('legend.bundle')],
    ['added', t('legend.added')],
    ['removed', t('legend.removedLine')],
    ['missing', t('legend.missingLine')],
    ['conflict', t('legend.conflict')],
    ['related', t('legend.related')],
  ] as const;
  // Each swatch is drawn the way the map draws it: a card's status dot; a line's arrowhead and its red marker.
  const nodeDot: Readonly<Partial<Record<(typeof nodes)[number][0], string>>> = {
    action: 'action',
    changed: 'changed',
    ok: 'ok',
    removed: 'inactive',
  };
  return (
    <div aria-label={t('map.legend')} className={styles.legend} id="configuration-map-legend" role="dialog">
      <div className={styles.legend__head}>
        <h3>{t('map.legend')}</h3>
        <Button aria-label={t('map.closeLegend')} onClick={onClose} size="icon-sm" type="button" variant="ghost">
          <X aria-hidden="true" />
        </Button>
      </div>
      <p className={styles.legend__section}>{t('legend.items')}</p>
      <ul>
        {nodes.map(([kind, text]) => (
          <li key={kind}>
            <span aria-hidden="true" className={styles.legend__node} data-kind={kind}>
              {nodeDot[kind] ? <span className={styles.dot} data-tone={nodeDot[kind]} /> : null}
            </span>
            {text}
          </li>
        ))}
      </ul>
      <p className={styles.legend__section}>{t('legend.lines')}</p>
      <ul>
        {lines.map(([kind, text]) => (
          <li key={kind}>
            <span aria-hidden="true" className={styles.legend__line} data-kind={kind}>
              <i />
              {kind === 'missing' || kind === 'conflict' ? <s /> : null}
              {kind === 'conflict' ? null : <b />}
            </span>
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The overview map: folded nodes on a pannable, zoomable canvas. Groups draw as stacks with one bundled line to
 * what their members build on; missing requirements draw as dashed stubs. The map fits itself to new structure
 * and to its container until the user pans or zooms.
 */
export function ConfigurationMap({
  overview,
  builtinCount,
  builtinAttention,
  contents,
  labelOf,
  isCore,
  selectedId,
  highlightIds,
  focus,
  stats = [],
  sourceStatus,
  onSelect,
  children,
  variant = 'desktop',
  fitRequest,
  legendOpen: legendOpenProp,
  onLegendOpenChange,
}: ConfigurationMapProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  // A focus anchors on its item: what conflicts with it sits directly under it, as the boards draw the focus.
  const anchorId = focus ? selectedId : null;
  const canvasRef = useRef<HTMLDivElement | null>(null);
  // The part of the canvas a fit uses: on a phone, what the dock, tab bar or a half-height sheet leaves clear.
  const fitAreaRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 1 });
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [legendOpenState, setLegendOpenState] = useState(false);
  const legendOpen = legendOpenProp ?? legendOpenState;
  const setLegendOpen = useCallback((open: boolean) => {
    setLegendOpenState(open);
    onLegendOpenChange?.(open);
  }, [onLegendOpenChange]);
  const phone = variant === 'phone';
  const compact = phone && canvasSize.height < 280;
  const topInset = compact ? 0 : FOCUS_TOP_CLEARANCE;
  const bottomInset = phone ? 0 : 56;
  const page = useCorePage(contents, phone, canvasSize.height - topInset - bottomInset - FIT_PADDING * 2);
  const frameWidth = page?.width;
  const frameHeight = page?.height;
  const layout = useMemo(() => layoutConfigurationMap(
    overview.nodes,
    overview.edges,
    phone ? configurationMapPhoneGeometry : undefined,
    {
      anchorId,
      expanded: anchorId && frameWidth && frameHeight ? { id: anchorId, width: frameWidth, height: frameHeight } : undefined,
    },
  ), [anchorId, frameHeight, frameWidth, overview, phone]);
  const userMoved = useRef(false);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  const focused = focus !== null;
  const fit = useCallback(() => {
    const canvas = canvasRef.current;
    const area = fitAreaRef.current;
    const width = canvas?.clientWidth ?? 0;
    const height = area ? area.clientHeight : canvas?.clientHeight ?? 0;
    const top = area?.offsetTop ?? 0;
    if (width === 0 || height === 0) {
      setViewport({ x: 0, y: 0, scale: 1 });
      return;
    }
    // Keep the frame legible even on a large graph. Leave some of its incoming lines in view on the left.
    const frame = frameHeight && selectedId ? layout.nodes.get(selectedId) : undefined;
    if (frame) {
      const room = Math.max(0, height - topInset - bottomInset);
      const scale = Math.max(MIN_SCALE, Math.min(1, (width - FIT_PADDING * 2) / frame.width, (room - 12) / frame.height));
      const spare = width - frame.width * scale;
      const left = Math.min(spare - FIT_PADDING, spare / 2 + (frame.x + frame.width / 2 - layout.width / 2) * scale);
      setViewport({
        x: Math.max(FIT_PADDING, left) - frame.x * scale,
        y: top + topInset + room / 2 - (frame.y + frame.height / 2) * scale,
        scale,
      });
      return;
    }
    const scale = Math.min(1, Math.max(phone ? PHONE_MIN_FIT_SCALE : MIN_SCALE, Math.min(
      (width - FIT_PADDING * 2) / layout.width,
      (height - FIT_PADDING * 2) / layout.height,
    )));
    // A phone focus centres the selected card in what the dock or the sheet leaves clear, as the board pans to it.
    const centred = phone && focused && selectedId !== null ? layout.nodes.get(selectedId) : undefined;
    if (centred) {
      setViewport({
        x: width / 2 - (centred.x + centred.width / 2),
        y: top + height / 2 - (centred.y + centred.height / 2),
        scale: 1,
      });
      return;
    }
    // A phone keeps cards legible: an overview wider than the screen starts at its first column, 8px in, to pan from.
    const x = (width - layout.width * scale) / 2;
    const y = (height - layout.height * scale) / 2;
    setViewport({
      x: phone && x < FIT_PADDING ? PHONE_LEFT_INSET - CONFIGURATION_MAP_PADDING : x,
      y: top + (phone && y < FIT_PADDING ? FOCUS_TOP_CLEARANCE : Math.max(FIT_PADDING / 2, y)),
      scale,
    });
  }, [bottomInset, focused, frameHeight, layout, phone, selectedId, topInset]);

  // New structure fits again; so does a resize until the user moves the view. Status changes keep the view.
  const structureKey = useMemo(() => (
    `${overview.nodes.map(({ id }) => id).join(' ')}|${overview.edges.map(({ id }) => id).join(' ')}`
  ), [overview]);
  const latestFit = useRef(fit);
  useLayoutEffect(() => {
    latestFit.current = fit;
  }, [fit]);
  useLayoutEffect(() => {
    userMoved.current = false;
    latestFit.current();
  }, [structureKey, frameWidth, frameHeight, compact]);
  // The phone's Fit view, from the shell's float slot.
  const fitRequested = useRef(fitRequest);
  useEffect(() => {
    if (fitRequest === fitRequested.current) return;
    fitRequested.current = fitRequest;
    userMoved.current = false;
    latestFit.current();
  }, [fitRequest]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      setCanvasSize({ width: canvas.clientWidth, height: fitAreaRef.current?.clientHeight ?? canvas.clientHeight });
      if (!userMoved.current) latestFit.current();
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(canvas);
    if (fitAreaRef.current) observer.observe(fitAreaRef.current);
    return () => observer.disconnect();
  }, []);

  const zoomBy = useCallback((factor: number, origin?: { x: number; y: number }) => {
    userMoved.current = true;
    setViewport((current) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.scale * factor));
      const canvas = canvasRef.current;
      const ox = origin?.x ?? (canvas?.clientWidth ?? 0) / 2;
      const oy = origin?.y ?? (canvas?.clientHeight ?? 0) / 2;
      const ratio = scale / current.scale;
      return { scale, x: ox - (ox - current.x) * ratio, y: oy - (oy - current.y) * ratio };
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      // Lists and the legend over the canvas scroll as usual.
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      event.preventDefault();
      const bounds = canvas.getBoundingClientRect();
      zoomBy(event.deltaY < 0 ? 1.1 : 1 / 1.1, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, a, input, select, [role="dialog"]')) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    drag.current = { ...start, x: event.clientX, y: event.clientY };
    userMoved.current = true;
    setViewport((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };

  // Related: the selection and everything one line away.
  const related = useMemo(() => {
    if (selectedId === null) return null;
    const ids = new Set([selectedId]);
    for (const edge of overview.edges) {
      if (edge.sourceId === selectedId) ids.add(edge.targetId);
      if (edge.targetId === selectedId) ids.add(edge.sourceId);
    }
    return ids;
  }, [overview.edges, selectedId]);
  const emphasis = focus ? null : related ?? highlightIds;
  const dimmed = (id: string) => emphasis !== null && !emphasis.has(id);
  const edgeRelated = (edge: ConfigurationOverviewEdgeV1) => (
    selectedId !== null && (edge.sourceId === selectedId || edge.targetId === selectedId)
  );

  const nodeCount = overview.nodes.filter((node) => node.kind !== 'missing').length;
  const meta = focus
    ? t('map.metaFocus', { depth: focus.depth === 'all' ? t('map.depthAll') : focus.depth, shown: focus.shown, items: focus.total })
    : overview.folded
      ? t('map.metaOverview', { items: overview.itemCount, nodes: nodeCount, action: overview.actionCount })
      : t('map.metaWhole', { items: overview.itemCount });

  const renderNode = (node: ConfigurationOverviewNodeV1) => {
    const position = layout.nodes.get(node.id);
    if (!position) return null;
    const style = { left: position.x, top: position.y, width: position.width, height: position.height };
    const selected = selectedId === node.id;
    const common = {
      'aria-pressed': selected,
      className: cn(styles.card, dimmed(node.id) && styles.dimmed),
      'data-selected': selected || undefined,
      'data-highlighted': (!focus && !related && highlightIds?.has(node.id)) || undefined,
      onClick: () => onSelect(node.id),
      style,
      type: 'button' as const,
    };
    if (node.kind === 'group') {
      const name = configurationGroupName(node, t);
      const status = configurationGroupStatus(node, labelOf, isCore, t);
      const TypeIcon = Layers3;
      return (
        <button {...common} aria-label={t('group.label', { name, status })} data-kind="group" data-tone={node.status} key={node.id}>
          <span className={styles.card__top}>
            <span aria-hidden="true" className={styles.dot} data-tone={node.status} />
            <TypeIcon aria-hidden="true" className={styles.card__icon} />
            <span className={styles.card__name}>{name}</span>
          </span>
          <span className={styles.card__status}><code>{t(`group.code.${node.type}`)}</code><span>{status}</span></span>
          <span className={styles.card__facts}>{configurationGroupFacts(node, t)}</span>
        </button>
      );
    }
    if (node.kind === 'missing') {
      const type = missingTargetType(node.targetOwnerId, node.targetKind);
      const TypeIcon = configurationTypeIcons[type];
      return (
        <button
          {...common}
          aria-label={t('node.label', { name: node.targetOwnerId, type: t('inspector.missingTitle'), status: t('node.missingStatus') })}
          data-kind="missing"
          key={node.id}
        >
          <span className={styles.card__top}>
            <span aria-hidden="true" className={styles.dot} data-tone="inactive" />
            <TypeIcon aria-hidden="true" className={styles.card__icon} />
            <span className={styles.card__name}>{node.targetOwnerId}</span>
            <span className={styles.tag}>{configurationTypeText(type, t)}</span>
          </span>
          <span className={styles.card__status}>
            <code>{node.ranges.map((range) => configurationRangeText(range, t)).join(', ')}</code>
            <span data-tone="danger">{t('node.missingStatus')}</span>
          </span>
          <span className={styles.card__facts}>
            {t('node.requiredBy', { name: node.requiredByNodeIds.map(labelOf).join(', ') })}
          </span>
        </button>
      );
    }
    const TypeIcon = configurationTypeIcons[node.type] ?? Shapes;
    const name = labelOf(node.id);
    // An item missing a requirement names it, as its missing card does: "Requires 藏道书阁"; a phone card counts
    // them instead: "Missing 1".
    const status = configurationItemStatusText(
      node.node,
      node.status,
      graphT,
      t,
      node.missing[0]?.targetOwnerId ?? null,
      phone ? { missing: node.missing.length } : null,
    );
    const version = configurationItemVersion(node.node);
    const removing = configurationItemRemoving(node.node, node.status);
    if (selected && contents && page) {
      return (
        <div className={styles.coreSlot} key={node.id} style={style}>
          <ConfigurationCoreFrame contents={contents} labelOf={labelOf} name={name} page={page} version={version} />
        </div>
      );
    }
    const builtin = node.type === 'core' && builtinCount > 0;
    const summary = builtin ? [
      status,
      t('core.builtins', { count: builtinCount }),
      builtinAttention && t(`status.${builtinAttention}`),
    ].filter(Boolean).join(' · ') : status;
    return (
      <button
        {...common}
        aria-expanded={builtin ? false : undefined}
        aria-label={t('node.label', { name, type: configurationTypeText(node.type, t), status: summary })}
        data-change={node.node.change}
        data-kind="item"
        data-status={node.status}
        key={node.id}
      >
        <span className={styles.card__top}>
          <span aria-hidden="true" className={styles.dot} data-tone={removing ? 'inactive' : node.status} />
          <TypeIcon aria-hidden="true" className={styles.card__icon} />
          <span className={styles.card__name}>{name}</span>
          {builtin ? (
            <span className={styles.coreBadge} data-tone={builtinAttention ?? undefined}>
              {builtinAttention === 'action' ? '!' : builtinAttention === 'changed' ? '•' : null}
              {phone ? `${t('type.dlc')} · ${builtinCount}` : t('core.builtins', { count: builtinCount })}
              <ChevronsDown aria-hidden="true" />
            </span>
          ) : <span className={styles.tag}>{configurationTypeText(node.type, t)}</span>}
        </span>
        <span className={styles.card__status}>
          {version ? <code>{version}</code> : null}
          <span data-tone={removing ? 'removed' : node.status}>{status}</span>
        </span>
        <span className={styles.card__facts}>{configurationItemFacts(node, t)}</span>
      </button>
    );
  };

  return (
    <section aria-labelledby="configuration-map-title" className={cn(styles.panel, styles.map)} data-variant={variant}>
      {phone ? (
        <h2 className="sr-only" id="configuration-map-title">{focus ? focus.name : t('map.dependencies')}</h2>
      ) : (
        <div className={styles.head}>
          <h2 className={styles.crumbs} id="configuration-map-title">
            {focus ? (
              <>
                <button className={styles.crumbs__back} onClick={focus.onBack} type="button">{t('map.overview')}</button>
                <ChevronRight aria-hidden="true" />
                <span>{focus.name}</span>
              </>
            ) : t('map.dependencies')}
          </h2>
          <span className={styles.head__meta}>{meta}</span>
          <span className={styles.spacer} />
          {focus ? (
            <>
              <span className={styles.head__label} id="configuration-map-depth">{t('map.depth')}</span>
              <div aria-labelledby="configuration-map-depth" className={styles.seg} role="group">
                {([1, 2, 'all'] as const).map((depth) => (
                  <button
                    aria-pressed={focus.depth === depth}
                    key={depth}
                    onClick={() => focus.onDepthChange(depth)}
                    type="button"
                  >
                    {depth === 'all' ? t('map.depthAll') : depth}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>
      )}
      {phone ? null : <ConfigurationMapStats stats={stats} />}
      {sourceStatus ? <p className={styles.map__source} role="status"><strong>{sourceStatus.title}</strong> {sourceStatus.text}</p> : null}
      <div
        aria-label={t('map.label')}
        className={styles.canvas}
        onPointerCancel={onPointerUp}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        ref={canvasRef}
        role="group"
      >
        {overview.nodes.length === 0 ? (
          <p className={styles.canvas__empty}>{t('map.noItems')}</p>
        ) : (
          <div
            className={styles.layer}
            style={{
              width: layout.width,
              height: layout.height,
              transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
            }}
          >
            <svg aria-hidden="true" className={styles.edges} height={layout.height} width={layout.width}>
              {overview.edges.map((edge) => {
                const route = layout.edges.get(edge.id);
                if (!route) return null;
                const last = route.points[route.points.length - 1];
                const arrow = edge.kind !== 'conflict' && last !== undefined;
                const dim = emphasis !== null && !(emphasis.has(edge.sourceId) && emphasis.has(edge.targetId));
                return (
                  <g
                    className={styles.edge}
                    data-dimmed={dim || undefined}
                    data-kind={edge.kind}
                    data-related={edgeRelated(edge) || undefined}
                    data-tone={edgeTone(edge)}
                    key={edge.id}
                  >
                    <path d={pathOf(route)} />
                    {arrow ? <polygon points={`${last.x - 7},${last.y - 4} ${last.x},${last.y} ${last.x - 7},${last.y + 4}`} /> : null}
                    {route.marker ? <circle cx={route.marker.x} cy={route.marker.y} r={4.5} /> : null}
                  </g>
                );
              })}
            </svg>
            {overview.nodes.map(renderNode)}
          </div>
        )}
        {phone ? <div aria-hidden="true" className={styles.fitArea} ref={fitAreaRef} /> : null}
        {/* A phone's legend opens where the chip sits, so the chip gives way while it is open. */}
        {focus && !(phone && (legendOpen || (compact && contents))) ? (
          <div className={styles.focusChip} role="status">
            <span>
              <b title={focus.name}>{focus.name}</b>
              {' · '}
              {t(phone ? 'phone.focusShown' : 'map.focusShown', { shown: focus.shown, total: focus.total })}
            </span>
            <Button onClick={focus.onBack} size="sm" type="button" variant="ghost">
              {phone ? t('map.overview') : t('map.backToOverview')}
            </Button>
          </div>
        ) : null}
        {legendOpen ? <Legend onClose={() => setLegendOpen(false)} /> : null}
        {minimapOpen && !phone && overview.nodes.length > 0 ? (
          <Minimap
            canvas={canvasSize}
            layout={layout}
            nodes={overview.nodes}
            onCenter={(x, y) => {
              userMoved.current = true;
              setViewport((current) => ({
                ...current,
                x: canvasSize.width / 2 - x * current.scale,
                y: canvasSize.height / 2 - y * current.scale,
              }));
            }}
            viewport={viewport}
          />
        ) : null}
        {phone ? null : (
        <div aria-label={t('map.controls')} className={styles.controls} role="group">
          <Button aria-label={t('map.zoomOut')} disabled={viewport.scale <= MIN_SCALE} onClick={() => zoomBy(1 / 1.2)} size="icon-sm" title={t('map.zoomOut')} type="button" variant="ghost">
            <Minus aria-hidden="true" />
          </Button>
          <span className={styles.controls__zoom}>{Math.round(viewport.scale * 100)}%</span>
          <Button aria-label={t('map.zoomIn')} disabled={viewport.scale >= MAX_SCALE} onClick={() => zoomBy(1.2)} size="icon-sm" title={t('map.zoomIn')} type="button" variant="ghost">
            <Plus aria-hidden="true" />
          </Button>
          <Button aria-label={t('map.fit')} onClick={() => { userMoved.current = false; fit(); }} size="icon-sm" title={t('map.fit')} type="button" variant="ghost">
            <Maximize aria-hidden="true" />
          </Button>
          <Button
            aria-controls="configuration-map-minimap"
            aria-expanded={minimapOpen}
            aria-label={t('map.minimap')}
            onClick={() => {
              setMinimapOpen(!minimapOpen);
              if (!minimapOpen) setLegendOpen(false);
            }}
            size="icon-sm"
            title={t('map.minimap')}
            type="button"
            variant="ghost"
          >
            <MapIcon aria-hidden="true" />
          </Button>
          <span aria-hidden="true" className={styles.controls__sep} />
          <Button
            aria-controls="configuration-map-legend"
            aria-expanded={legendOpen}
            aria-label={t('map.legend')}
            onClick={() => {
              setLegendOpen(!legendOpen);
              if (!legendOpen) setMinimapOpen(false);
            }}
            size="icon-sm"
            title={t('map.legend')}
            type="button"
            variant="ghost"
          >
            <Shapes aria-hidden="true" />
          </Button>
        </div>
        )}
        {children}
      </div>
    </section>
  );
}

import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { createLifetime, type Lifetime, type TimerSlot } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { diffTextLines, markedParts, type LineDiffBlock } from '@daoyuan/ui/line-diff/model';

/** How long a removed-lines panel stays open after the pointer leaves it or its mark. */
const CLOSE_DELAY_MS = 160;

const SVG_NS = 'http://www.w3.org/2000/svg';
const UNDO_PATHS = ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11'];

/** Opens the removed-lines panel of one block, or closes every panel with null. */
const setOpenBlock = StateEffect.define<number | null>();

type DiffState = Readonly<{ blocks: readonly LineDiffBlock[]; open: number | null; decorations: DecorationSet }>;

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string): HTMLElementTagNameMap[Tag] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function undoIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [name, value] of [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'],
    ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) svg.setAttribute(name!, value!);
  for (const d of UNDO_PATHS) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/** The change that puts one block back as the base text has it. */
function revertBlock(view: EditorView, block: LineDiffBlock): void {
  if (view.state.readOnly) return;
  const { doc } = view.state;
  const removed = block.removed.join('\n');
  if (block.added.length > 0) {
    const from = doc.line(block.at + 1).from;
    const to = doc.line(block.at + block.added.length).to;
    view.dispatch({ changes: { from, to, insert: removed }, effects: setOpenBlock.of(null), userEvent: 'input.revert' });
  } else if (block.at < doc.lines) {
    view.dispatch({ changes: { from: doc.line(block.at + 1).from, insert: `${removed}\n` }, effects: setOpenBlock.of(null), userEvent: 'input.revert' });
  } else {
    view.dispatch({ changes: { from: doc.length, insert: `\n${removed}` }, effects: setOpenBlock.of(null), userEvent: 'input.revert' });
  }
}

/** Each view's pending close of an open panel, in the view's lifetime. */
const closeSlots = new WeakMap<EditorView, TimerSlot>();

/** Opens one block's panel and closes any other; it cancels a pending close. */
function openPanel(view: EditorView, index: number): void {
  closeSlots.get(view)?.clear();
  view.dispatch({ effects: setOpenBlock.of(index) });
}

/** Closes the open panel unless a mark or panel is entered again within the delay. */
function closePanel(view: EditorView): void {
  closeSlots.get(view)?.arm(CLOSE_DELAY_MS, () => view.dispatch({ effects: setOpenBlock.of(null) }));
}

function revertButton(view: EditorView, block: LineDiffBlock, className: string, label: boolean): HTMLButtonElement {
  const button = element('button', className);
  button.type = 'button';
  const name = view.state.phrase('Revert this change');
  button.title = name;
  button.setAttribute('aria-label', name);
  button.disabled = view.state.readOnly;
  button.appendChild(undoIcon());
  if (label) {
    const text = element('span', '');
    text.textContent = view.state.phrase('Revert');
    button.appendChild(text);
  }
  button.addEventListener('click', () => revertBlock(view, block));
  return button;
}

/** The red triangle at the gutter's edge that opens a block's removed lines. */
function removedMark(view: EditorView, block: LineDiffBlock, open: boolean): HTMLButtonElement {
  const mark = element('button', 'cm-diff-removed');
  mark.type = 'button';
  mark.dataset.block = String(block.index);
  mark.setAttribute('aria-label', block.removed.length === 1
    ? view.state.phrase('Show the removed line')
    : view.state.phrase('Show $ removed lines', block.removed.length));
  mark.setAttribute('aria-expanded', String(open));
  const show = () => openPanel(view, block.index);
  const hide = () => closePanel(view);
  mark.addEventListener('mouseenter', show);
  mark.addEventListener('focus', show);
  mark.addEventListener('click', show);
  mark.addEventListener('mouseleave', hide);
  mark.addEventListener('blur', hide);
  return mark;
}

/** The panel of a block's removed lines, under the block, its text column for column under the editor's. */
function removedPanel(view: EditorView, block: LineDiffBlock): HTMLDivElement {
  const panel = element('div', 'cm-diff-peek');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', view.state.phrase('Removed lines'));
  const head = element('div', 'cm-diff-peek-head');
  const title = element('span', '');
  title.textContent = block.removed.length === 1
    ? view.state.phrase('Removed 1 line')
    : view.state.phrase('Removed $ lines', block.removed.length);
  head.appendChild(title);
  head.appendChild(revertButton(view, block, 'cm-diff-peek-revert', true));
  const body = element('div', 'cm-diff-peek-lines');
  block.removed.forEach((line, k) => {
    const row = element('div', 'cm-diff-peek-line');
    const sign = element('span', 'cm-diff-peek-sign');
    sign.textContent = '−';
    sign.setAttribute('aria-hidden', 'true');
    const text = element('span', 'cm-diff-peek-text');
    const pair = block.added[k];
    const parts = pair === undefined ? [{ text: line, marked: false }] : markedParts(line, pair, 'del');
    for (const part of parts) {
      const span = element('span', part.marked ? 'cm-diff-peek-del' : '');
      span.textContent = part.text || (parts.length === 1 ? ' ' : '');
      text.appendChild(span);
    }
    row.appendChild(sign);
    row.appendChild(text);
    body.appendChild(row);
  });
  panel.appendChild(head);
  panel.appendChild(body);
  panel.addEventListener('mouseenter', () => openPanel(view, block.index));
  panel.addEventListener('mouseleave', () => closePanel(view));
  return panel;
}

/**
 * A zero-height anchor between lines that holds a block's controls: at the
 * block's top its removed-lines mark and Revert, at its bottom the panel of
 * removed lines. A pure removal holds all three at the boundary.
 */
class AnchorWidget extends WidgetType {
  constructor(
    readonly block: LineDiffBlock,
    readonly part: 'top' | 'bottom' | 'boundary',
    readonly open: boolean,
  ) {
    super();
  }

  override eq(other: AnchorWidget): boolean {
    return other.part === this.part && other.open === this.open && sameBlock(other.block, this.block);
  }

  override updateDOM(dom: HTMLElement, _view: EditorView, from: AnchorWidget): boolean {
    if (from.part !== this.part || !sameBlock(from.block, this.block)) return false;
    dom.querySelector('.cm-diff-peek')?.classList.toggle('is-open', this.open);
    dom.querySelector('.cm-diff-removed')?.setAttribute('aria-expanded', String(this.open));
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const root = element('div', `cm-diff-anchor cm-diff-anchor--${this.part}`);
    root.contentEditable = 'false';
    const { block } = this;
    const removed = block.removed.length > 0;
    if (this.part !== 'bottom' && removed) root.appendChild(removedMark(view, block, this.open));
    if (this.part !== 'top' && removed) {
      const panel = removedPanel(view, block);
      panel.classList.toggle('is-open', this.open);
      root.appendChild(panel);
    }
    if (this.part !== 'bottom') root.appendChild(revertButton(view, block, 'cm-diff-revert', false));
    return root;
  }

  override get estimatedHeight(): number {
    return 0;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function sameBlock(left: LineDiffBlock, right: LineDiffBlock): boolean {
  return left.index === right.index && left.at === right.at
    && left.removed.length === right.removed.length && left.removed.every((line, k) => line === right.removed[k])
    && left.added.length === right.added.length && left.added.every((line, k) => line === right.added[k]);
}

const wordMark = Decoration.mark({ class: 'cm-diff-word' });

function decorate(state: EditorState, blocks: readonly LineDiffBlock[], open: number | null): DecorationSet {
  const { doc } = state;
  const ranges: Range<Decoration>[] = [];
  for (const block of blocks) {
    const isOpen = open === block.index;
    if (block.added.length === 0) {
      const widget = new AnchorWidget(block, 'boundary', isOpen);
      if (block.at < doc.lines) ranges.push(Decoration.widget({ widget, block: true, side: -1 }).range(doc.line(block.at + 1).from));
      else ranges.push(Decoration.widget({ widget, block: true, side: 1 }).range(doc.length));
      continue;
    }
    const first = doc.line(block.at + 1);
    const last = doc.line(block.at + block.added.length);
    ranges.push(Decoration.widget({ widget: new AnchorWidget(block, 'top', isOpen), block: true, side: -1 }).range(first.from));
    block.added.forEach((text, k) => {
      const line = doc.line(block.at + k + 1);
      const classes = ['cm-diff-line'];
      if (k === 0) classes.push('cm-diff-line--first');
      if (k === block.added.length - 1) classes.push('cm-diff-line--last');
      ranges.push(Decoration.line({ class: classes.join(' ') }).range(line.from));
      const pair = block.removed[k];
      if (pair === undefined) return;
      let at = line.from;
      for (const part of markedParts(text, pair, 'ins')) {
        if (part.marked && part.text.length > 0) ranges.push(wordMark.range(at, at + part.text.length));
        at += part.text.length;
      }
    });
    if (block.removed.length > 0) {
      ranges.push(Decoration.widget({ widget: new AnchorWidget(block, 'bottom', isOpen), block: true, side: 1 }).range(last.to));
    }
  }
  return Decoration.set(ranges, true);
}

/** A block whose removed lines can be shown, or null. */
function openable(blocks: readonly LineDiffBlock[], open: number | null): number | null {
  return open !== null && (blocks[open]?.removed.length ?? 0) > 0 ? open : null;
}

function diffState(base: string, state: EditorState, open: number | null): DiffState {
  const { blocks } = diffTextLines(base, state.doc.toString());
  const kept = openable(blocks, open);
  return { blocks, open: kept, decorations: decorate(state, blocks, kept) };
}

/**
 * The view's lifetime, which holds the panel's delayed close, and its
 * measurements for the removed-lines panel: the gutter's width, the text's
 * indent, the editor font and its line height.
 */
const controller = (runner: EffectRunner) => ViewPlugin.fromClass(class {
  readonly lifetime: Lifetime;

  constructor(readonly view: EditorView) {
    this.lifetime = createLifetime(runner);
    closeSlots.set(view, this.lifetime.slot());
    this.schedule();
  }

  update(update: ViewUpdate) {
    if (update.geometryChanged || update.docChanged || update.viewportChanged) this.schedule();
  }

  schedule() {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const gutters = view.scrollDOM.querySelector<HTMLElement>('.cm-gutters');
        const line = view.contentDOM.querySelector<HTMLElement>('.cm-line');
        const style = getComputedStyle(view.contentDOM);
        return {
          edge: gutters?.offsetWidth ?? 0,
          indent: line ? parseFloat(getComputedStyle(line).paddingInlineStart) || 0 : 0,
          font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} / ${style.lineHeight} ${style.fontFamily}`,
          lineHeight: view.defaultLineHeight,
        };
      },
      write: ({ edge, indent, font, lineHeight }, view) => {
        const { style } = view.scrollDOM;
        style.setProperty('--cm-diff-edge', `${edge}px`);
        style.setProperty('--cm-diff-indent', `${indent}px`);
        style.setProperty('--cm-diff-font', font);
        style.setProperty('--cm-diff-line-height', `${lineHeight}px`);
      },
    });
  }

  destroy() {
    closeSlots.delete(this.view);
    this.lifetime.close();
  }
});

/**
 * Marks the editor's changes against `base` where they are: added or changed
 * lines tinted green with a green bar at the gutter's edge and the changed
 * characters marked more strongly; where lines were removed, a red triangle at
 * the gutter's edge opens them in a panel under the block. Every block has its
 * own Revert, which puts it back as `base` has it. `runner` runs the delay
 * before a panel closes.
 */
export function lineDiffMarks(base: string, runner: EffectRunner = liveRunner): Extension {
  const diffField = StateField.define<DiffState>({
    create: (state) => diffState(base, state, null),
    update(value, transaction) {
      let open = value.open;
      for (const effect of transaction.effects) if (effect.is(setOpenBlock)) open = effect.value;
      if (transaction.docChanged) return diffState(base, transaction.state, open);
      const kept = openable(value.blocks, open);
      if (kept === value.open) return value;
      return { ...value, open: kept, decorations: decorate(transaction.state, value.blocks, kept) };
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
  });
  return [diffField, controller(runner)];
}

import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { translate, type Locale } from '@daoyuan/i18n/core';
import {
  Camera, ChevronDown, ChevronLeft, ChevronRight, Circle, Crosshair, Expand, Film, Focus, Layers, Lightbulb, List,
  LocateFixed, MapPin, Maximize, Minimize, Minus, Monitor, MousePointer2, Pause, Play, Plus, Repeat, RotateCcw,
  Scan, Settings2, Smartphone, Square, StepBack, StepForward, X,
} from 'lucide-react';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isTarget, TARGETS, type EncounterId, type Target, type TargetId } from '../../../src/ui/art/encounters';
import { changesLand } from '../../../src/ui/art/lands';
import { REFLECTIONS } from '../../../src/ui/art/moons';
import { SCROLL } from '../../../src/ui/art/scroll';
import { VEIN_RIDGES } from '../../../src/ui/art/veins';
import { descriptions } from '../../../src/ui/chart/messages';
import type { View } from '../../../src/ui/render/look';
import { sizeOf } from '../../../src/ui/stage/overlays';
import { watchScreen } from '../../../src/ui/stage/screen';
import { STEP } from '../sequence';
import { download, record } from './capture';
import { messages } from './messages';
import { initialFrame, mount, type Frame } from './player';
import { sceneAt, sizes, type Scene, type Size } from './scenes';

const presets = ['fit', 'desktop', 'phone', 'wide', 'retina'] as const;
const speeds = [.25, .5, 1, 1.5, 2];
const clock = (time: number) => {
  const value = Math.abs(time);
  return (time < 0 ? '−' : '') + Math.floor(value / 60).toString().padStart(2, '0') + ':' + (value % 60).toFixed(2).padStart(5, '0');
};

function Picker({ title, label, icon, value, change, children, disabled }: {
  title: string; label: string; icon?: ReactNode; value: string; change(value: string): void; children: ReactNode; disabled?: boolean;
}) {
  return <label className="picker" title={title}>
    {icon}<span>{label}</span><ChevronDown />
    <select aria-label={title} value={value} onChange={(e) => change(e.target.value)} disabled={disabled}>{children}</select>
  </label>;
}

function Guides({ id, frame, size }: { id: TargetId; frame: Frame; size: Size }) {
  const target: Target = TARGETS[id];
  const { east, north, scale } = frame.view;
  const { line } = frame.changed && target.changed ? target.changed : target;
  return <svg className="guides" aria-hidden="true" viewBox={`0 0 ${size.width} ${size.height}`}>
    <g transform={`translate(${size.width / 2} ${size.height / 2}) scale(${scale} ${-scale}) translate(${-east} ${-north})`}>
      {id === 'veins' ? VEIN_RIDGES.map(({ x, y, dx, dy }, index) =>
        <line key={index} x1={x} y1={y} x2={x + dx} y2={y + dy} />) :
        id === 'moons' ? <circle cx={REFLECTIONS[0].at[0]} cy={REFLECTIONS[0].at[1]} r={REFLECTIONS[0].radius} /> :
        <polygon points={line.map((point) => point.join(',')).join(' ')} />}
    </g>
  </svg>;
}

function Timeline({ scene, frame, locale, disabled, seek }: {
  scene: Scene; frame: Frame; locale: Locale; disabled: boolean; seek(time: number): void;
}) {
  const [drag, setDrag] = useState<number>();
  const { from, to } = scene;
  const shown = drag ?? frame.time;
  const percent = (time: number) => 100 * (time - from) / (to - from) + '%';
  return <div className="timeline">
    <span className="time">{clock(shown)}</span>
    <div className="track">
      <div className="rail"><div style={{ width: percent(shown) }} /></div>
      <input type="range" aria-label={messages[locale].timeline} min={from} max={to} step="any" value={shown}
        disabled={disabled} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(e.currentTarget.valueAsNumber); }}
        onChange={(e) => drag === undefined ? seek(e.target.valueAsNumber) : setDrag(e.target.valueAsNumber)}
        onPointerUp={(e) => { seek(e.currentTarget.valueAsNumber); setDrag(undefined); }} onPointerCancel={() => setDrag(undefined)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            seek(shown + (e.key === 'ArrowRight' ? STEP : -STEP));
          }
        }} />
      {scene.markers.map((at) => {
        const label = translate(messages, locale, 'jump', { p0: at });
        return <button key={at} disabled={disabled} aria-label={label} title={label} style={{ left: percent(at) }}
          onClick={() => seek(at)} data-passed={at <= shown} />;
      })}
    </div>
    <span className="time">{clock(to)}</span>
  </div>;
}

export type Selection = { id: EncounterId; changed?: boolean; fixed?: View };
type Props = {
  selection: Selection; setSelection(selection: Selection): void;
  locale: Locale; live: boolean; setLive(live: boolean): void; browse(by: number): void;
  showLibrary(): void; recording: boolean; setRecording(recording: boolean): void;
};
export function Viewer({ selection, setSelection, locale, live, setLive, browse, showLibrary, recording, setRecording }: Props) {
  const { id, fixed, changed = false } = selection;
  const t = messages[locale];
  const { name, place, hint, summary } = descriptions[id][locale];
  const main = useRef<HTMLElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const mountPoint = useRef<HTMLDivElement>(null);
  const driver = useRef<ReturnType<typeof mount>>(null);
  const stopRecording = useRef<() => void>(null);
  const [preset, setPreset] = useState<typeof presets[number]>('fit');
  const [room, setRoom] = useState<Size>();
  const [webgl, setWebgl] = useState(false);
  const [guides, setGuides] = useState(false);
  const setFixed = (view?: View) => setSelection({ id, changed, fixed: view });
  const [loop, setLoop] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [full, setFull] = useState(false);
  const [error, setError] = useState(false);
  const size = preset === 'fit' ? room ?? sizes.desktop : sizes[preset];
  const scene = useMemo(() => sceneAt(id, size, webgl, changed), [id, size, webgl, changed]);
  const [frame, setFrame] = useState(() => initialFrame(scene));
  const previous = useRef<string>(null);
  const { view, phase, playing, time } = frame;
  const failed = phase === 'failed' || phase === 'noCodec';
  const ready = phase === 'ready' || phase === 'still';
  const blocked = recording || failed;
  const canRecord = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;

  useEffect(() => {
    const life = createLifetime(liveRunner);
    const resize = life.slot();
    // All pixels of the screen, but for an odd one, which no film can have.
    const measure = () => {
      const room = sizeOf(screen.current!);
      if (!room.width || !room.height) return;
      const ratio = window.devicePixelRatio;
      const [width, height] = [room.width, room.height].map((side) => 2 * Math.floor(side * ratio / 2) / ratio);
      resize.arm(100, () => setRoom((before) => before?.width === width && before.height === height && before.ratio === ratio ? before : { width, height, ratio }));
    };
    const observer = new ResizeObserver(measure);
    if (!recording) {
      observer.observe(screen.current!);
      watchScreen(life, measure);
    }
    life.defer(() => observer.disconnect());
    life.listen(document, 'fullscreenchange', () => setFull(!!document.fullscreenElement));
    return life.close;
  }, [recording]);
  const onFrame = useEffectEvent((next: Frame) => {
    if (recording && ((!next.playing && !live) || next.phase === 'failed' || next.phase === 'noCodec')) stopRecording.current?.();
    setFrame(next);
  });
  const setup = useEffectEvent((canvas: HTMLCanvasElement) => {
    const visit = [id, changed, live].join('/');
    const opening = previous.current === null && id === 'veins' && !live;
    const entering = previous.current !== visit;
    const at = opening ? scene.markers[1] : entering ? scene.from : Math.min(scene.to, time);
    const autoplay = entering ? !opening : playing;
    previous.current = visit;
    const made = mount(canvas, fixed && !live ? { ...scene, stage: { ...scene.stage, view: fixed } } : scene, live, at, autoplay, onFrame);
    made.options.speed = speed;
    made.options.loop = loop;
    return made;
  });
  // A live map can resize in place. Keep the visit (including half-finished gestures) across window and full-screen changes.
  const session = live ? [id, changed, webgl].join('/') : scene;
  const measured = !!room || preset !== 'fit';
  useLayoutEffect(() => {
    if (!measured) return;
    const canvas = document.createElement('canvas');
    canvas.tabIndex = live ? 0 : -1;
    mountPoint.current!.replaceChildren(canvas);
    const made = setup(canvas);
    driver.current = made;
    return () => {
      stopRecording.current?.();
      made.close();
      canvas.remove();
      driver.current = null;
    };
  }, [session, fixed, refresh, measured]);
  useLayoutEffect(() => { driver.current?.map?.resize(scene); }, [scene]);
  useEffect(() => {
    if (driver.current) Object.assign(driver.current.options, { speed, loop: loop && !recording });
  }, [speed, loop, recording]);
  const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : main.current?.requestFullscreen();
  const seek = (at: number, resume = false) => driver.current?.seek(at, resume);
  const toggle = () => driver.current?.toggle();
  const key = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.altKey || event.ctrlKey || document.querySelector('dialog[open]')) return;
    if (event.target instanceof HTMLElement && event.target.closest('input,select,textarea')) return;
    if (event.key.toLowerCase() === 'f' && !recording) void fullscreen();
    if (live || blocked) return;
    if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      toggle();
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      seek(time + (event.key === 'ArrowRight' ? STEP : -STEP));
    }
  });
  useEffect(() => {
    const press = (e: KeyboardEvent) => key(e);
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  function saveImage() {
    driver.current?.capture((blob) => {
      if (blob) download(blob, `${id}-${time.toFixed(2)}.png`);
      setError(!blob);
    });
  }
  function video() {
    if (recording) return stopRecording.current?.();
    const canvas = mountPoint.current?.querySelector('canvas');
    if (!canvas) return;
    try {
      stopRecording.current = record(canvas, id, (ok) => {
        stopRecording.current = null;
        setRecording(false);
        setError(!ok);
      });
      setRecording(true);
      if (!live && !playing) toggle();
    } catch (cause) {
      console.error(cause);
      setError(true);
    }
  }

  const fixedPanel = useRef<HTMLDialogElement>(null);
  const selectMode = (value: boolean) => { if (value !== live) { setFixed(); setLive(value); } };
  const fullLabel = full ? t.exit : t.full;
  // On the land that they leave, these two are woken in another way.
  const again: Readonly<Partial<Record<EncounterId, string>>> = { army: t.iceHint, deer: t.deerHint };
  const liveHint = ((live ? frame.changed : changed) && again[id]) || hint;
  return (
    <main ref={main}>
      <header className="top">
        <div className="identity">
          <button className="mobile" title={t.library} aria-label={t.library} onClick={showLibrary}><List /></button>
          <div className="scene-name">
            <h2>{name}</h2><span><MapPin />{place}</span>
            <p>{summary}</p>
          </div>
          <div className="pair">
            <button aria-label={t.previous} title={t.previous} disabled={recording} onClick={() => browse(-1)}><ChevronLeft /></button>
            <button aria-label={t.next} title={t.next} disabled={recording} onClick={() => browse(1)}><ChevronRight /></button>
          </div>
        </div>
        <div className="modes">
          <button aria-pressed={!live} disabled={recording} onClick={() => selectMode(false)}><Film />{t.preview}</button>
          <button aria-pressed={live} disabled={recording} onClick={() => selectMode(true)}><MousePointer2 />{t.live}</button>
        </div>
        <div className="actions">
          <button onClick={saveImage} aria-label={t.shot} title={t.shot} disabled={!ready}><Camera /><span>{t.shot}</span></button>
          <button className="record" data-active={recording} onClick={video} disabled={(!ready && !recording) || !canRecord}
            title={canRecord ? recording ? t.stop : t.record : t.noVideo} aria-label={recording ? t.stop : t.record}>
            {recording ? <Square /> : <Circle />}<span>{recording ? t.stop : t.record}</span>
          </button>
        </div>
      </header>
      <section className="stage">
        <div className="toolbar">
          <Picker label={t[preset]} title={t.screen} icon={preset === 'phone' ? <Smartphone /> : preset === 'fit' ? <Expand /> : <Monitor />}
            disabled={recording} value={preset} change={(value) => setPreset(presets.find((p) => p === value) ?? 'fit')}>
            {presets.map((p) => <option key={p} value={p}>{t[p]}{p !== 'fit' && ` · ${sizes[p].width} × ${sizes[p].height} @${sizes[p].ratio}x`}</option>)}
          </Picker>
          <Picker title={t.renderer} icon={<Layers />} label={webgl ? 'WebGL' : t.auto} value={webgl ? 'webgl' : 'auto'}
            change={(v) => setWebgl(v === 'webgl')} disabled={recording}><option value="auto">{t.auto} · WebGPU / WebGL</option><option value="webgl">WebGL</option></Picker>
          {!live && <button className="switch" title={t.camera} aria-pressed={!!fixed} disabled={recording}
            onClick={() => setFixed(fixed ? undefined : view)}><Focus />{fixed ? t.fixed : t.follow}</button>}
          {changesLand(id) && <button className="switch" title={t.terrain} aria-pressed={changed} disabled={recording}
            onClick={() => setSelection({ id, changed: !changed })}>{changed ? t.changed : t.original}</button>}
          <span className="stretch" />
          {live && isTarget(id) && <button className="switch" title={t.guides} aria-label={t.guides} aria-pressed={guides} onClick={() => setGuides(!guides)}><Scan /></button>}
          <span className="pixels">{Math.round(size.width * size.ratio)} × {Math.round(size.height * size.ratio)} · {Number(size.ratio.toFixed(2))}x</span>
          <button aria-label={fullLabel} title={fullLabel} disabled={recording} onClick={() => void fullscreen()}>{full ? <Minimize /> : <Maximize />}</button>
        </div>
        <div className="screen" ref={screen}>
          <div className="surface" style={preset === 'fit' ? { width: size.width, height: size.height } : { width: `min(100cqw, ${100 * size.width / size.height}cqh)`, aspectRatio: size.width / size.height }}>
            <div className="mount" aria-label={name} ref={mountPoint} />
            {live && guides && isTarget(id) && !frame.active && <Guides id={id} frame={frame} size={size} />}
          </div>
          {phase !== 'ready' && <div className={failed || phase === 'loading' ? 'notice cover' : 'notice'} role="status">
            {!failed && phase !== 'still' && <i className="spinner" />}{t[phase]}
            {failed && <button onClick={() => setRefresh(refresh + 1)}><RotateCcw />{t.retry}</button>}
          </div>}
          {error && <button className="notice" onClick={() => setError(false)}>{t.captureError}<X /></button>}
        </div>
        <div className="deck">
          {live ? <div className="interact">
            <span><MousePointer2 />{t.gestures}</span>
            <div className="cluster">
              <button title={t.zoomOut} aria-label={t.zoomOut} onClick={() => driver.current?.map?.zoom(.66)}><Minus /></button>
              <button title={t.zoomIn} aria-label={t.zoomIn} onClick={() => driver.current?.map?.zoom(1.5)}><Plus /></button>
              <button title={t.locate} aria-label={t.locate} onClick={() => driver.current?.map?.locate()}><LocateFixed />{t.locate}</button>
              <button title={t.reset} aria-label={t.reset} disabled={recording} onClick={() => setRefresh(refresh + 1)}><RotateCcw />{t.reset}</button>
            </div>
          </div> : <>
            <Timeline key={id} scene={scene} frame={frame} locale={locale} disabled={blocked} seek={seek} />
            <div className="transport">
              <div className="cluster">
                <button title={t.restart} aria-label={t.restart} disabled={blocked} onClick={() => seek(scene.from, true)}><RotateCcw /></button>
                <button title={t.loop} aria-label={t.loop} aria-pressed={loop} disabled={recording} onClick={() => setLoop(!loop)}><Repeat /></button>
              </div>
              <div className="cluster play">
                <button title={t.back} aria-label={t.back} disabled={blocked || time <= scene.from} onClick={() => seek(time - STEP)}><StepBack /></button>
                <button className="primary" aria-label={playing ? t.pause : t.play} title={playing ? t.pause : t.play} disabled={blocked} onClick={toggle}>{playing ? <Pause /> : <Play />}</button>
                <button title={t.forward} aria-label={t.forward} disabled={blocked || time >= scene.to} onClick={() => seek(time + STEP)}><StepForward /></button>
              </div>
              <Picker title={t.speed} label={speed + '×'} value={String(speed)} change={(value) => setSpeed(Number(value))} disabled={recording}>
                {speeds.map((value) => <option value={value} key={value}>{value}×</option>)}
              </Picker>
            </div>
          </>}
        </div>
      </section>
      <div className="hint"><Lightbulb /><strong>{t.hint}</strong><span>{liveHint}</span></div>
      <footer className="status">
        <span><b className={ready ? 'online' : ''} />{frame.backend ?? 'GPU'}</span>
        <span>{(playing || live) && frame.fps ? frame.fps : '—'} FPS</span>
        {live && <span className="activity">{frame.active ? t.activated + ' · ' + clock(time) : t.ready}</span>}
        <span className="stretch" />
        <button title={t.position} aria-label={t.position} disabled={live || recording} onClick={() => {
          if (playing) toggle();
          fixedPanel.current?.querySelector('form')?.reset();
          fixedPanel.current?.showModal();
        }}>
          <Crosshair />{view.east.toFixed(1)}, {view.north.toFixed(1)}<span>×{view.scale.toFixed(2)}</span>{!live && <Settings2 />}
        </button>
        <span className="slug">{id}</span>
      </footer>
      <dialog ref={fixedPanel} aria-label={t.fixed}>
        <header><h2>{t.fixed}</h2><button aria-label={t.close} onClick={() => fixedPanel.current?.close()}><X /></button></header>
        <form onSubmit={(e) => {
          e.preventDefault();
          fixedPanel.current?.close();
          const data = new FormData(e.currentTarget);
          setFixed({ east: Number(data.get('east')), north: Number(data.get('north')), scale: Number(data.get('scale')) });
        }}>
          {(['east', 'north', 'scale'] as const).map((field) => <label key={field}>
            {field === 'scale' ? t.scale : field === 'east' ? 'X' : 'Y'}
            <input type="number" required name={field} min={field === 'scale' ? .05 : SCROLL[field === 'east' ? 0 : 1]}
              max={field === 'scale' ? 128 : SCROLL[field === 'east' ? 2 : 3]}
              step="any" defaultValue={view[field].toFixed(3)} />
          </label>)}
          <button className="record">{t.apply}</button>
        </form>
      </dialog>
    </main>
  );
}

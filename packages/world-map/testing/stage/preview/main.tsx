import { DEFAULT_LOCALE, localeFromLanguageTag, parseLocale, type Locale } from '@daoyuan/i18n/core';
import { Check, Keyboard, Languages, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { EncounterId } from '../../../src/ui/art/encounters';
import { descriptions } from '../../../src/ui/chart/messages';
import { messages } from './messages';
import { groups, scenes, thumbnail } from './scenes';
import { Viewer, type Selection } from './viewer';
import mark from './mark.svg';
import './style.css';

const query = new URLSearchParams(location.search);
const first = scenes.find((id) => id === query.get('scene')) ?? scenes[0];
const artwork = new Map(scenes.map((id) => [id, thumbnail(id)]));
const filters = ['all', 'wonders', 'encounters'] as const;

function App() {
  const [locale, setLocale] = useState<Locale>(parseLocale(query.get('lang')) ?? localeFromLanguageTag(navigator.language) ?? DEFAULT_LOCALE);
  const [selection, setSelection] = useState<Selection>({ id: first });
  const { id: scene } = selection;
  const [live, setLive] = useState(query.get('mode') === 'live');
  const [group, setGroup] = useState<typeof filters[number]>('all');
  const [search, setSearch] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [recording, setRecording] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const t = messages[locale];
  const found = (group === 'all' ? scenes : groups[group]).filter((id) => {
    const { en, zh } = descriptions[id];
    return [id, en.name, en.place, zh.name, zh.place].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  const select = (id: EncounterId) => {
    if (recording) return;
    setSelection({ id });
    setDrawer(false);
  };
  const browse = (by: number) => {
    const list = found.length ? found : scenes;
    const index = list.indexOf(scene);
    select(list[index < 0 ? (by > 0 ? 0 : list.length - 1) : (index + by + list.length) % list.length]);
  };
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = descriptions[scene][locale].name + ' · ' + t.title;
    const url = new URL(location.href);
    url.searchParams.set('scene', scene);
    url.searchParams.set('lang', locale);
    if (live) url.searchParams.set('mode', 'live');
    else url.searchParams.delete('mode');
    history.replaceState(null, '', url);
  }, [scene, live, locale, t]);
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }); }, [scene, group, drawer]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawer(false);
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement || document.querySelector('dialog[open]') || document.fullscreenElement) return;
      e.preventDefault();
      input.current?.focus();
      if (document.activeElement !== input.current) {
        setDrawer(true);
        requestAnimationFrame(() => input.current?.focus());
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div className="app" data-drawer={drawer}>
      {drawer && <button className="scrim" aria-label={t.close} onClick={() => setDrawer(false)} />}
      <aside aria-label={t.library}>
        <header className="brand">
          <img src={mark} alt="" width="36" height="36" />
          <h1>{t.title}</h1><span className="count">{scenes.length}</span>
          <button className="mobile" aria-label={t.close} onClick={() => setDrawer(false)}><X /></button>
        </header>
        <div className="search">
          <Search />
          <input ref={input} placeholder={t.search} aria-label={t.search} value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && found.length) select(found[0]);
              if (e.key === 'Escape') setSearch('');
            }} />
          {search ? <button aria-label={t.clear} onClick={() => setSearch('')}><X /></button> : <kbd>/</kbd>}
        </div>
        <nav className="filters" aria-label={t.library}>
          {filters.map((filter) => <button key={filter} aria-pressed={filter === group} onClick={() => setGroup(filter)}>{t[filter]}</button>)}
        </nav>
        <div className="library">
          {found.map((id) => {
            const { name, place } = descriptions[id][locale];
            const tile = artwork.get(id);
            return <button key={id} ref={scene === id ? active : undefined} aria-current={scene === id} disabled={recording}
              title={name + ' · ' + id} onClick={() => select(id)}>
              <span className="thumb">{tile && <img loading="lazy" src={tile.url} alt="" style={{ objectPosition: tile.position, transformOrigin: tile.position }} />}</span>
              <span className="caption"><strong>{name}</strong><small>{place}</small></span>
              {scene === id && <Check />}
            </button>;
          })}
          {!found.length && <p>{t.empty}</p>}
        </div>
        <footer>
          <button onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}><Languages />{t.language}</button>
          <button onClick={() => help.current?.showModal()} title={t.keys} aria-label={t.keys}><Keyboard /></button>
        </footer>
      </aside>
      <Viewer selection={selection} setSelection={setSelection} live={live} setLive={setLive} locale={locale} browse={browse} showLibrary={() => setDrawer(true)}
        recording={recording} setRecording={setRecording} />
      <dialog ref={help} aria-label={t.keys}>
        <header><h2>{t.keys}</h2><button onClick={() => help.current?.close()} aria-label={t.close}><X /></button></header>
        {[[t.focus, '/'], [t.toggle, 'Space'], [t.leftRight, '←  →'], [t.expand, 'F']].map(([label, key]) =>
          <p key={key}>{label}<kbd>{key}</kbd></p>)}
      </dialog>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

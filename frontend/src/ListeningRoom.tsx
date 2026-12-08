import { flushSync } from 'react-dom';
import { createPortal } from 'react-dom';
import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  COVER_PLACEHOLDER, EMPTY_COPY, NAVY, collapsedTransform, failureReason, moveSelection, openTiming,
  shouldReload, spineLabel, spineStyle, startOpen, stepOpen, type OpenMotion, type RoomEntry,
} from './room';

export type ShellPhase = 'pull' | 'expand' | 'facade' | 'bench';

function prefersReduced() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function Decor() {
  const style = { opacity: 0.28, width: 'min(16vw, 18%)', maxWidth: '18vw', pointerEvents: 'none' as const, zIndex: 0 };
  return <>
    <div className="room-decor room-chair" aria-hidden="true" style={style}><span className="back"/><span className="seat"/><span className="leg a"/><span className="leg b"/></div>
    <div className="room-decor room-table" aria-hidden="true" style={style}><span className="platter"/><span className="plinth"/><span className="arm"/></div>
  </>;
}

export function ListeningRoom<T extends { id: string }>({ entries, currentId, pending, shellRef, onPrepare, onCommit, onShell, onLibrary }: {
  entries: RoomEntry[];
  currentId: string;
  pending: boolean;
  shellRef: RefObject<HTMLElement | null>;
  onPrepare: (id: string, isCancelled: () => boolean) => Promise<T | 'same' | 'cancelled'>;
  onCommit: (project: T) => void;
  onShell: (phase: ShellPhase) => void;
  onLibrary: () => void;
}) {
  const [picked, setPicked] = useState(currentId);
  const [motion, setMotion] = useState<OpenMotion>({ phase: 'home', overlay: false, pull: false, scale: false, message: '' });
  const [opening, setOpening] = useState(false);
  const selected = entries.some(entry => entry.projectId === picked) ? picked : (entries.find(entry => entry.projectId === currentId)?.projectId ?? entries[0]?.projectId ?? '');
  const selectedIndex = Math.max(0, entries.findIndex(entry => entry.projectId === selected));
  const selectedEntry = entries[selectedIndex];
  const phaseRef = useRef<'home' | 'opening'>('home');
  const runRef = useRef(0);
  const cancelRef = useRef<((reason: 'esc' | 'overlay') => void) | null>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const spineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const coverRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const anims = useRef<Animation[]>([]);
  const openRef = useRef<(id: string, source: HTMLElement | null) => void>(() => {});

  useLayoutEffect(() => {
    document.documentElement.dataset.room = 'facade';
    return () => {
      delete document.documentElement.dataset.room;
      document.getElementById('basstrace-room-fly')?.remove();
    };
  }, []);

  function stopAnims() {
    anims.current.forEach(animation => { try { animation.cancel(); } catch { /* already finished */ } });
    anims.current = [];
  }
  function clearShell() {
    const shell = shellRef.current;
    if (!shell) return;
    shell.style.transform = '';
    shell.style.opacity = '';
    shell.style.transformOrigin = '';
  }
  function flyNode() {
    const existing = document.getElementById('basstrace-room-fly');
    if (existing) return existing as HTMLDivElement;
    const fly = document.createElement('div');
    fly.id = 'basstrace-room-fly';
    fly.className = 'room-fly';
    fly.hidden = true;
    document.body.appendChild(fly);
    return fly;
  }
  function removeFly() {
    document.getElementById('basstrace-room-fly')?.remove();
  }
  function track(animation: Animation) {
    anims.current.push(animation);
    return animation;
  }

  function buildFly(entry: RoomEntry, rect: DOMRect, color: string) {
    const fly = flyNode();
    if (!fly) return null;
    fly.replaceChildren();
    fly.hidden = false;
    fly.setAttribute('aria-hidden', 'true');
    fly.style.left = `${rect.left}px`;
    fly.style.top = `${rect.top}px`;
    fly.style.width = `${rect.width}px`;
    fly.style.height = `${rect.height}px`;
    fly.style.opacity = '1';
    fly.style.transform = 'none';
    const vinyl = document.createElement('div');
    vinyl.className = 'vinyl';
    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = entry.title;
    vinyl.appendChild(label);
    const sleeve = document.createElement('div');
    sleeve.className = 'sleeve';
    sleeve.style.background = COVER_PLACEHOLDER;
    sleeve.style.setProperty('--spine', color);
    const title = document.createElement('div');
    title.className = 'cover-title';
    title.textContent = entry.title;
    sleeve.appendChild(title);
    fly.append(vinyl, sleeve);
    return { vinyl, sleeve };
  }

  async function openEntry(id: string, source: HTMLElement | null) {
    if (phaseRef.current !== 'home' || !id) return;
    const token = ++runRef.current;
    const alive = () => token === runRef.current && phaseRef.current === 'opening';
    phaseRef.current = 'opening';
    const reduce = prefersReduced();
    const timing = openTiming(reduce);
    let current = startOpen(reduce);
    const entry = entriesRef.current.find(item => item.projectId === id);
    const rect = source?.getBoundingClientRect();
    const color = spineStyle(Math.max(0, entriesRef.current.findIndex(item => item.projectId === id))).background;
    const armedAt = performance.now();

    const home = () => {
      stopAnims();
      removeFly();
      clearShell();
      current = stepOpen(current, 'cancel');
      phaseRef.current = 'home';
      flushSync(() => {
        setMotion(current);
        setOpening(false);
        onShell('facade');
      });
      const index = entriesRef.current.findIndex(item => item.projectId === selectedRef.current);
      spineRefs.current[index]?.focus();
    };
    const fail = (detail: string) => {
      if (token !== runRef.current) return;
      stopAnims();
      removeFly();
      clearShell();
      current = stepOpen(current, 'fail', detail);
      phaseRef.current = 'home';
      flushSync(() => {
        setMotion(current);
        setOpening(false);
        onShell('facade');
      });
    };
    cancelRef.current = reason => {
      if (phaseRef.current !== 'opening') return;
      if (reason === 'overlay' && performance.now() - armedAt < 280) return;
      runRef.current += 1;
      home();
    };

    flushSync(() => {
      setMotion(current);
      setOpening(true);
      onShell('pull');
    });

    const parts = !reduce && rect && entry ? buildFly(entry, rect, color) : null;
    try {
      const pullDone = parts && timing.pullVinyl
        ? Promise.all([
          track(parts.vinyl.animate([{ transform: 'translateX(8%)' }, { transform: 'translateX(64%)' }], { duration: timing.pull, easing: timing.easing, fill: 'forwards' })).finished,
          track(parts.sleeve.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-9deg)' }], { duration: timing.pull, easing: timing.easing, fill: 'forwards' })).finished,
        ]).then(() => true, () => false)
        : Promise.resolve(true);
      const loaded = await onPrepare(id, () => !alive());
      if (!alive()) return;
      if (loaded === 'cancelled') { home(); return; }
      const pulled = await pullDone;
      if (!alive()) return;
      if (!pulled) { home(); return; }
      current = reduce ? current : stepOpen(current, 'tick');
      const project = loaded === 'same' ? null : loaded;
      flushSync(() => {
        if (project && shouldReload({ same: false, cancelled: !alive(), failed: false })) onCommit(project);
        setMotion(current);
        onShell('expand');
      });
      const shell = shellRef.current;
      if (shell) {
        shell.style.opacity = '0';
        if (timing.scale && rect) {
          const collapsed = collapsedTransform(rect, { width: window.innerWidth, height: window.innerHeight });
          shell.style.transformOrigin = '0 0';
          shell.style.transform = collapsed;
          const zoom = track(shell.animate(
            [{ transform: collapsed, opacity: 0 }, { transform: collapsed, opacity: 1, offset: 0.35 }, { transform: 'none', opacity: 1 }],
            { duration: timing.zoom, easing: timing.easing, fill: 'forwards' },
          ));
          const fly = document.getElementById('basstrace-room-fly');
          if (fly) track(fly.animate([{ opacity: 1 }, { opacity: 0 }], { duration: timing.zoom * 0.6, easing: 'ease-out', fill: 'forwards' }));
          const ok = await zoom.finished.then(() => true, () => false);
          if (!alive()) return;
          if (!ok) { home(); return; }
        } else {
          const fade = track(shell.animate([{ opacity: 0 }, { opacity: 1 }], { duration: timing.fade, easing: 'linear', fill: 'forwards' }));
          const ok = await fade.finished.then(() => true, () => false);
          if (!alive()) return;
          if (!ok) { home(); return; }
        }
      }
      if (!alive()) return;
      stepOpen(current, 'tick');
      stopAnims();
      removeFly();
      clearShell();
      phaseRef.current = 'home';
      setOpening(false);
      flushSync(() => onShell('bench'));
    } catch (error) {
      if (!alive()) return;
      fail(failureReason(error instanceof Error ? error.message : String(error)).replace(/^打开失败：/, ''));
    }
  }

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && phaseRef.current === 'opening') {
        event.preventDefault();
        event.stopPropagation();
        cancelRef.current?.('esc');
        return;
      }
      if (phaseRef.current !== 'home') return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.room-empty')) return;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const list = entriesRef.current;
      const index = Math.max(0, list.findIndex(entry => entry.projectId === selectedRef.current));
      const next = moveSelection(index, list.length, event.key);
      if (next !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (next !== index) setPicked(list[next].projectId);
        spineRefs.current[next]?.focus();
        return;
      }
      if (event.key === 'Enter' && list.length) {
        const inRoom = target?.closest('.listening-room') || document.activeElement === document.body;
        if (!inRoom) return;
        event.preventDefault();
        event.stopPropagation();
        const entry = list[index];
        if (entry) openRef.current(entry.projectId, spineRefs.current[index] ?? coverRefs.current[index]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  openRef.current = (id, source) => { void openEntry(id, source); };

  const empty = !pending && entries.length === 0;
  const portal = opening && typeof document !== 'undefined'
    ? createPortal(<button type="button" className="room-overlay" aria-label="取消打开" onPointerDown={() => cancelRef.current?.('overlay')}/>, document.body)
    : null;

  return <div className={motion.phase === 'expand' ? 'listening-room is-dim' : 'listening-room'} data-room="facade" data-empty={empty ? 'true' : 'false'} data-pending={pending ? 'true' : 'false'}>
    <Decor/>
    {empty ? <p className="room-empty"><button type="button" onClick={onLibrary}>{EMPTY_COPY}</button></p> : <div className="room-stage">
      <div className="room-wall" role="listbox" aria-label="墙面封面" aria-orientation="horizontal">
        {entries.map((entry, index) => {
          const ink = spineStyle(index);
          const on = entry.projectId === selected;
          return <button
            key={entry.projectId}
            type="button"
            role="option"
            className="room-cover"
            ref={node => { coverRefs.current[index] = node; }}
            aria-selected={on}
            title={entry.title}
            style={{ background: COVER_PLACEHOLDER, ['--spine' as string]: ink.background }}
            onClick={event => { setPicked(entry.projectId); void openEntry(entry.projectId, event.currentTarget); }}
          ><span className="cover-title" style={{ color: NAVY }}>{entry.title}</span></button>;
        })}
      </div>
      <p className="room-caption">{selectedEntry?.title ?? ''}</p>
    </div>}
    {!empty && <section className="room-rack" aria-label="碟脊架">
      <div className="room-spines" role="listbox" aria-label="歌单碟脊" aria-orientation="horizontal">
        {entries.map((entry, index) => {
          const ink = spineStyle(index);
          const on = entry.projectId === selected;
          return <button
            key={entry.projectId}
            type="button"
            role="option"
            className="room-spine"
            ref={node => { spineRefs.current[index] = node; }}
            aria-selected={on}
            title={entry.title}
            tabIndex={on ? 0 : -1}
            style={{ background: ink.background, color: ink.color, minWidth: 28, ['--spine' as string]: ink.background, ['--spine-fg' as string]: ink.color }}
            onClick={event => { setPicked(entry.projectId); void openEntry(entry.projectId, event.currentTarget); }}
          ><span className="spine-title" style={{ writingMode: 'vertical-rl' }}>{spineLabel(entry.title)}</span></button>;
        })}
      </div>
      <div className="room-shelf" aria-hidden="true"/>
    </section>}
    {motion.message && <p className="room-toast" role="alert"><strong>打开失败：</strong>{motion.message.replace(/^打开失败：/, '')}</p>}
    {portal}
  </div>;
}

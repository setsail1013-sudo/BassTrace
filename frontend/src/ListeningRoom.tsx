import { flushSync } from 'react-dom';
import { createPortal } from 'react-dom';
import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  EMPTY_COPY, collapsedTransform, failureReason, moveSelection, openTiming,
  shouldReload, spineLabel, startOpen, stepOpen, type OpenMotion, type RoomEntry,
} from './room';

export type ShellPhase = 'pull' | 'expand' | 'facade' | 'bench';

function prefersReduced() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const ROOM = '/room';
/** Extra slide, in the 241px disc's own width, during the 180ms pull. The cover stays put. */
const VINYL_PULL = 64 / 241;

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
  const [view, setView] = useState<'shelf' | 'wall'>('shelf');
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
  const frameRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLButtonElement>(null);
  const vinylRef = useRef<HTMLImageElement>(null);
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
    frameRef.current?.classList.remove('is-flying');
  }
  function track(animation: Animation) {
    anims.current.push(animation);
    return animation;
  }

  function buildFly(coverBox: DOMRect, vinylBox: DOMRect) {
    const fly = flyNode();
    const left = Math.min(coverBox.left, vinylBox.left);
    const top = Math.min(coverBox.top, vinylBox.top);
    const right = Math.max(coverBox.right, vinylBox.right);
    const bottom = Math.max(coverBox.bottom, vinylBox.bottom);
    fly.replaceChildren();
    fly.hidden = false;
    fly.setAttribute('aria-hidden', 'true');
    fly.style.left = `${left}px`;
    fly.style.top = `${top}px`;
    fly.style.width = `${right - left}px`;
    fly.style.height = `${bottom - top}px`;
    fly.style.opacity = '1';
    fly.style.transform = 'none';
    const vinyl = document.createElement('img');
    vinyl.className = 'fly-vinyl';
    vinyl.alt = '';
    vinyl.src = `${ROOM}/vinyl-full.png`;
    vinyl.style.left = `${vinylBox.left - left}px`;
    vinyl.style.top = `${vinylBox.top - top}px`;
    vinyl.style.width = `${vinylBox.width}px`;
    vinyl.style.height = `${vinylBox.height}px`;
    const sleeve = document.createElement('img');
    sleeve.className = 'fly-sleeve';
    sleeve.alt = '';
    sleeve.src = `${ROOM}/cover-night-practice.png`;
    sleeve.style.left = `${coverBox.left - left}px`;
    sleeve.style.top = `${coverBox.top - top}px`;
    sleeve.style.width = `${coverBox.width}px`;
    sleeve.style.height = `${coverBox.height}px`;
    fly.append(vinyl, sleeve);
    frameRef.current?.classList.add('is-flying');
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
    const coverBox = coverRef.current?.getBoundingClientRect();
    const vinylBox = vinylRef.current?.getBoundingClientRect();
    const rect = coverBox && vinylBox ? {
      left: Math.min(coverBox.left, vinylBox.left),
      top: Math.min(coverBox.top, vinylBox.top),
      width: Math.max(coverBox.right, vinylBox.right) - Math.min(coverBox.left, vinylBox.left),
      height: Math.max(coverBox.bottom, vinylBox.bottom) - Math.min(coverBox.top, vinylBox.top),
    } : source?.getBoundingClientRect();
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

    const parts = !reduce && coverBox && vinylBox && entry ? buildFly(coverBox, vinylBox) : null;
    try {
      const pullDone = parts && timing.pullVinyl
        ? track(parts.vinyl.animate(
          [{ transform: 'translateX(0)' }, { transform: `translateX(${vinylBox ? vinylBox.width * VINYL_PULL : 0}px)` }],
          { duration: timing.pull, easing: timing.easing, fill: 'forwards' },
        )).finished.then(() => true, () => false)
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
        if (entry) openRef.current(entry.projectId, coverRef.current);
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
    <div className="room-frame" ref={frameRef} data-view={view}>
      <img className="room-bg" src={`${ROOM}/room-background.png`} alt="" />
      <img className="room-shadow" src={`${ROOM}/album-shadow.png`} alt="" />
      {!empty && <>
        <img className="room-vinyl" ref={vinylRef} src={`${ROOM}/vinyl-full.png`} alt="" />
        <button
          type="button"
          className="room-cover"
          ref={coverRef}
          aria-label={selectedEntry ? `打开 ${selectedEntry.title}` : '打开'}
          onClick={() => { if (selectedEntry) void openEntry(selectedEntry.projectId, coverRef.current); }}
        ><img src={`${ROOM}/cover-night-practice.png`} alt="" /></button>
        <button type="button" className="room-hit room-hit-wall" aria-pressed={view === 'wall'} aria-label="Wall" onClick={() => setView('wall')}/>
        <button type="button" className="room-hit room-hit-shelf" aria-pressed={view === 'shelf'} aria-label="Shelf" onClick={() => setView('shelf')}/>
        <button type="button" className="room-hit room-hit-library" aria-label="曲库" onClick={onLibrary}/>
        <button type="button" className="room-hit room-hit-lists" aria-label="歌单" onClick={() => { setView('shelf'); spineRefs.current[selectedIndex]?.focus(); }}/>
        <div className="room-spines" role="listbox" aria-label="歌单碟脊" aria-orientation="horizontal">
          {entries.map((entry, index) => {
            const on = entry.projectId === selected;
            return <button
              key={entry.projectId}
              type="button"
              role="option"
              className="room-spine"
              ref={node => { spineRefs.current[index] = node; }}
              aria-selected={on}
              aria-label={entry.title}
              title={entry.title}
              tabIndex={on ? 0 : -1}
              onClick={() => { setPicked(entry.projectId); void openEntry(entry.projectId, coverRef.current); }}
            ><span className="spine-title">{spineLabel(entry.title)}</span></button>;
          })}
        </div>
      </>}
      {empty && <p className="room-empty"><button type="button" onClick={onLibrary}>{EMPTY_COPY}</button></p>}
    </div>
    {motion.message && <p className="room-toast" role="alert"><strong>打开失败：</strong>{motion.message.replace(/^打开失败：/, '')}</p>}
    {portal}
  </div>;
}

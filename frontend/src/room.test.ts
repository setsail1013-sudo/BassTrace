import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ListeningRoom } from './ListeningRoom';
import {
  EMPTY_COPY, LIGHT_SPINE, NAVY, OPEN_EASE, PULL_MS, ZOOM_MS, collapsedTransform, failureReason,
  moveSelection, openTiming, roomCatalog, shouldReload, spineLabel, spineStyle, startOpen, stepOpen,
} from './room';

const css = readFileSync(new URL('./listening-room.css', import.meta.url), 'utf8');

test('spine labels truncate after six characters and colors keep navy text on the light spine', () => {
  assert.equal(spineLabel('夜行练习'), '夜行练习');
  assert.equal(spineLabel('周末演出备曲清单'), '周末演出备曲…');
  assert.equal(spineLabel('ABC'), 'ABC');
  const colors = [0, 1, 2, 3, 4, 5, 6].map(spineStyle);
  assert.deepEqual(colors.map(item => item.background), ['#0B2756', '#163A70', '#ACD4F5', '#C45C26', '#167047', '#6B4F2A', '#0B2756']);
  assert.equal(colors[2].background, LIGHT_SPINE);
  assert.equal(colors[2].color, NAVY);
  assert.equal(colors[0].color, '#FFFFFF');
});

test('catalog opens the demo without a playlist, orders playlist songs first, and does not mutate scores', () => {
  const demo = { id: 'demo', title: '夜行练习', artist: 'BassChart Studio', bassEvents: [{ id: 'kept' }], lyrics: [{ id: 'l', text: '原词' }] };
  const local = { id: 'local', title: '红色高跟鞋', artist: '', bassEvents: [{ id: 'local-bass' }] };
  const before = JSON.stringify([demo, local]);
  assert.deepEqual(roomCatalog([], []), []);
  assert.deepEqual(roomCatalog([], [demo]).map(entry => entry.projectId), ['demo']);
  assert.deepEqual(roomCatalog([{ id: 'pl', name: '排练', projectIds: ['local', 'missing', 'demo'] }], [demo, local]).map(entry => entry.projectId), ['local', 'demo']);
  assert.equal(roomCatalog([{ id: 'pl', name: '排练', projectIds: ['demo'] }], [demo, local])[1].playlistId, null);
  assert.equal(JSON.stringify([demo, local]), before);
});

test('open transition pulls then expands, and reduced motion never scales', () => {
  const full = openTiming(false);
  assert.equal(full.pull, PULL_MS);
  assert.equal(full.zoom, ZOOM_MS);
  assert.equal(full.total, 500);
  assert.equal(full.easing, OPEN_EASE);
  assert.equal(full.pullVinyl, true);
  assert.equal(full.scale, true);
  const reduce = openTiming(true);
  assert.equal(reduce.pull, 0);
  assert.equal(reduce.zoom, 0);
  assert.equal(reduce.scale, false);
  assert.equal(reduce.pullVinyl, false);
  assert.ok(reduce.fade > 0 && reduce.fade <= 200);
  assert.equal(startOpen(true).phase, 'fade');
  assert.equal(startOpen(true).pull, false);
  assert.equal(startOpen(true).scale, false);
  const opened = stepOpen(startOpen(false), 'tick');
  assert.equal(opened.phase, 'expand');
  assert.equal(opened.scale, true);
  assert.equal(opened.overlay, true);
  const done = stepOpen(opened, 'tick');
  assert.equal(done.phase, 'workbench');
  assert.equal(done.overlay, false);
  assert.equal(done.scale, false);
  assert.equal(done.pull, false);
});

test('cancel and load failure drop the overlay immediately and keep the score untouched', () => {
  const cancelled = stepOpen(startOpen(false), 'cancel');
  assert.equal(cancelled.phase, 'home');
  assert.equal(cancelled.overlay, false);
  assert.equal(cancelled.pull, false);
  assert.equal(cancelled.scale, false);
  const failed = stepOpen(startOpen(false), 'fail', '工程不存在');
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.overlay, false);
  assert.equal(failed.pull, false);
  assert.equal(failed.message, '打开失败：工程不存在');
  assert.equal(failureReason('Error: 本地服务没有响应'), '打开失败：本地服务没有响应');
  assert.equal(failureReason(''), '打开失败：本地服务没有响应');
  assert.equal(shouldReload({ same: true, cancelled: false, failed: false }), false);
  assert.equal(shouldReload({ same: false, cancelled: true, failed: false }), false);
  assert.equal(shouldReload({ same: false, cancelled: false, failed: true }), false);
  assert.equal(shouldReload({ same: false, cancelled: false, failed: false }), true);
  assert.equal(moveSelection(0, 3, 'ArrowRight'), 1);
  assert.equal(moveSelection(0, 3, 'ArrowLeft'), 0);
  assert.equal(moveSelection(1, 0, 'ArrowRight'), null);
});

test('collapsed transform is a scale from the cover and is not used for reduced motion', () => {
  const transform = collapsedTransform({ left: 100, top: 80, width: 150, height: 150 }, { width: 1000, height: 800 });
  assert.match(transform, /^translate\(.+px,.+px\) scale\(/);
  assert.equal(openTiming(true).scale, false);
});

test('facade markup is a full-bleed room: empty copy, spines, placeholders, and no app navigation', () => {
  const shell = { current: null };
  const idle = { onPrepare: async () => 'same' as const, onCommit: () => {}, onShell: () => {}, onLibrary: () => {}, shellRef: shell, pending: false };
  const empty = renderToStaticMarkup(createElement(ListeningRoom, { ...idle, entries: [], currentId: '' }));
  assert.match(empty, new RegExp(EMPTY_COPY));
  assert.match(empty, /data-empty="true"/);
  assert.doesNotMatch(empty, /room-spine|主导航|sidebar|class="nav/);
  const entries = roomCatalog([{ id: 'pl', name: '排练', projectIds: ['demo'] }], [
    { id: 'demo', title: '夜行练习' },
    { id: 'long', title: '周末演出备曲清单' },
    { id: 'ice', title: '浅色脊' },
  ]);
  const room = renderToStaticMarkup(createElement(ListeningRoom, { ...idle, entries, currentId: 'demo' }));
  assert.match(room, /data-room="facade"/);
  assert.match(room, /title="周末演出备曲清单"/);
  assert.match(room, /周末演出备曲…/);
  assert.match(room, /writing-mode:vertical-rl|writing-mode:vertical-rl/);
  assert.match(room, /min-width:28px/);
  assert.match(room, new RegExp(LIGHT_SPINE));
  assert.match(room, /#0B2756/);
  assert.match(room, /#E8E4DC/);
  assert.match(room, /opacity:0.28/);
  assert.match(room, /pointer-events:none/);
  assert.match(room, /max-width:18vw/);
  assert.match(room, /z-index:0/);
  assert.doesNotMatch(room, /主导航|sidebar|天气|demucs|上传/);
  assert.match(css, /translateY\(-8px\)/);
  assert.match(css, /outline:\s*2px solid #0B2756/);
  assert.match(css, /min-width:\s*28px/);
  assert.match(css, /writing-mode:\s*vertical-rl/);
  assert.match(css, /#626268/);
  assert.match(css, /#F3F1EC/);
  assert.match(css, /pointer-events:\s*none/);
  assert.match(css, /opacity:\s*0\.28/);
  assert.match(css, /max-width:\s*18vw/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /animation:\s*none/);
  assert.match(css, /cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/);
  assert.doesNotMatch(css, /@keyframes/);
});

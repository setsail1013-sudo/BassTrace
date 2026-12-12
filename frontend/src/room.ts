/** Listening-room facade: browse data and the open transition, with no score edits. */

export const SPINE_COLORS = ['#0B2756', '#163A70', '#ACD4F5', '#C45C26', '#167047', '#6B4F2A'] as const;
export const LIGHT_SPINE = '#ACD4F5';
export const NAVY = '#0B2756';
export const COVER_PLACEHOLDER = '#E8E4DC';
export const EMPTY_COPY = '还没有歌单，先去曲库建一个。';
export const OPEN_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const PULL_MS = 180;
export const ZOOM_MS = 320;
export const FADE_MS = 160;

export interface RoomProject { id: string; title: string; artist?: string }
export interface RoomPlaylist { id: string; name: string; projectIds: string[] }
export interface RoomEntry {
  projectId: string;
  title: string;
  artist: string;
  playlistId: string | null;
  playlistName: string | null;
}

export function spineStyle(index: number): { background: string; color: string } {
  const background = SPINE_COLORS[index % SPINE_COLORS.length];
  return { background, color: background.toUpperCase() === LIGHT_SPINE ? NAVY : '#FFFFFF' };
}

/** Vertical spine label: more than 6 characters becomes an ellipsis. Full name stays on title. */
export function spineLabel(title: string): string {
  const chars = Array.from(title);
  return chars.length > 6 ? `${chars.slice(0, 6).join('')}…` : title;
}

/**
 * Covers and spines are the same openable songs.
 * Playlist order comes first; songs that are not in a playlist (including the demo) still appear,
 * because the facade has no other way to open a project.
 * Empty only when there is nothing to open.
 */
export function roomCatalog(playlists: readonly RoomPlaylist[], projects: readonly RoomProject[]): RoomEntry[] {
  const byId = new Map(projects.map(project => [project.id, project]));
  const seen = new Set<string>();
  const entries: RoomEntry[] = [];
  const push = (project: RoomProject, playlist: RoomPlaylist | null) => {
    if (seen.has(project.id)) return;
    seen.add(project.id);
    entries.push({
      projectId: project.id,
      title: project.title,
      artist: project.artist ?? '',
      playlistId: playlist?.id ?? null,
      playlistName: playlist?.name ?? null,
    });
  };
  for (const playlist of playlists) {
    for (const id of playlist.projectIds) {
      const project = byId.get(id);
      if (project) push(project, playlist);
    }
  }
  for (const project of projects) push(project, null);
  return entries;
}

export function moveSelection(index: number, length: number, key: string): number | null {
  if (!length) return null;
  if (key === 'ArrowRight') return Math.min(length - 1, index + 1);
  if (key === 'ArrowLeft') return Math.max(0, index - 1);
  return null;
}

export interface OpenTiming {
  pull: number;
  zoom: number;
  fade: number;
  total: number;
  easing: string;
  pullVinyl: boolean;
  scale: boolean;
}

export function openTiming(reduceMotion: boolean): OpenTiming {
  if (reduceMotion) return { pull: 0, zoom: 0, fade: FADE_MS, total: FADE_MS, easing: 'linear', pullVinyl: false, scale: false };
  return { pull: PULL_MS, zoom: ZOOM_MS, fade: 0, total: PULL_MS + ZOOM_MS, easing: OPEN_EASE, pullVinyl: true, scale: true };
}

export type OpenPhase = 'home' | 'pull' | 'expand' | 'fade' | 'workbench' | 'failed';

export interface OpenMotion {
  phase: OpenPhase;
  overlay: boolean;
  pull: boolean;
  scale: boolean;
  message: string;
}

export function startOpen(reduceMotion: boolean): OpenMotion {
  if (reduceMotion) return { phase: 'fade', overlay: true, pull: false, scale: false, message: '' };
  return { phase: 'pull', overlay: true, pull: true, scale: false, message: '' };
}

export type OpenEvent = 'tick' | 'cancel' | 'fail';

/** Advance the open transition. Cancel and failure drop the overlay and any pull/scale immediately. */
export function stepOpen(state: OpenMotion, event: OpenEvent, detail = ''): OpenMotion {
  if (event === 'cancel') {
    if (state.phase === 'home' || state.phase === 'workbench' || state.phase === 'failed') return state;
    return { phase: 'home', overlay: false, pull: false, scale: false, message: '' };
  }
  if (event === 'fail') {
    if (state.phase === 'home' || state.phase === 'workbench') return state;
    return { phase: 'failed', overlay: false, pull: false, scale: false, message: failureReason(detail) };
  }
  if (state.phase === 'pull') return { phase: 'expand', overlay: true, pull: false, scale: true, message: '' };
  if (state.phase === 'expand' || state.phase === 'fade') return { phase: 'workbench', overlay: false, pull: false, scale: false, message: '' };
  return state;
}

export function failureReason(detail: string): string {
  const text = detail.replace(/^Error:\s*/, '').trim();
  return `打开失败：${text || '本地服务没有响应'}`;
}

/** The facade never reloads the project it is already showing, and never applies a cancelled or failed open. */
export function shouldReload(input: { same: boolean; cancelled: boolean; failed: boolean }): boolean {
  return !input.same && !input.cancelled && !input.failed;
}

export interface CollapseRect { left: number; top: number; width: number; height: number }

/** Map a full-viewport shell back to the cover rectangle. Used only when motion is allowed. */
export function collapsedTransform(rect: CollapseRect, viewport: { width: number; height: number }): string {
  const width = Math.max(viewport.width, 1);
  const height = Math.max(viewport.height, 1);
  const s = Math.max(rect.width / width, rect.height / height);
  const dx = rect.left + rect.width / 2 - (width * s) / 2;
  const dy = rect.top + rect.height / 2 - (height * s) / 2;
  return `translate(${dx}px,${dy}px) scale(${s})`;
}

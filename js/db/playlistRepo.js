import { clearStore, getAllFromStore, getFromStore, putToStore } from './db.js';

/** Playlist hanya menyimpan ID lagu terurut — tidak pernah menyalin file audio. */

export async function listPlaylists() {
  const playlists = await getAllFromStore('playlists');
  return playlists.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

export async function getPlaylist(id) {
  return getFromStore('playlists', id);
}

export async function savePlaylist(playlist) {
  return putToStore('playlists', playlist);
}

export function createPlaylistId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `playlist-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function createPlaylist({ name, description = '' }) {
  const now = Date.now();
  const playlist = {
    id: createPlaylistId(),
    name: String(name ?? '').trim() || 'Playlist tanpa nama',
    description: String(description ?? '').trim(),
    trackIds: [],
    createdAt: now,
    updatedAt: now,
  };
  await savePlaylist(playlist);
  return playlist;
}

export async function updatePlaylist(id, patch) {
  const existing = await getPlaylist(id);
  if (!existing) throw new Error('Playlist tidak ditemukan');
  const updated = {
    ...existing,
    name: patch.name != null ? String(patch.name).trim() || existing.name : existing.name,
    description: patch.description != null ? String(patch.description).trim() : existing.description,
    trackIds: patch.trackIds != null ? [...new Set(patch.trackIds)] : existing.trackIds,
    updatedAt: Date.now(),
    id: existing.id,
    createdAt: existing.createdAt,
  };
  await savePlaylist(updated);
  return updated;
}

/** Tambahkan lagu tanpa dobel di dalam playlist yang sama. Mengembalikan jumlah yang benar-benar ditambahkan. */
export async function addTracksToPlaylist(playlistId, trackIds) {
  const playlist = await getPlaylist(playlistId);
  if (!playlist) throw new Error('Playlist tidak ditemukan');
  const current = new Set(playlist.trackIds ?? []);
  let added = 0;
  for (const trackId of trackIds) {
    if (!current.has(trackId)) {
      current.add(trackId);
      added += 1;
    }
  }
  if (added) {
    playlist.trackIds = [...current];
    playlist.updatedAt = Date.now();
    await savePlaylist(playlist);
  }
  return added;
}

export async function removeTrackFromPlaylist(playlistId, trackId) {
  const playlist = await getPlaylist(playlistId);
  if (!playlist) return false;
  const nextIds = (playlist.trackIds ?? []).filter((id) => id !== trackId);
  if (nextIds.length === (playlist.trackIds ?? []).length) return false;
  playlist.trackIds = nextIds;
  playlist.updatedAt = Date.now();
  await savePlaylist(playlist);
  return true;
}

/** Hapus playlist saja — file lagu tidak ikut terhapus. */
export async function deletePlaylist(id) {
  const { deleteFromStore } = await import('./db.js');
  await deleteFromStore('playlists', id);
}

/** Dipakai saat lagu dihapus: buang ID-nya dari semua playlist. */
export async function removeTrackFromAllPlaylists(trackId) {
  const playlists = await listPlaylists();
  for (const playlist of playlists) {
    if (playlist.trackIds?.includes(trackId)) {
      playlist.trackIds = playlist.trackIds.filter((id) => id !== trackId);
      playlist.updatedAt = Date.now();
      await savePlaylist(playlist);
    }
  }
}

export async function clearAllPlaylists() {
  await clearStore('playlists');
}

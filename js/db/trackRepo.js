import { clearStore, deleteFromStore, getAllFromStore, getFromStore, openDatabase, putToStore, requestToPromise, transactionDone } from './db.js';
import { deleteArtwork } from './artworkRepo.js';
import { removeTrackFromAllPlaylists } from './playlistRepo.js';

/**
 * Repository lagu.
 * Fingerprint anti-dobel memakai: ukuran file + durasi (detik) + judul/artis/album ternormalisasi
 * + nama file asli. File yang sama persis akan tertahan; versi berbeda (bitrate/judul beda) tetap lolos.
 */

export async function listTracks() {
  const tracks = await getAllFromStore('tracks');
  return tracks.sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
}

export async function getTrack(id) {
  return getFromStore('tracks', id);
}

export async function findTrackByFingerprint(fingerprint) {
  if (!fingerprint) return undefined;
  const db = await openDatabase();
  const index = db.transaction('tracks', 'readonly').objectStore('tracks').index('fingerprint');
  const matches = await requestToPromise(index.getAll(fingerprint));
  return matches[0];
}

export async function addTrack(track) {
  return putToStore('tracks', track);
}

export async function updateTrack(id, patch) {
  const existing = await getTrack(id);
  if (!existing) throw new Error('Lagu tidak ditemukan');
  const updated = { ...existing, ...patch, id: existing.id };
  await putToStore('tracks', updated);
  return updated;
}

/** Hapus lagu + salinan audionya. Referensi di playlist ikut dibersihkan; artwork album dihapus bila tak terpakai lagi. */
export async function deleteTrack(id) {
  const track = await getTrack(id);
  if (!track) return false;

  await deleteFromStore('tracks', id);
  await removeTrackFromAllPlaylists(id);

  if (track.artworkId) {
    const remaining = await listTracks();
    const stillUsed = remaining.some((other) => other.artworkId === track.artworkId);
    if (!stillUsed) await deleteArtwork(track.artworkId);
  }
  return true;
}

export async function clearAllTracks() {
  await clearStore('tracks');
  await clearStore('artwork');
  // Playlist dikosongkan isinya agar tidak menunjuk lagu yang sudah tidak ada.
  const { listPlaylists, savePlaylist } = await import('./playlistRepo.js');
  const playlists = await listPlaylists();
  for (const playlist of playlists) {
    playlist.trackIds = [];
    playlist.updatedAt = Date.now();
    await savePlaylist(playlist);
  }
}

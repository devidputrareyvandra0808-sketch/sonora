import { parseFileMetadata } from './metadata.js';
import { saveArtworkIfNeeded } from '../db/artworkRepo.js';
import { addTrack, findTrackByFingerprint } from '../db/trackRepo.js';

function normalizeKeyText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function createFingerprint(file, metadata) {
  return [
    file.size,
    Math.round(metadata.duration ?? 0),
    normalizeKeyText(metadata.title),
    normalizeKeyText(metadata.artist),
    normalizeKeyText(metadata.album),
  ].join('|');
}

function createId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `track-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function friendlyError(error, fileName) {
  if (error?.name === 'QuotaExceededError') {
    return 'Penyimpanan perangkat hampir penuh. Hapus lagu lain atau kosongkan ruang lalu coba lagi.';
  }
  const message = error?.message ? String(error.message) : 'Gagal membaca file.';
  return `${fileName ? '' : ''}${message}`;
}

/**
 * Impor berkas audio satu per satu ke IndexedDB (salinan permanen).
 * - File asli tidak diubah/dihapus.
 * - Duplikasi dicegah lewat fingerprint.
 * - onProgress({ current, total, fileName, added, duplicates, failed }) dipanggil per file.
 */
export async function importAudioFiles(files, onProgress) {
  const list = [...files];
  const added = [];
  const duplicates = [];
  const failed = [];

  for (let index = 0; index < list.length; index += 1) {
    const file = list[index];
    onProgress?.({
      current: index + 1,
      total: list.length,
      fileName: file.name,
      added: added.length,
      duplicates: duplicates.length,
      failed: failed.length,
    });

    try {
      const metadata = await parseFileMetadata(file);
      const fingerprint = createFingerprint(file, metadata);

      const existing = await findTrackByFingerprint(fingerprint);
      if (existing) {
        duplicates.push({ fileName: file.name, existingTitle: existing.title });
        continue;
      }

      let artworkId = null;
      if (metadata.artworkBlob && metadata.artworkHash) {
        artworkId = await saveArtworkIfNeeded(metadata.artworkHash, metadata.artworkBlob);
      }

      const track = {
        id: createId(),
        title: metadata.title,
        artist: metadata.artist,
        album: metadata.album,
        albumArtist: metadata.albumArtist,
        genre: metadata.genre,
        year: metadata.year,
        trackNumber: metadata.trackNumber,
        duration: metadata.duration,
        lyrics: metadata.lyrics || '',
        mimeType: file.type || 'audio',
        fileSize: file.size,
        originalFileName: file.name,
        blob: file,
        artworkId,
        fingerprint,
        sourceType: 'import',
        addedAt: Date.now(),
        playCount: 0,
        lastPlayedAt: null,
        isFavorite: false,
      };

      await addTrack(track);
      added.push(track);
    } catch (error) {
      failed.push({ fileName: file.name, reason: friendlyError(error, file.name) });
    }
  }

  onProgress?.({
    current: list.length,
    total: list.length,
    fileName: '',
    added: added.length,
    duplicates: duplicates.length,
    failed: failed.length,
  });

  return { added, duplicates, failed };
}

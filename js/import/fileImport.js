import { parseFileMetadata } from './metadata.js';
import { extractZipEntry, parseZipCentralDirectory } from './zipArchive.js';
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

/* ---------- Impor massal dari satu file ZIP ---------- */

const AUDIO_EXT_MIME = Object.freeze({
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
  ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', opus: 'audio/opus', webm: 'audio/webm',
});

export function audioExtensionOf(name) {
  const match = String(name ?? '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? match[1] : '';
}

export function isAudioFileName(name) {
  return audioExtensionOf(name) in AUDIO_EXT_MIME;
}

/**
 * Impor semua audio di dalam satu ZIP (klik satu file, isi banyak lagu).
 * Entri diproses satu per satu — kecil dulu, simpan, baru lanjut — supaya
 * ZIP sebesar ratusan MB tidak dimuat sekaligus ke memori.
 */
export async function importZipFile(zipFile, onProgress) {
  const entries = await parseZipCentralDirectory(zipFile);
  const audioEntries = entries.filter((entry) => {
    const base = entry.path.split(/[\\/]/).pop() ?? '';
    if (!base || base.startsWith('.') || entry.path.startsWith('__MACOSX/')) return false;
    return isAudioFileName(base);
  });
  if (!audioEntries.length) throw new Error('Tidak ada file audio di dalam ZIP ini.');

  const summary = { added: [], duplicates: [], failed: [] };

  for (let i = 0; i < audioEntries.length; i += 1) {
    const entry = audioEntries[i];
    const base = entry.path.split(/[\\/]/).pop();
    onProgress?.({
      current: i + 1, total: audioEntries.length, fileName: entry.path,
      added: summary.added.length, duplicates: summary.duplicates.length, failed: summary.failed.length,
    });

    let file;
    try {
      const blob = await extractZipEntry(zipFile, entry);
      file = new File([blob], base, { type: AUDIO_EXT_MIME[audioExtensionOf(base)] ?? blob.type ?? 'audio' });
    } catch (error) {
      summary.failed.push({ fileName: entry.path, reason: friendlyError(error, entry.path) });
      continue;
    }

    const sub = await importAudioFiles([file], () => {});
    summary.added.push(...sub.added);
    summary.duplicates.push(...sub.duplicates);
    summary.failed.push(...sub.failed);
  }

  onProgress?.({
    current: audioEntries.length, total: audioEntries.length, fileName: '',
    added: summary.added.length, duplicates: summary.duplicates.length, failed: summary.failed.length,
  });
  return summary;
}

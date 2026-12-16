import { parseFileMetadata } from './metadata.js';
import { createFingerprint } from './fileImport.js';
import { saveArtworkIfNeeded } from '../db/artworkRepo.js';
import { addTrack, deleteTrack, listTracks, updateTrack } from '../db/trackRepo.js';
import { deleteAppState, getAppState, setAppState } from '../db/appStateRepo.js';

/**
 * Folder Music memakai File System Access API (Chromium: Chrome/Edge).
 * Browser lain (Safari/Firefox) tidak mendukung showDirectoryPicker —
 * UI menonaktifkan fitur ini di sana dan menyarankan Import Music.
 * Handle folder disimpan di IndexedDB agar bisa disambung lagi;
 * browser tetap bisa meminta izin ulang kapan saja.
 */

const FOLDER_HANDLE_KEY = 'folderHandle';
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.flac', '.opus', '.webm']);

let memoryFolderHandle = null;

export function isFolderAccessSupported() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

function createId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `track-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function extensionOf(name) {
  const dot = String(name).lastIndexOf('.');
  return dot > 0 ? String(name).slice(dot).toLowerCase() : '';
}

export async function getStoredFolderHandle() {
  if (memoryFolderHandle) return memoryFolderHandle;
  try {
    return await getAppState(FOLDER_HANDLE_KEY);
  } catch {
    return null;
  }
}

export async function saveFolderHandle(handle) {
  memoryFolderHandle = handle;
  try {
    await setAppState(FOLDER_HANDLE_KEY, handle);
  } catch {
    /* Handle hanya bisa disimpan di Chromium; di sesi ini tetap terpakai dari memori. */
  }
}

export async function clearFolderHandle() {
  memoryFolderHandle = null;
  try {
    await deleteAppState(FOLDER_HANDLE_KEY);
  } catch { /* abaikan */ }
}

export async function ensureFolderPermission(handle, { request = false, mode = 'read' } = {}) {
  if (!handle?.queryPermission) return true;
  const options = { mode };
  if ((await handle.queryPermission(options).catch(() => 'denied')) === 'granted') return true;
  if (!request || typeof handle.requestPermission !== 'function') return false;
  return (await handle.requestPermission(options).catch(() => 'denied')) === 'granted';
}

async function walkDirectory(directoryHandle, basePath = '', results = []) {
  for await (const entry of directoryHandle.values()) {
    const relativePath = basePath ? `${basePath}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      await walkDirectory(entry, relativePath, results);
    } else if (entry.kind === 'file' && AUDIO_EXTENSIONS.has(extensionOf(entry.name))) {
      results.push({ handle: entry, relativePath, name: entry.name });
    }
  }
  return results;
}

export async function getFileHandleByPath(rootHandle, relativePath) {
  const parts = String(relativePath).split('/').filter(Boolean);
  let current = rootHandle;
  for (let i = 0; i < parts.length - 1; i += 1) {
    current = await current.getDirectoryHandle(parts[i]);
  }
  return current.getFileHandle(parts.at(-1));
}

export async function getFolderFile(track) {
  if (!track?.folderPath) return null;
  const rootHandle = await getStoredFolderHandle();
  if (!rootHandle) return null;
  if (!(await ensureFolderPermission(rootHandle, { request: false }))) return null;
  const fileHandle = await getFileHandleByPath(rootHandle, track.folderPath);
  return fileHandle.getFile();
}

export async function scanFolderDirectory(rootHandle, onProgress) {
  memoryFolderHandle = rootHandle;
  const granted = await ensureFolderPermission(rootHandle, { request: true });
  if (!granted) throw new Error('Izin membaca folder ditolak. Hubungkan folder lewat tombol Pilih Folder / Pindai Ulang.');

  const entries = await walkDirectory(rootHandle);
  const existingTracks = await listTracks();
  const folderByPath = new Map(
    existingTracks.filter((t) => t.sourceType === 'folder').map((t) => [t.folderPath, t]),
  );

  const seenPaths = new Set();
  let added = 0;
  let updated = 0;
  const failed = [];

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    seenPaths.add(entry.relativePath);
    onProgress?.({
      current: index + 1,
      total: entries.length,
      fileName: entry.relativePath,
      added,
      updated,
      failed: failed.length,
    });

    try {
      const file = await entry.handle.getFile();
      const metadata = await parseFileMetadata(file);
      const fingerprint = createFingerprint(file, metadata);

      let artworkId = null;
      if (metadata.artworkBlob && metadata.artworkHash) {
        artworkId = await saveArtworkIfNeeded(metadata.artworkHash, metadata.artworkBlob);
      }

      const fields = {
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
        fingerprint,
        folderPath: entry.relativePath,
        folderAvailable: true,
        lastCheckedAt: Date.now(),
      };

      const existing = folderByPath.get(entry.relativePath);
      if (existing) {
        await updateTrack(existing.id, {
          ...fields,
          artworkId: existing.artworkId ?? artworkId,
          lyrics: metadata.lyrics || existing.lyrics || '',
        });
        updated += 1;
      } else {
        await addTrack({
          id: createId(),
          ...fields,
          blob: null,
          artworkId,
          sourceType: 'folder',
          addedAt: Date.now(),
          playCount: 0,
          lastPlayedAt: null,
          isFavorite: false,
        });
        added += 1;
      }
    } catch (error) {
      failed.push({ fileName: entry.relativePath, reason: error?.message ?? 'Gagal membaca file.' });
    }
  }

  let unavailable = 0;
  const refreshed = await listTracks();
  for (const track of refreshed.filter((t) => t.sourceType === 'folder')) {
    if (!seenPaths.has(track.folderPath) && track.folderAvailable !== false) {
      await updateTrack(track.id, { folderAvailable: false, lastCheckedAt: Date.now() });
      unavailable += 1;
    }
  }

  return { scanned: entries.length, added, updated, unavailable, failed };
}

export async function pickAndScanFolder(onProgress) {
  const handle = await window.showDirectoryPicker({ mode: 'read' });
  await saveFolderHandle(handle);
  return scanFolderDirectory(handle, onProgress);
}

export async function rescanStoredFolder(onProgress) {
  const handle = await getStoredFolderHandle();
  if (!handle) throw new Error('Belum ada folder yang terhubung. Pilih folder terlebih dahulu.');
  return scanFolderDirectory(handle, onProgress);
}

export async function checkFolderAvailability() {
  const rootHandle = await getStoredFolderHandle();
  const folderTracks = (await listTracks()).filter((t) => t.sourceType === 'folder');
  let available = 0;
  let unavailable = 0;

  for (const track of folderTracks) {
    let isAvailable = false;
    if (rootHandle && track.folderPath) {
      try {
        await getFileHandleByPath(rootHandle, track.folderPath);
        isAvailable = true;
      } catch {
        isAvailable = false;
      }
    }
    if (track.folderAvailable !== isAvailable) {
      await updateTrack(track.id, { folderAvailable: isAvailable, lastCheckedAt: Date.now() });
    }
    if (isAvailable) available += 1;
    else unavailable += 1;
  }

  return { connected: Boolean(rootHandle), available, unavailable, total: folderTracks.length };
}

/** Salin satu lagu folder menjadi salinan permanen di IndexedDB (anti-dobel via fingerprint). */
async function importFolderTrackCopyInner(track) {
  const file = await getFolderFile(track);
  if (!file) {
    throw new Error('File folder tidak tersedia. Periksa apakah file masih ada di folder lalu coba lagi.');
  }

  const metadata = await parseFileMetadata(file);
  const fingerprint = createFingerprint(file, metadata);
  const existing = (await listTracks()).find(
    (t) => t.sourceType === 'import' && t.fingerprint === fingerprint,
  );
  if (existing) return { duplicate: true, track: existing };

  let artworkId = track.artworkId ?? null;
  if (metadata.artworkBlob && metadata.artworkHash) {
    artworkId = await saveArtworkIfNeeded(metadata.artworkHash, metadata.artworkBlob);
  }

  const copy = {
    id: createId(),
    title: metadata.title,
    artist: metadata.artist,
    album: metadata.album,
    albumArtist: metadata.albumArtist,
    genre: metadata.genre,
    year: metadata.year,
    trackNumber: metadata.trackNumber,
    duration: metadata.duration,
    lyrics: metadata.lyrics || track.lyrics || '',
    mimeType: file.type || 'audio',
    fileSize: file.size,
    originalFileName: file.name,
    blob: file,
    artworkId,
    fingerprint,
    sourceType: 'import',
    folderPath: null,
    folderAvailable: undefined,
    addedAt: Date.now(),
    playCount: track.playCount ?? 0,
    lastPlayedAt: track.lastPlayedAt ?? null,
    isFavorite: track.isFavorite ?? false,
  };

  await addTrack(copy);
  return { duplicate: false, track: copy };
}

export async function disconnectFolder() {
  const folderTracks = (await listTracks()).filter((t) => t.sourceType === 'folder');
  for (const track of folderTracks) {
    await deleteTrack(track.id);
  }
  await clearFolderHandle();
  return folderTracks.length;
}

// Serialisasi impor salinan agar klik cepat/bersamaan tidak membuat dobel.
let importCopyChain = Promise.resolve();
export function importFolderTrackCopy(track) {
  const task = () => importFolderTrackCopyInner(track);
  const result = importCopyChain.then(task, task);
  importCopyChain = result.catch(() => {});
  return result;
}

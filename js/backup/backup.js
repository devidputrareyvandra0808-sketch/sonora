import { listTracks, addTrack, getTrack, findTrackByFingerprint } from '../db/trackRepo.js';
import { setAppState } from '../db/appStateRepo.js';
import { getPlaylist, listPlaylists, savePlaylist } from '../db/playlistRepo.js';
import { getArtworkBlob, saveArtworkIfNeeded } from '../db/artworkRepo.js';
import { getFolderFile } from '../import/folderAccess.js';
import { hashBlob } from '../import/metadata.js';
import { getSettings, setAccent, setPlaybackPreferences, setTheme } from '../theme.js';

/**
 * Backup & restore SONORA — tanpa layanan/cloud apa pun.
 *
 * Backup penuh: satu file .zip (metode STORE, tanpa kompresi) berisi
 *   sonora.json  — manifest metadata + playlist + pengaturan
 *   audio/...    — salinan audio tiap lagu
 *   artwork/...  — thumbnail per album
 * File ZIP dibangun dari bagian-bagian Blob yang sudah ada, lalu ditulis
 * berurutan — memori browser tidak perlu memuat seluruh backup sekaligus.
 * Restore membaca direktori ZIP lalu mengekstrak satu file dalam satu waktu.
 *
 * Backup metadata: satu file .json kecil (tanpa audio) — lagu hasil restore
 * tercatat sebagai "audio tidak ada" sampai file audionya diimpor lagi.
 */

const ZIP64_LIMIT = 0xffffffff;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

/* ---------- Util kecil ---------- */

function createId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function timestampName(prefix, ext) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.${ext}`;
}

function sanitizeFileName(name, fallback = 'lagu') {
  const cleaned = String(name ?? '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .trim();
  return cleaned || fallback;
}

function extensionForMime(mimeType, fallbackExt = '') {
  switch (mimeType) {
    case 'image/jpeg': return 'jpg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'image/gif': return 'gif';
    case 'audio/mpeg': return 'mp3';
    case 'audio/wav': case 'audio/x-wav': return 'wav';
    case 'audio/mp4': case 'audio/x-m4a': return 'm4a';
    case 'audio/aac': return 'aac';
    case 'audio/ogg': return 'ogg';
    case 'audio/flac': case 'audio/x-flac': return 'flac';
    case 'audio/opus': return 'opus';
    case 'audio/webm': return 'webm';
    default: return fallbackExt;
  }
}

function extensionFromName(name) {
  const dot = String(name).lastIndexOf('.');
  return dot > 0 ? String(name).slice(dot + 1).toLowerCase() : '';
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* ---------- CRC32 ---------- */

let crcTable = null;
function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}

function crcUpdate(crc, bytes) {
  const table = getCrcTable();
  let current = crc;
  for (let i = 0; i < bytes.length; i += 1) {
    current = table[(current ^ bytes[i]) & 0xff] ^ (current >>> 8);
  }
  return current >>> 0;
}

async function computeCrc(blob) {
  let crc = 0xffffffff;
  if (typeof blob.stream === 'function') {
    const reader = blob.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      crc = crcUpdate(crc, value);
    }
  } else {
    const CHUNK = 1024 * 1024;
    for (let offset = 0; offset < blob.size; offset += CHUNK) {
      const bytes = new Uint8Array(await blob.slice(offset, offset + CHUNK).arrayBuffer());
      crc = crcUpdate(crc, bytes);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/* ---------- Penulisan ZIP (STORE) ---------- */

function dosDateTime(date) {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  return { dosDate, dosTime };
}

function zip64ExtraLocal(size) {
  if (size < ZIP64_LIMIT) return new Uint8Array(0);
  const buffer = new ArrayBuffer(24);
  const view = new DataView(buffer);
  view.setUint16(0, 0x0001, true);
  view.setUint16(2, 16, true);
  view.setBigUint64(4, BigInt(size), true);
  view.setBigUint64(12, BigInt(size), true);
  return new Uint8Array(buffer);
}

function zip64ExtraCentral(entry) {
  const fields = [];
  if (entry.size >= ZIP64_LIMIT) fields.push(entry.size, entry.size);
  if (entry.localOffset >= ZIP64_LIMIT) fields.push(entry.localOffset);
  if (!fields.length) return new Uint8Array(0);
  const buffer = new ArrayBuffer(4 + fields.length * 8);
  const view = new DataView(buffer);
  view.setUint16(0, 0x0001, true);
  view.setUint16(2, fields.length * 8, true);
  fields.forEach((value, i) => view.setBigUint64(4 + i * 8, BigInt(value), true));
  return new Uint8Array(buffer);
}

async function buildZipBlob(entries, onProgress) {
  const prepared = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    onProgress?.({ stage: 'crc', current: i + 1, total: entries.length, fileName: entry.path });
    prepared.push({ ...entry, crc: await computeCrc(entry.blob), size: entry.blob.size });
  }

  const parts = [];
  const centralParts = [];
  const now = new Date();
  const { dosDate, dosTime } = dosDateTime(now);
  let offset = 0;
  let needsZip64 = prepared.length > 0xffff;

  for (const entry of prepared) {
    const nameBytes = textEncoder.encode(entry.path);
    const sizeField = entry.size >= ZIP64_LIMIT ? ZIP64_LIMIT : entry.size;
    if (entry.size >= ZIP64_LIMIT) needsZip64 = true;
    const extra = zip64ExtraLocal(entry.size);
    const header = new ArrayBuffer(30 + nameBytes.length + extra.length);
    const view = new DataView(header);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, entry.size >= ZIP64_LIMIT ? 45 : 20, true);
    view.setUint16(6, 0x0800, true); // UTF-8 filename
    view.setUint16(8, 0, true); // STORE
    view.setUint16(10, dosTime, true);
    view.setUint16(12, dosDate, true);
    view.setUint32(14, entry.crc, true);
    view.setUint32(18, sizeField, true);
    view.setUint32(22, sizeField, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, extra.length, true);
    const headerBytes = new Uint8Array(header);
    headerBytes.set(nameBytes, 30);
    headerBytes.set(extra, 30 + nameBytes.length);

    entry.localOffset = offset;
    parts.push(new Uint8Array(header), entry.blob);
    offset += header.byteLength + entry.size;

    const centralExtra = zip64ExtraCentral(entry);
    const central = new ArrayBuffer(46 + nameBytes.length + centralExtra.length);
    const cv = new DataView(central);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, entry.size >= ZIP64_LIMIT ? 45 : 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, entry.crc, true);
    cv.setUint32(20, sizeField, true);
    cv.setUint32(24, sizeField, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, centralExtra.length, true);
    cv.setUint32(42, entry.localOffset >= ZIP64_LIMIT ? ZIP64_LIMIT : entry.localOffset, true);
    if (entry.localOffset >= ZIP64_LIMIT) needsZip64 = true;
    const centralBytes = new Uint8Array(central);
    centralBytes.set(nameBytes, 46);
    centralBytes.set(centralExtra, 46 + nameBytes.length);
    centralParts.push(new Uint8Array(central));
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.byteLength, 0);
  const centralOffset = offset;
  parts.push(...centralParts);
  offset += centralSize;

  if (needsZip64 || centralSize >= ZIP64_LIMIT || centralOffset >= ZIP64_LIMIT) {
    const zip64End = new ArrayBuffer(56);
    const zv = new DataView(zip64End);
    zv.setUint32(0, 0x06064b50, true);
    zv.setBigUint64(4, 44n, true);
    zv.setUint16(12, 45, true);
    zv.setUint16(14, 45, true);
    zv.setUint32(16, 0, true);
    zv.setUint32(20, 0, true);
    zv.setBigUint64(24, BigInt(prepared.length), true);
    zv.setBigUint64(32, BigInt(prepared.length), true);
    zv.setBigUint64(40, BigInt(centralSize), true);
    zv.setBigUint64(48, BigInt(centralOffset), true);
    const locator = new ArrayBuffer(20);
    const lv = new DataView(locator);
    lv.setUint32(0, 0x07064b50, true);
    lv.setUint32(4, 0, true);
    lv.setBigUint64(8, BigInt(centralOffset + centralSize), true);
    lv.setUint32(16, 1, true);
    parts.push(new Uint8Array(zip64End), new Uint8Array(locator));
    offset += 76;
  }

  const saturatedCount = Math.min(prepared.length, 0xffff);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, saturatedCount, true);
  ev.setUint16(10, saturatedCount, true);
  ev.setUint32(12, centralSize >= ZIP64_LIMIT ? ZIP64_LIMIT : centralSize, true);
  ev.setUint32(16, centralOffset >= ZIP64_LIMIT ? ZIP64_LIMIT : centralOffset, true);
  ev.setUint16(20, 0, true);
  parts.push(new Uint8Array(eocd));

  const blob = new Blob(parts, { type: 'application/zip' });
  onProgress?.({ stage: 'done', current: entries.length, total: entries.length });
  return blob;
}

/* ---------- Manifest ---------- */

function trackManifestEntry(track, audioPath, hasAudio) {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumArtist: track.albumArtist ?? track.artist,
    genre: track.genre ?? '',
    year: track.year ?? null,
    trackNumber: track.trackNumber ?? null,
    duration: track.duration ?? 0,
    lyrics: track.lyrics ?? '',
    mimeType: track.mimeType ?? 'audio',
    fileSize: track.fileSize ?? track.blob?.size ?? 0,
    originalFileName: track.originalFileName ?? track.title,
    artworkId: track.artworkId ?? null,
    fingerprint: track.fingerprint ?? null,
    sourceType: track.sourceType ?? 'import',
    addedAt: track.addedAt ?? Date.now(),
    playCount: track.playCount ?? 0,
    lastPlayedAt: track.lastPlayedAt ?? null,
    isFavorite: Boolean(track.isFavorite),
    audioPath: audioPath ?? null,
    hasAudio: Boolean(hasAudio),
  };
}

async function collectArtworkEntries(tracks) {
  const byId = new Map();
  for (const track of tracks) {
    if (!track.artworkId || byId.has(track.artworkId)) continue;
    const blob = await getArtworkBlob(track.artworkId).catch(() => null);
    if (!blob) continue;
    const ext = extensionForMime(blob.type, 'jpg');
    byId.set(track.artworkId, { id: track.artworkId, path: `artwork/${track.artworkId}.${ext}`, blob, mimeType: blob.type || 'image/jpeg' });
  }
  return byId;
}

function settingsSnapshot() {
  const s = getSettings();
  return {
    theme: s.theme,
    accent: s.accent,
    volume: s.volume,
    shuffle: s.shuffle,
    repeatMode: s.repeatMode,
  };
}

/* ---------- Ekspor ---------- */

async function recordLastBackup(kind) {
  try {
    await setAppState('lastBackup', { at: Date.now(), kind });
  } catch {
    /* pencatatan pengingat bersifat best-effort */
  }
}

export async function exportMetadataBackup() {
  const tracks = await listTracks();
  const playlists = await listPlaylists();
  const manifest = {
    format: 'sonora-backup',
    version: 1,
    kind: 'metadata',
    exportedAt: new Date().toISOString(),
    tracks: tracks.map((t) => trackManifestEntry(t, null, Boolean(t.blob))),
    playlists: playlists.map((p) => ({
      id: p.id, name: p.name, description: p.description ?? '',
      trackIds: p.trackIds ?? [], createdAt: p.createdAt, updatedAt: p.updatedAt,
    })),
    settings: settingsSnapshot(),
  };
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
  const fileName = timestampName('sonora-metadata', 'json');
  downloadBlob(blob, fileName);
  await recordLastBackup('metadata');
  return { cancelled: false, fileName, size: blob.size, trackCount: tracks.length, playlistCount: playlists.length };
}

export async function exportFullBackup(onProgress) {
  const tracks = (await listTracks()).sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0));
  const playlists = await listPlaylists();

  const artworkById = await collectArtworkEntries(tracks);
  const audioEntries = [];
  const audioPathByTrack = new Map();
  const missingAudio = [];

  for (let i = 0; i < tracks.length; i += 1) {
    const track = tracks[i];
    onProgress?.({ stage: 'collect', current: i + 1, total: tracks.length, fileName: track.title });
    let blob = track.blob ?? null;
    if (!blob && track.sourceType === 'folder') {
      try { blob = await getFolderFile(track); } catch { blob = null; }
    }
    if (blob) {
      const ext = extensionFromName(track.originalFileName) || extensionForMime(track.mimeType, 'mp3');
      const base = sanitizeFileName(track.originalFileName?.replace(/\.[^.]+$/, '') || track.title || 'lagu');
      const path = `audio/${String(i + 1).padStart(3, '0')}-${base}.${ext}`;
      audioEntries.push({ path, blob });
      audioPathByTrack.set(track.id, path);
    } else {
      missingAudio.push(track.id);
    }
  }

  const manifest = {
    format: 'sonora-backup',
    version: 1,
    kind: 'full',
    exportedAt: new Date().toISOString(),
    tracks: tracks.map((t) => trackManifestEntry(t, audioPathByTrack.get(t.id) ?? null, audioPathByTrack.has(t.id))),
    playlists: playlists.map((p) => ({
      id: p.id, name: p.name, description: p.description ?? '',
      trackIds: p.trackIds ?? [], createdAt: p.createdAt, updatedAt: p.updatedAt,
    })),
    artwork: [...artworkById.values()].map(({ id, path, mimeType }) => ({ id, path, mimeType })),
    settings: settingsSnapshot(),
  };

  const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
  const entries = [
    { path: 'sonora.json', blob: manifestBlob },
    ...[...artworkById.values()].map(({ path, blob }) => ({ path, blob })),
    ...audioEntries,
  ];

  const zipBlob = await buildZipBlob(entries, onProgress);
  const fileName = timestampName('sonora-backup', 'zip');

  if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [{ description: 'SONORA Backup (.zip)', accept: { 'application/zip': ['.zip'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(zipBlob);
      await writable.close();
      await recordLastBackup('full');
      return { cancelled: false, savedTo: 'picker', fileName: handle.name, size: zipBlob.size, trackCount: tracks.length, missingAudio: missingAudio.length };
    } catch (error) {
      if (error?.name === 'AbortError') return { cancelled: true };
      throw error;
    }
  }

  downloadBlob(zipBlob, fileName);
  await recordLastBackup('full');
  return { cancelled: false, savedTo: 'download', fileName, size: zipBlob.size, trackCount: tracks.length, missingAudio: missingAudio.length };
}

/* ---------- Pembacaan ZIP (STORE) ---------- */

async function parseZipCentralDirectory(file) {
  const tailSize = Math.min(file.size, 1024 * 1024);
  const tailStart = file.size - tailSize;
  const tail = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

  let eocdIndex = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (tailView.getUint32(i, true) === 0x06054b50) {
      const commentLength = tailView.getUint16(i + 20, true);
      if (i + 22 + commentLength === tail.length) { eocdIndex = i; break; }
    }
  }
  if (eocdIndex < 0) throw new Error('File ZIP rusak: direktori akhir tidak ditemukan.');

  let entryCount = tailView.getUint16(eocdIndex + 10, true);
  let centralSize = tailView.getUint32(eocdIndex + 12, true);
  let centralOffset = tailView.getUint32(eocdIndex + 16, true);

  const locatorIndex = eocdIndex - 20;
  if (locatorIndex >= 0 && tailView.getUint32(locatorIndex, true) === 0x07064b50) {
    const zip64Offset = Number(tailView.getBigUint64(locatorIndex + 8, true));
    const zip64Buffer = await file.slice(zip64Offset, zip64Offset + 56).arrayBuffer();
    const zv = new DataView(zip64Buffer);
    if (zv.getUint32(0, true) !== 0x06064b50) throw new Error('File ZIP64 rusak.');
    entryCount = Number(zv.getBigUint64(32, true));
    centralSize = Number(zv.getBigUint64(40, true));
    centralOffset = Number(zv.getBigUint64(48, true));
  }

  const cdBuffer = await file.slice(centralOffset, centralOffset + centralSize).arrayBuffer();
  const cdView = new DataView(cdBuffer);
  const cdBytes = new Uint8Array(cdBuffer);
  const entries = [];
  let cursor = 0;

  for (let i = 0; i < entryCount; i += 1) {
    if (cdView.getUint32(cursor, true) !== 0x02014b50) throw new Error('Direktori ZIP rusak di entri ke-' + (i + 1) + '.');
    const method = cdView.getUint16(cursor + 10, true);
    let compressedSize = cdView.getUint32(cursor + 20, true);
    let uncompressedSize = cdView.getUint32(cursor + 24, true);
    const nameLength = cdView.getUint16(cursor + 28, true);
    const extraLength = cdView.getUint16(cursor + 30, true);
    const commentLength = cdView.getUint16(cursor + 32, true);
    let localOffset = cdView.getUint32(cursor + 42, true);

    const nameStart = cursor + 46;
    const path = textDecoder.decode(cdBytes.subarray(nameStart, nameStart + nameLength));

    if (uncompressedSize === ZIP64_LIMIT || compressedSize === ZIP64_LIMIT || localOffset === ZIP64_LIMIT) {
      let extraCursor = nameStart + nameLength;
      const extraEnd = extraCursor + extraLength;
      while (extraCursor + 4 <= extraEnd) {
        const tag = cdView.getUint16(extraCursor, true);
        const size = cdView.getUint16(extraCursor + 2, true);
        if (tag === 0x0001) {
          let p = extraCursor + 4;
          if (uncompressedSize === ZIP64_LIMIT) { uncompressedSize = Number(cdView.getBigUint64(p, true)); p += 8; }
          if (compressedSize === ZIP64_LIMIT) { compressedSize = Number(cdView.getBigUint64(p, true)); p += 8; }
          if (localOffset === ZIP64_LIMIT) { localOffset = Number(cdView.getBigUint64(p, true)); p += 8; }
        }
        extraCursor += 4 + size;
      }
    }

    entries.push({ path, method, compressedSize, uncompressedSize, localHeaderOffset: localOffset });
    cursor = nameStart + nameLength + extraLength + commentLength;
  }

  return entries;
}

async function extractZipEntry(file, entry) {
  if (entry.method !== 0) throw new Error(`Entri ZIP "${entry.path}" memakai kompresi yang tidak didukung.`);
  const headerBuffer = await file.slice(entry.localHeaderOffset, entry.localHeaderOffset + 30).arrayBuffer();
  const hv = new DataView(headerBuffer);
  if (hv.getUint32(0, true) !== 0x04034b50) throw new Error(`Header lokal ZIP rusak pada "${entry.path}".`);
  const nameLength = hv.getUint16(26, true);
  const extraLength = hv.getUint16(28, true);
  const dataStart = entry.localHeaderOffset + 30 + nameLength + extraLength;
  return file.slice(dataStart, dataStart + entry.compressedSize);
}

/* ---------- Restore ---------- */

async function restoreManifest(manifest, { zipEntries = null, zipFile = null, onProgress } = {}) {
  if (!manifest || manifest.format !== 'sonora-backup' || !Array.isArray(manifest.tracks)) {
    throw new Error('File backup tidak dikenali sebagai backup SONORA.');
  }

  // Artwork (hanya backup penuh)
  const artworkIdMap = new Map();
  if (zipEntries && Array.isArray(manifest.artwork)) {
    for (let i = 0; i < manifest.artwork.length; i += 1) {
      const art = manifest.artwork[i];
      onProgress?.({ stage: 'artwork', current: i + 1, total: manifest.artwork.length, fileName: art.path });
      const entry = zipEntries.find((e) => e.path === art.path);
      if (!entry) continue;
      const blob = await extractZipEntry(zipFile, entry);
      const newId = await hashBlob(blob).catch(() => art.id);
      await saveArtworkIfNeeded(newId, blob);
      artworkIdMap.set(art.id, newId);
    }
  }

  const trackIdMap = new Map();
  let added = 0;
  let skippedDuplicates = 0;
  let missingAudio = 0;

  for (let i = 0; i < manifest.tracks.length; i += 1) {
    const mt = manifest.tracks[i];
    onProgress?.({ stage: 'tracks', current: i + 1, total: manifest.tracks.length, fileName: mt.title });

    if (mt.fingerprint) {
      const existing = await findTrackByFingerprint(mt.fingerprint);
      if (existing) {
        trackIdMap.set(mt.id, existing.id);
        skippedDuplicates += 1;
        continue;
      }
    }

    let blob = null;
    if (zipEntries && mt.audioPath) {
      const entry = zipEntries.find((e) => e.path === mt.audioPath);
      if (entry) blob = await extractZipEntry(zipFile, entry);
    }
    if (!blob) missingAudio += 1;

    const newId = mt.id && !(await getTrack(mt.id).catch(() => null)) ? mt.id : createId();
    const track = {
      id: newId,
      title: mt.title || 'Lagu tanpa judul',
      artist: mt.artist || 'Artis tidak diketahui',
      album: mt.album || 'Album tidak diketahui',
      albumArtist: mt.albumArtist || mt.artist || 'Artis tidak diketahui',
      genre: mt.genre ?? '',
      year: mt.year ?? null,
      trackNumber: mt.trackNumber ?? null,
      duration: mt.duration ?? 0,
      lyrics: mt.lyrics ?? '',
      mimeType: mt.mimeType || blob?.type || 'audio',
      fileSize: mt.fileSize ?? blob?.size ?? 0,
      originalFileName: mt.originalFileName || mt.title || 'lagu',
      blob,
      artworkId: mt.artworkId ? (artworkIdMap.get(mt.artworkId) ?? null) : null,
      fingerprint: mt.fingerprint ?? null,
      sourceType: blob ? 'import' : 'backup-metadata',
      folderPath: null,
      folderAvailable: undefined,
      addedAt: mt.addedAt ?? Date.now(),
      playCount: mt.playCount ?? 0,
      lastPlayedAt: mt.lastPlayedAt ?? null,
      isFavorite: Boolean(mt.isFavorite),
    };
    await addTrack(track);
    trackIdMap.set(mt.id, newId);
    added += 1;
  }

  let playlistsRestored = 0;
  for (const bp of manifest.playlists ?? []) {
    const mappedIds = [...new Set((bp.trackIds ?? []).map((id) => trackIdMap.get(id)).filter(Boolean))];
    const now = Date.now();
    const existingPlaylist = bp.id ? await getPlaylist(bp.id).catch(() => null) : null;
    if (existingPlaylist) {
      // Playlist dengan ID yang sama sudah ada: gabungkan isinya tanpa dobel.
      const mergedIds = [...new Set([...(existingPlaylist.trackIds ?? []), ...mappedIds])];
      await savePlaylist({
        ...existingPlaylist,
        name: bp.name || existingPlaylist.name,
        description: bp.description ?? existingPlaylist.description ?? '',
        trackIds: mergedIds,
        updatedAt: now,
      });
    } else {
      await savePlaylist({
        id: bp.id || createId(),
        name: bp.name || 'Playlist',
        description: bp.description ?? '',
        trackIds: mappedIds,
        createdAt: bp.createdAt ?? now,
        updatedAt: now,
      });
    }
    playlistsRestored += 1;
  }

  if (manifest.settings) {
    const s = manifest.settings;
    if (s.theme) setTheme(s.theme);
    if (s.accent) setAccent(s.accent);
    setPlaybackPreferences({
      volume: typeof s.volume === 'number' ? s.volume : undefined,
      shuffle: typeof s.shuffle === 'boolean' ? s.shuffle : undefined,
      repeatMode: s.repeatMode,
    });
  }

  return { added, skippedDuplicates, missingAudio, playlistsRestored, trackCount: manifest.tracks.length };
}

async function readBackupManifest(file) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;

  if (isZip) {
    const entries = await parseZipCentralDirectory(file);
    const manifestEntry = entries.find((e) => e.path === 'sonora.json');
    if (!manifestEntry) throw new Error('File sonora.json tidak ada di dalam backup.');
    const manifestText = await (await extractZipEntry(file, manifestEntry)).text();
    let manifest;
    try {
      manifest = JSON.parse(manifestText);
    } catch {
      throw new Error('Isi backup rusak: manifest tidak terbaca.');
    }
    return { manifest, zipEntries: entries };
  }

  const text = await file.text();
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Error('File bukan backup SONORA yang dikenali (.zip penuh atau .json metadata).');
  }
  return { manifest, zipEntries: null };
}

function assertBackupManifest(manifest) {
  if (!manifest || manifest.format !== 'sonora-backup' || !Array.isArray(manifest.tracks)) {
    throw new Error('File backup tidak dikenali sebagai backup SONORA.');
  }
}

/**
 * Baca isi backup TANPA memulihkan apa pun — untuk dialog pratinjau:
 * jumlah lagu baru vs duplikat (berdasarkan fingerprint yang sudah ada),
 * audio yang ikut, dan playlist yang akan digabung.
 */
export async function inspectBackupFile(file) {
  const { manifest, zipEntries } = await readBackupManifest(file);
  assertBackupManifest(manifest);

  const entryByPath = zipEntries ? new Map(zipEntries.map((e) => [e.path, e])) : null;
  let withAudioCount = 0;
  let audioBytes = 0;
  let duplicateCount = 0;

  for (const mt of manifest.tracks) {
    const entry = entryByPath && mt.audioPath ? entryByPath.get(mt.audioPath) : null;
    if (entry) {
      withAudioCount += 1;
      audioBytes += entry.uncompressedSize ?? 0;
    }
    if (mt.fingerprint) {
      const existing = await findTrackByFingerprint(mt.fingerprint).catch(() => null);
      if (existing) duplicateCount += 1;
    }
  }

  let mergePlaylistCount = 0;
  for (const bp of manifest.playlists ?? []) {
    if (bp?.id && (await getPlaylist(bp.id).catch(() => null))) mergePlaylistCount += 1;
  }

  return {
    fileName: file.name ?? 'backup',
    fileSize: file.size ?? 0,
    kind: manifest.kind ?? (zipEntries ? 'full' : 'metadata'),
    exportedAt: manifest.exportedAt ?? null,
    trackCount: manifest.tracks.length,
    duplicateCount,
    newTrackCount: manifest.tracks.length - duplicateCount,
    withAudioCount,
    missingAudioCount: manifest.tracks.length - withAudioCount,
    audioBytes,
    playlistCount: (manifest.playlists ?? []).length,
    mergePlaylistCount,
    artworkCount: Array.isArray(manifest.artwork) ? manifest.artwork.length : 0,
  };
}

export async function restoreBackupFile(file, onProgress) {
  const { manifest, zipEntries } = await readBackupManifest(file);
  assertBackupManifest(manifest);
  if (zipEntries) {
    onProgress?.({ stage: 'read-directory', current: 1, total: 1 });
    return restoreManifest(manifest, { zipEntries, zipFile: file, onProgress });
  }
  return restoreManifest(manifest, { onProgress });
}

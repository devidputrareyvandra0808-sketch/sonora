/**
 * Baca metadata audio secara lokal dari file (tanpa layanan online):
 * - ID3v2 (judul, artis, album, genre, tahun, nomor trek, artwork) dan ID3v1 untuk MP3.
 * - Durasi lewat elemen <audio> browser; elemen ini juga gerbang validasi:
 *   file yang tidak bisa dibaca browser dianggap rusak/tidak didukung.
 * - Format lain (WAV/OGG/dst.) memakai judul dari nama file.
 */

const textDecoder = new TextDecoder('utf-8');
const latinDecoder = new TextDecoder('iso-8859-1');

function decodePayload(payload, encoding) {
  try {
    if (encoding === 1) return new TextDecoder('utf-16le').decode(payload).replace(/^\uFEFF/, '');
    if (encoding === 2) return new TextDecoder('utf-16be').decode(payload).replace(/^\uFEFF/, '');
    if (encoding === 3) return textDecoder.decode(payload);
    return latinDecoder.decode(payload);
  } catch {
    return latinDecoder.decode(payload);
  }
}

function decodeTextFrame(bytes) {
  if (!bytes.length) return '';
  return decodePayload(bytes.subarray(1), bytes[0]);
}

function cleanText(value) {
  return (value ?? '').replace(/\0.*$/s, '').trim();
}

const GENRES_V1 = [
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz',
  'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno',
  'Industrial',
];

function normalizeGenre(raw) {
  const text = cleanText(raw);
  const match = text.match(/^\((\d+)\)$/);
  if (match) return GENRES_V1[Number(match[1])] ?? text;
  return text.replace(/^\(|\)$/g, '').trim();
}

function findTerminator(bytes, encoding, from) {
  if (encoding === 1 || encoding === 2) {
    for (let i = from; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return -1;
  }
  for (let i = from; i < bytes.length; i += 1) {
    if (bytes[i] === 0) return i;
  }
  return -1;
}

function parseApicFrame(bytes) {
  if (bytes.length < 4) return null;
  const encoding = bytes[0];
  const mimeEnd = findTerminator(bytes, encoding, 1);
  if (mimeEnd < 0) return null;
  const mime = latinDecoder.decode(bytes.subarray(1, mimeEnd)) || 'image/jpeg';
  let cursor = mimeEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
  if (cursor >= bytes.length) return null;
  cursor += 1; // tipe gambar (cover depan dsb.)
  const descEnd = findTerminator(bytes, encoding, cursor);
  if (descEnd < 0) return null;
  const dataStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
  if (dataStart >= bytes.length) return null;
  return new Blob([bytes.subarray(dataStart)], { type: mime.startsWith('image/') ? mime : 'image/jpeg' });
}

function parseUsltFrame(bytes) {
  // Struktur USLT: byte encoding, 3 byte bahasa, deskriptor berhenti-nul, lalu teks lirik.
  if (bytes.length < 5) return '';
  const encoding = bytes[0];
  const descEnd = findTerminator(bytes, encoding, 4);
  if (descEnd < 0) return '';
  const textStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
  if (textStart >= bytes.length) return '';
  const text = cleanText(decodePayload(bytes.subarray(textStart), encoding));
  return text.slice(0, 100000);
}

function parseId3v2(bytes) {
  const tags = {};
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return tags;

  const major = bytes[3];
  const syncsafeSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  let offset = 10;
  const end = Math.min(bytes.length, 10 + syncsafeSize);

  while (offset + 10 <= end) {
    const frameId = latinDecoder.decode(bytes.subarray(offset, offset + 4));
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    let frameSize;
    if (major >= 4) {
      frameSize = ((bytes[offset + 4] & 0x7f) << 21) | ((bytes[offset + 5] & 0x7f) << 14)
        | ((bytes[offset + 6] & 0x7f) << 7) | (bytes[offset + 7] & 0x7f);
    } else {
      frameSize = ((bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]) >>> 0;
    }
    if (frameSize <= 0) break;

    const dataStart = offset + 10;
    const dataEnd = Math.min(end, dataStart + frameSize);
    const payload = bytes.subarray(dataStart, dataEnd);

    switch (frameId) {
      case 'TIT2': tags.title = cleanText(decodeTextFrame(payload)); break;
      case 'TPE1': tags.artist = cleanText(decodeTextFrame(payload)); break;
      case 'TALB': tags.album = cleanText(decodeTextFrame(payload)); break;
      case 'TPE2': tags.albumArtist = cleanText(decodeTextFrame(payload)); break;
      case 'TCON': tags.genre = normalizeGenre(decodeTextFrame(payload)); break;
      case 'TYER':
      case 'TDRC': {
        const yearText = cleanText(decodeTextFrame(payload));
        const year = Number(yearText.slice(0, 4));
        if (Number.isFinite(year) && year > 0) tags.year = year;
        break;
      }
      case 'TRCK': {
        const trackNumber = Number.parseInt(cleanText(decodeTextFrame(payload)).split('/')[0], 10);
        if (Number.isFinite(trackNumber)) tags.trackNumber = trackNumber;
        break;
      }
      case 'APIC':
        tags.artworkBlob = parseApicFrame(payload) ?? tags.artworkBlob;
        break;
      case 'USLT':
        tags.lyrics = parseUsltFrame(payload) || tags.lyrics;
        break;
      default:
        break;
    }
    offset = dataEnd;
  }
  return tags;
}

function parseId3v1(bytes) {
  const tags = {};
  if (bytes.length < 128) return tags;
  const block = bytes.subarray(bytes.length - 128);
  if (latinDecoder.decode(block.subarray(0, 3)) !== 'TAG') return tags;

  const field = (start, length) => cleanText(latinDecoder.decode(block.subarray(start, start + length)));
  tags.title = field(3, 30);
  tags.artist = field(33, 30);
  tags.album = field(63, 30);
  const year = Number(field(93, 4));
  if (Number.isFinite(year) && year > 0) tags.year = year;
  if (block[125] === 0 && block[126] !== 0) tags.trackNumber = block[126];
  tags.genre = GENRES_V1[block[127]] ?? '';
  return Object.fromEntries(Object.entries(tags).filter(([, v]) => v !== '' && v != null));
}

export function titleFromFileName(fileName) {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function readAudioDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      fn(value);
    };

    const timer = window.setTimeout(
      () => finish(reject, new Error('File terlalu lama dibaca.')),
      12000,
    );

    audio.preload = 'metadata';
    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        finish(resolve, audio.duration);
      } else {
        finish(reject, new Error('Durasi lagu tidak terbaca.'));
      }
    }, { once: true });
    audio.addEventListener('error', () => {
      finish(reject, new Error('File rusak atau format tidak didukung browser ini.'));
    }, { once: true });

    audio.src = url;
  });
}

async function resizeArtwork(blob) {
  if (!blob) return null;
  if (blob.size <= 40_000) return blob;
  try {
    const bitmap = await createImageBitmap(blob);
    const maxEdge = 320;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return blob.size <= 500_000 ? blob : null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const resized = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    return resized ?? (blob.size <= 500_000 ? blob : null);
  } catch {
    return blob.size <= 500_000 ? blob : null;
  }
}

export async function hashBlob(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      /* jatuh ke FNV di bawah */
    }
  }
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `fnv${hash.toString(16)}`;
}

const EMPTY_TAGS = Object.freeze({
  title: '', artist: '', album: '', albumArtist: '', genre: '', year: null, trackNumber: null, artworkBlob: null, lyrics: '',
});

/** Baca lirik USLT dari blob audio yang sudah terimpor (tanpa memuat ulang metadata penuh). */
export async function extractEmbeddedLyrics(blob) {
  try {
    const headerBytes = new Uint8Array(await blob.slice(0, Math.min(blob.size, 2_500_000)).arrayBuffer());
    return parseId3v2(headerBytes).lyrics || '';
  } catch {
    return '';
  }
}

export async function parseFileMetadata(file) {
  let tags = { ...EMPTY_TAGS };
  try {
    const headerBytes = new Uint8Array(await file.slice(0, Math.min(file.size, 2_500_000)).arrayBuffer());
    tags = { ...EMPTY_TAGS, ...parseId3v2(headerBytes) };
  } catch {
    /* lanjut dengan fallback nama file */
  }

  if (!tags.title && file.size >= 128) {
    try {
      const trailerBytes = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
      tags = { ...tags, ...parseId3v1(trailerBytes) };
    } catch {
      /* abaikan */
    }
  }

  const duration = await readAudioDuration(file);
  const artworkBlob = await resizeArtwork(tags.artworkBlob);
  const artworkHash = artworkBlob ? await hashBlob(artworkBlob) : null;

  const title = tags.title || titleFromFileName(file.name) || 'Lagu tanpa judul';

  return {
    title,
    artist: tags.artist || 'Artis tidak diketahui',
    album: tags.album || 'Album tidak diketahui',
    albumArtist: tags.albumArtist || tags.artist || 'Artis tidak diketahui',
    genre: tags.genre || '',
    year: tags.year ?? null,
    trackNumber: tags.trackNumber ?? null,
    duration,
    artworkBlob,
    artworkHash,
    lyrics: tags.lyrics || '',
  };
}

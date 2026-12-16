/** Konstanta aplikasi SONORA. Penyimpanan lokal untuk file audio menyusul di Tahap 2 (IndexedDB). */

export const APP_NAME = 'SONORA';
export const APP_VERSION = '0.8.3';
export const STAGE_LABEL = 'Tahap 7 — UI, Notifikasi & Deploy';

/** Kunci localStorage HANYA untuk pengaturan tampilan kecil (tema/aksen). Audio tidak pernah disimpan di sini. */
export const SETTINGS_STORAGE_KEY = 'sonora-settings-v1';

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'dark', // 'dark' | 'light'
  accent: 'copper', // 'copper' | 'sage' | 'terracotta'
  volume: 0.8, // dipakai player pada Tahap 3
});

/** IndexedDB — semua audio/metadata/playlist tinggal di sini, lokal di perangkat. */
export const DB_NAME = 'sonora-db';
export const DB_VERSION = 2;

/** Awalan nama Cache Storage milik aplikasi (dipakai Service Worker Tahap 5 & "Hapus cache"). */
export const APP_CACHE_PREFIX = 'sonora-';
export const APP_CACHE_VERSION = 'sonora-v11';

/** Ekstensi audio yang ditawarkan file picker (dukungan putar mengikuti browser). */
export const AUDIO_ACCEPT = '.mp3,.wav,.m4a,.aac,.ogg,.oga,.flac,.opus,.webm,audio/*';

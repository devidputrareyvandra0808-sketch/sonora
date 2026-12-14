import { DB_NAME, DB_VERSION } from '../config.js';

/**
 * Lapisan IndexedDB SONORA.
 * - tracks: metadata + Blob audio + fingerprint anti-dobel + statistik putar.
 * - playlists: { id, name, description, createdAt, updatedAt, trackIds[] } (hanya ID, tanpa salinan audio).
 * - artwork: thumbnail kecil per album (id = hash isi gambar), dipakai bersama antar-lagu sealbum.
 */

let dbPromise = null;

export function openDatabase() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains('tracks')) {
        const tracks = db.createObjectStore('tracks', { keyPath: 'id' });
        tracks.createIndex('addedAt', 'addedAt');
        tracks.createIndex('lastPlayedAt', 'lastPlayedAt');
        tracks.createIndex('playCount', 'playCount');
        tracks.createIndex('fingerprint', 'fingerprint');
      }

      if (!db.objectStoreNames.contains('playlists')) {
        const playlists = db.createObjectStore('playlists', { keyPath: 'id' });
        playlists.createIndex('name', 'name');
        playlists.createIndex('createdAt', 'createdAt');
      }

      if (!db.objectStoreNames.contains('artwork')) {
        db.createObjectStore('artwork', { keyPath: 'id' });
      }

      // DB v2: appState menyimpan handle Folder Music (Chromium) dan keadaan lain.
      if (!db.objectStoreNames.contains('appState')) {
        db.createObjectStore('appState', { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Gagal membuka IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB terblokir tab lain. Tutup tab SONORA lain lalu coba lagi.'));
  });

  // Jika gagal sekali, jangan cache promise gagal selamanya.
  dbPromise.catch(() => { dbPromise = null; });

  return dbPromise;
}

export function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Operasi IndexedDB gagal'));
  });
}

export function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Transaksi IndexedDB gagal'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Transaksi IndexedDB dibatalkan'));
  });
}

export async function getAllFromStore(storeName) {
  const db = await openDatabase();
  return requestToPromise(db.transaction(storeName, 'readonly').objectStore(storeName).getAll());
}

export async function getFromStore(storeName, id) {
  if (id == null) return undefined;
  const db = await openDatabase();
  return requestToPromise(db.transaction(storeName, 'readonly').objectStore(storeName).get(id));
}

export async function putToStore(storeName, value) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(value);
  await transactionDone(tx);
  return value;
}

export async function deleteFromStore(storeName, id) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(id);
  await transactionDone(tx);
}

export async function clearStore(storeName) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).clear();
  await transactionDone(tx);
}

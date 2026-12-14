import { APP_CACHE_PREFIX } from '../config.js';

/** Estimasi & izin penyimpanan origin (IndexedDB + cache aplikasi + lainnya). */

export async function getStorageEstimate() {
  if (!navigator.storage?.estimate) {
    return { usage: null, quota: null, usagePercent: null };
  }
  try {
    const { usage = null, quota = null } = await navigator.storage.estimate();
    const usagePercent = usage != null && quota ? Math.min(100, Math.round((usage / quota) * 1000) / 10) : null;
    return { usage, quota, usagePercent };
  } catch {
    return { usage: null, quota: null, usagePercent: null };
  }
}

/** Minta browser menjaga data SONORA lebih lama. Browser boleh menolak — itu normal. */
export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) {
    return { supported: false, persisted: null };
  }
  try {
    const alreadyPersistent = navigator.storage.persisted
      ? await navigator.storage.persisted().catch(() => false)
      : false;
    if (alreadyPersistent) return { supported: true, persisted: true };
    const persisted = await navigator.storage.persist();
    return { supported: true, persisted };
  } catch {
    return { supported: true, persisted: false };
  }
}

/**
 * Hapus Cache Storage milik aplikasi saja (aset app-shell dari Service Worker).
 * Tidak menyentuh IndexedDB (musik & playlist) maupun pengaturan tema.
 * Mengembalikan daftar nama cache yang dihapus.
 */
export async function clearAppCaches() {
  if (!('caches' in window)) return [];
  const names = await caches.keys();
  const ours = names.filter((name) => name.startsWith(APP_CACHE_PREFIX));
  await Promise.all(ours.map((name) => caches.delete(name)));
  return ours;
}

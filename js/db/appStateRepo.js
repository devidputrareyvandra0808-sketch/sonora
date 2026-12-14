import { deleteFromStore, getFromStore, putToStore } from './db.js';

/** Penyimpanan kecil non-relasional: handle folder, preferensi lanjutan, dsb. */

export async function getAppState(key) {
  const record = await getFromStore('appState', key);
  return record?.value ?? null;
}

export async function setAppState(key, value) {
  await putToStore('appState', { key, value, updatedAt: Date.now() });
  return value;
}

export async function deleteAppState(key) {
  await deleteFromStore('appState', key);
}

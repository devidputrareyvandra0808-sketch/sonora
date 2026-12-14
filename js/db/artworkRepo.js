import { deleteFromStore, getFromStore, putToStore } from './db.js';

/** Thumbnail artwork bersama per album. ID = hash isi gambar setelah diresize kecil. */

export async function saveArtworkIfNeeded(id, blob) {
  if (!id || !blob) return null;
  const existing = await getFromStore('artwork', id);
  if (!existing) {
    await putToStore('artwork', { id, blob, createdAt: Date.now() });
  }
  return id;
}

export async function getArtworkBlob(id) {
  const record = await getFromStore('artwork', id);
  return record?.blob ?? null;
}

export async function deleteArtwork(id) {
  if (id) await deleteFromStore('artwork', id);
}

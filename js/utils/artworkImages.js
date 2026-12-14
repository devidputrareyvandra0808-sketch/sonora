import { getArtworkBlob } from '../db/artworkRepo.js';

/**
 * Isi <img data-artwork-img="artworkId"> dari thumbnail tersimpan.
 * Satu object URL dipakai bersama untuk artwork yang sama; URL yang dibuat
 * dicatat di urlRegistry agar pemanggil bisa me-revoke saat unmount/rerender.
 */
export async function hydrateArtworkImages(root, urlRegistry) {
  if (!root || !urlRegistry) return;
  const images = [...root.querySelectorAll('img[data-artwork-img]')]
    .filter((img) => img.dataset.artworkImg && !img.dataset.artworkLoaded);

  const urlByArtworkId = new Map();
  await Promise.all(images.map(async (img) => {
    const artworkId = img.dataset.artworkImg;
    try {
      let url = urlByArtworkId.get(artworkId);
      if (!url) {
        const blob = await getArtworkBlob(artworkId);
        if (!blob) return;
        url = URL.createObjectURL(blob);
        urlByArtworkId.set(artworkId, url);
        urlRegistry.add(url);
      }
      if (!img.isConnected) {
        // Halaman sudah berganti selagi blob dimuat; URL bersama tetap
        // dipakai elemen lain, jadi jangan di-revoke di sini.
        return;
      }
      img.src = url;
      img.dataset.artworkLoaded = 'true';
      img.hidden = false;
      img.parentElement?.classList.add('has-artwork');
    } catch {
      /* cover gagal dimuat -> fallback ikon tetap tampil */
    }
  }));
}

export function revokeArtworkUrls(urlRegistry) {
  if (!urlRegistry) return;
  urlRegistry.forEach((url) => URL.revokeObjectURL(url));
  urlRegistry.clear();
}

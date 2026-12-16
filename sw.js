/**
 * Service Worker SONORA — cache app-shell agar aplikasi bisa dibuka offline.
 * Cache-first untuk aset same-origin; navigasi offline jatuh ke index.html dari cache.
 * Data musik TIDAK disimpan di sini — musik tinggal di IndexedDB perangkat.
 * Naikkan APP_CACHE saat ada perubahan aset agar cache lama dibersihkan.
 */
const APP_CACHE = 'sonora-v12';

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './css/player.css',
  './css/pages.css',
  './js/app.js',
  './js/config.js',
  './js/router.js',
  './js/theme.js',
  './js/pwa.js',
  './js/db/db.js',
  './js/db/trackRepo.js',
  './js/db/playlistRepo.js',
  './js/db/artworkRepo.js',
  './js/import/metadata.js',
  './js/import/fileImport.js',
  './js/import/folderAccess.js',
  './js/import/zipArchive.js',
  './js/backup/backup.js',
  './js/player/playerController.js',
  './js/playlists/builtin.js',
  './js/ui/components.js',
  './js/ui/views/home.js',
  './js/ui/views/library.js',
  './js/ui/views/playlists.js',
  './js/ui/views/playlistDetail.js',
  './js/ui/views/nowPlaying.js',
  './js/ui/views/importPage.js',
  './js/ui/views/settings.js',
  './js/utils/format.js',
  './js/utils/storage.js',
  './js/utils/artworkImages.js',
  './js/db/appStateRepo.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('sonora-') && name !== APP_CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(APP_CACHE);
      const cached = await cache.match(request, { ignoreSearch: true });
      const isNavigation = request.mode === 'navigate';
      // Hard refresh (Ctrl+Shift+R / reload) harus benar-benar bypass cache —
      // tanpa ini cache-first akan tetap menyajikan aset lama sekali muat.
      const bypassCache = request.cache === 'reload' || request.cache === 'no-cache';
      // Aset kode selalu diambil dari jaringan saat online agar update UI
      // langsung tampil; cache hanya menjadi cadangan saat offline.
      const pathname = url.pathname.toLowerCase();
      const isAppCode = isNavigation || /\.(?:css|js|html|webmanifest)$/.test(pathname) || pathname.endsWith('/');

      async function networkFirst() {
        try {
          const fresh = await fetch(request, { cache: 'reload' });
          if (fresh && fresh.ok) cache.put(request, fresh.clone());
          return fresh;
        } catch (error) {
          if (cached) return cached;
          if (isNavigation) {
            const index = await cache.match('./index.html', { ignoreSearch: true });
            if (index) return index;
          }
          throw error;
        }
      }

      if (bypassCache || isAppCode) return networkFirst();

      if (cached) {
        // Segarkan cache di belakang layar untuk kunjungan berikutnya.
        fetch(request)
          .then((fresh) => {
            if (fresh && fresh.ok) cache.put(request, fresh.clone());
          })
          .catch(() => { /* offline: cache lama tetap dipakai */ });
        return cached;
      }

      return networkFirst();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

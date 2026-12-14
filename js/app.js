/** Bootstrap SONORA — Tahap 6 (Folder Music + Backup/Restore).
 *  Deploy gratis ke GitHub Pages menyusul di Tahap 7. */

import { initRouter } from './router.js';
import { initTheme, toggleTheme } from './theme.js';
import home from './ui/views/home.js';
import library from './ui/views/library.js';
import playlists from './ui/views/playlists.js';
import playlistDetail from './ui/views/playlistDetail.js';
import nowPlaying from './ui/views/nowPlaying.js';
import importPage from './ui/views/importPage.js';
import settings from './ui/views/settings.js';
import { initPlayer } from './player/playerController.js';
import { initPwa } from './pwa.js';

function updateConnectionLabels() {
  const online = navigator.onLine;
  document.querySelectorAll('.js-connection-status').forEach((el) => {
    el.textContent = online ? 'Online' : 'Offline';
  });
  document.querySelectorAll('.connection-pill').forEach((pill) => {
    pill.dataset.state = online ? 'online' : 'offline';
  });
}

function init() {
  initTheme();
  initPlayer();
  initPwa();

  document.querySelectorAll('.js-theme-toggle').forEach((button) => {
    button.addEventListener('click', toggleTheme);
  });

  updateConnectionLabels();
  window.addEventListener('online', updateConnectionLabels);
  window.addEventListener('offline', updateConnectionLabels);

  const outlet = document.getElementById('view');
  if (!outlet) throw new Error('Elemen #view tidak ditemukan');

  initRouter(
    {
      home,
      library,
      playlists,
      'playlist-detail': playlistDetail,
      'now-playing': nowPlaying,
      import: importPage,
      settings,
    },
    outlet,
  );
}

init();

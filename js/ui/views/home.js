import { emptyRow, escapeHtml, icon, pageHead } from '../components.js';
import { listTracks } from '../../db/trackRepo.js';
import { getAppState } from '../../db/appStateRepo.js';
import { listPlaylists } from '../../db/playlistRepo.js';
import { formatDate, formatDuration } from '../../utils/format.js';
import { setQueueAndPlay, subscribePlayer } from '../../player/playerController.js';
import { hydrateArtworkImages, revokeArtworkUrls } from '../../utils/artworkImages.js';

let artworkUrls = new Set();
let lastTracks = [];
let unsubscribePlayer = null;

/** Beranda — ringkasan & sorotan dari IndexedDB sungguhan (Tahap 2). */

function trackRow(track) {
  return `
    <div class="item-row track-row" data-track-id="${escapeHtml(track.id)}">
      <span class="item-art track-art" aria-hidden="true"><img data-artwork-img="${escapeHtml(track.artworkId ?? '')}" alt="" hidden /><span class="track-art-fallback">${icon('music')}</span></span>
      <button class="item-main track-main-btn" type="button" data-play-track="${escapeHtml(track.id)}" aria-label="Putar ${escapeHtml(track.title)}">
        <strong>${escapeHtml(track.title)}</strong>
        <small>${escapeHtml(track.artist)} — ${escapeHtml(track.album)}</small>
      </button>
      <span class="track-meta">${formatDuration(track.duration)} · ${formatDate(track.addedAt)}</span>
    </div>`;
}

function shuffled(tracks) {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function section(titleId, title, bodyHtml) {
  return `
    <section class="home-section" aria-labelledby="${titleId}">
      <h2 id="${titleId}">${title}</h2>
      ${bodyHtml}
    </section>`;
}

export default {
  title: 'Beranda',
  label: 'Beranda',

  async render() {
    const [tracks, playlists] = await Promise.all([
      listTracks().catch(() => []),
      listPlaylists().catch(() => []),
    ]);
    lastTracks = tracks;
    const lastBackup = await getAppState('lastBackup').catch(() => null);
    const backupDays = lastBackup?.at ? Math.floor((Date.now() - lastBackup.at) / 86400000) : null;
    const backupReminder = tracks.length && (!lastBackup?.at || backupDays >= 30)
      ? `
        <div class="backup-reminder" role="note">
          ${icon('shield')}
          <span class="backup-reminder-text">
            <strong>${lastBackup?.at ? `Terakhir backup ${backupDays} hari lalu` : 'Belum pernah backup di perangkat ini'}</strong>
            <small>${lastBackup?.at ? `${formatDate(lastBackup.at)} — sebaiknya buat backup penuh lagi.` : 'Koleksi bisa hilang kalau data browser terhapus. Buat backup sekarang.'}</small>
          </span>
          <a class="btn btn-ghost" href="#/settings">Backup</a>
        </div>`
      : '';

    const albumCount = new Set(
      tracks.map((t) => `${String(t.album ?? '').toLowerCase()}|${String(t.artist ?? '').toLowerCase()}`),
    ).size;
    const favoriteCount = tracks.filter((t) => t.isFavorite).length;
    const recentlyPlayed = tracks
      .filter((t) => t.lastPlayedAt)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
      .slice(0, 5);
    const favorites = tracks.filter((t) => t.isFavorite).slice(0, 5);

    const hero = tracks.length === 0
      ? `
        <section class="home-hero">
          <div class="home-hero-art" aria-hidden="true">${icon('library')}</div>
          <div>
            <h2>Ruang musikmu masih kosong</h2>
            <p>Impor lagu pertamamu untuk mulai.</p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="#/import">${icon('import')} Impor Musik</a>
              <a class="btn btn-ghost" href="#/library">Lihat Library</a>
            </div>
          </div>
        </section>`
      : `
        <section class="home-hero">
          <div class="home-hero-art" aria-hidden="true">${icon('music')}</div>
          <div>
            <h2>${tracks.length} lagu tersimpan lokal</h2>
            <div class="hero-actions">
              <button class="btn btn-primary" type="button" data-play-all>${icon('play')} Putar Semua</button>
              <button class="btn btn-ghost" type="button" data-shuffle-all>${icon('shuffle')} Acak</button>
              <a class="btn btn-ghost" href="#/library">${icon('library')} Buka Library</a>
              <a class="btn btn-ghost" href="#/import">${icon('import')} Impor Lagi</a>
            </div>
          </div>
        </section>`;

    const playlistRows = playlists.slice(0, 5).map((playlist) => {
      const byId = new Map(tracks.map((t) => [t.id, t]));
      const inPlaylist = (playlist.trackIds ?? []).map((id) => byId.get(id)).filter(Boolean);
      const seconds = inPlaylist.reduce((sum, t) => sum + (t.duration ?? 0), 0);
      return `
        <a class="item-row" href="#/playlist/${encodeURIComponent(playlist.id)}">
          <span class="item-art" aria-hidden="true">${icon('playlist')}</span>
          <span class="item-main"><strong>${escapeHtml(playlist.name)}</strong><small>${escapeHtml(playlist.description ?? '')}</small></span>
          <span class="track-meta">${inPlaylist.length} lagu · ${formatDuration(seconds)}</span>
        </a>`;
    }).join('');

    return `
      ${pageHead({ title: 'Selamat datang di SONORA' })}

      ${hero}
      ${backupReminder}

      <dl class="stat-row" aria-label="Ringkasan koleksi">
        <div class="stat-item"><dt>Total lagu</dt><dd>${tracks.length}</dd></div>
        <div class="stat-item"><dt>Album</dt><dd>${albumCount}</dd></div>
        <div class="stat-item"><dt>Playlist kamu</dt><dd>${playlists.length}</dd></div>
        <div class="stat-item"><dt>Favorit</dt><dd>${favoriteCount}</dd></div>
      </dl>

      ${section(
        'home-recent',
        'Terakhir diputar',
        recentlyPlayed.length
          ? recentlyPlayed.map(trackRow).join('')
          : emptyRow('clock', 'Belum ada riwayat putar.'),
      )}

      ${section(
        'home-added',
        'Baru saja ditambahkan',
        tracks.length
          ? tracks.slice(0, 5).map(trackRow).join('')
          : emptyRow('plus', 'Belum ada lagu baru.'),
      )}

      ${section(
        'home-favorite',
        'Favorit',
        favorites.length
          ? favorites.map(trackRow).join('')
          : emptyRow('heart', 'Belum ada favorit.'),
      )}

      ${section(
        'home-playlists',
        'Playlist kamu',
        playlistRows || emptyRow('playlist', 'Belum ada playlist.'),
      )}`;
  },

  mount(rootElement) {
    void hydrateArtworkImages(rootElement, artworkUrls);
    unsubscribePlayer?.();
    unsubscribePlayer = subscribePlayer((snap) => {
      rootElement.querySelectorAll('[data-track-id]').forEach((row) => {
        row.classList.toggle('is-playing', snap.track?.id === row.dataset.trackId);
      });
    });

    rootElement.addEventListener('click', async (event) => {
      if (event.target.closest('[data-play-all]')) {
        if (lastTracks.length) await setQueueAndPlay(lastTracks, 0);
        return;
      }
      if (event.target.closest('[data-shuffle-all]')) {
        if (lastTracks.length) await setQueueAndPlay(shuffled(lastTracks), 0);
        return;
      }
      const playBtn = event.target.closest('[data-play-track]');
      if (!playBtn) return;
      await setQueueAndPlay(lastTracks, playBtn.dataset.playTrack);
    });
  },

  unmount() {
    unsubscribePlayer?.();
    unsubscribePlayer = null;
    revokeArtworkUrls(artworkUrls);
  },
};

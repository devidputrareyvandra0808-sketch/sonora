import { emptyState, escapeHtml, icon, openActionSheet, pageHead } from '../components.js';
import { builtinByKind, builtinRouteParam, tracksForBuiltin } from '../../playlists/builtin.js';
import {
  deletePlaylist,
  getPlaylist,
  removeTrackFromPlaylist,
  updatePlaylist,
} from '../../db/playlistRepo.js';
import { listTracks, updateTrack } from '../../db/trackRepo.js';
import { addToQueue, playTrackNext, setQueueAndPlay, subscribePlayer } from '../../player/playerController.js';
import { formatDuration } from '../../utils/format.js';
import { hydrateArtworkImages, revokeArtworkUrls } from '../../utils/artworkImages.js';

let artworkUrls = new Set();

/** Detail playlist bawaan & buatan pengguna: putar/acak, favorit, urutkan, keluarkan lagu. */

let detail = null; // { kind: 'builtin'|'user', builtinKind, playlist, tracks }
let unsubscribePlayer = null;

function shuffled(tracks) {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function trackRow(track, index, total, isUser) {
  const favActive = track.isFavorite ? ' is-favorite' : '';
  return `
    <div class="item-row track-row" data-track-row data-track-id="${escapeHtml(track.id)}">
      <span class="item-art track-art" aria-hidden="true"><img data-artwork-img="${escapeHtml(track.artworkId ?? '')}" alt="" hidden /><span class="track-art-fallback">${icon('music')}</span></span>
      <button class="item-main track-main-btn" type="button" data-play-track="${escapeHtml(track.id)}" aria-label="Putar ${escapeHtml(track.title)}">
        <strong>${escapeHtml(track.title)}</strong>
        <small>${escapeHtml(track.artist)} — ${escapeHtml(track.album)}</small>
      </button>
      <span class="track-meta">${formatDuration(track.duration)}</span>
      <button class="icon-btn fav-btn${favActive}" type="button" data-fav-track="${escapeHtml(track.id)}" aria-pressed="${track.isFavorite ? 'true' : 'false'}" aria-label="${track.isFavorite ? 'Hapus dari favorit' : 'Tambah ke favorit'}" title="Favorit">${icon('heart')}</button>
      <button class="icon-btn" type="button" data-track-menu="${escapeHtml(track.id)}" aria-haspopup="menu" aria-label="Menu lagu ${escapeHtml(track.title)}" title="Menu lagu">${icon('dots')}</button>
    </div>`;
}

function notFoundHtml() {
  return `
    ${pageHead({ title: 'Playlist tidak ditemukan' })}
    ${emptyState({
      iconName: 'playlist',
      title: 'Playlist sudah tidak ada',
      text: 'Playlist ini mungkin sudah dihapus.',
      actionLabel: 'Semua Playlist',
      actionHref: '#/playlists',
    })}`;
}

export default {
  title: 'Playlist',
  label: 'Playlist',

  async render(param) {
    const allTracks = await listTracks().catch(() => []);
    const byId = new Map(allTracks.map((t) => [t.id, t]));

    if (param?.startsWith('builtin:')) {
      const kind = param.slice('builtin:'.length);
      const def = builtinByKind(kind);
      if (!def) return notFoundHtml();
      const tracks = tracksForBuiltin(allTracks, kind);
      detail = { kind: 'builtin', builtinKind: kind, def, playlist: null, tracks, isUser: false };
    } else {
      const playlist = param ? await getPlaylist(param).catch(() => null) : null;
      if (!playlist) return notFoundHtml();
      const tracks = (playlist.trackIds ?? []).map((id) => byId.get(id)).filter(Boolean);
      detail = { kind: 'user', builtinKind: null, def: null, playlist, tracks, isUser: true };
    }

    const name = detail.isUser ? detail.playlist.name : detail.def.name;
    const seconds = detail.tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0);
    const disabled = detail.tracks.length === 0 ? 'disabled' : '';

    return `
      <a class="btn btn-ghost" href="#/playlists" style="margin-bottom:var(--space-5)">${icon('back')} Semua Playlist</a>
      ${pageHead({ title: escapeHtml(name) })}
      ${detail.isUser && detail.playlist.description ? `<p class="muted" style="margin-top:calc(var(--space-2) * -1)">${escapeHtml(detail.playlist.description)}</p>` : ''}
      <p class="muted small" style="margin-top:0">${detail.tracks.length} lagu · ${formatDuration(seconds)}</p>

      <div class="detail-actions">
        <button class="btn btn-primary" type="button" id="detailPlayBtn" ${disabled}>${icon('play')} Putar</button>
        <button class="btn btn-ghost" type="button" id="detailShuffleBtn" ${disabled}>${icon('shuffle')} Acak</button>
        ${detail.isUser ? `
          <button class="icon-btn detail-menu-btn" type="button" id="detailMenuBtn" aria-haspopup="menu" aria-label="Menu playlist ${escapeHtml(name)}" title="Menu playlist">${icon('dots')}</button>
        ` : ''}
      </div>

      ${detail.tracks.length
        ? `<div class="track-list">${detail.tracks.map((track, i) => trackRow(track, i, detail.tracks.length, detail.isUser)).join('')}</div>`
        : emptyState({
            iconName: 'playlist',
            title: 'Belum ada lagu',
            text: detail.kind === 'builtin' && detail.builtinKind === 'favorites'
              ? 'Tandai lagu dengan hati untuk mengisinya.'
              : 'Tambahkan lagu dari Library lewat mode Kelola.',
            actionLabel: 'Buka Library',
            actionHref: '#/library',
          })}

      <dialog class="confirm-dialog" id="detailPlaylistDialog" aria-labelledby="detailPlaylistTitle">
        <form id="detailPlaylistForm">
          <div class="dialog-body">
            <h2 id="detailPlaylistTitle">Edit Playlist</h2>
            <div class="form-field">
              <label for="detailPlaylistName">Nama</label>
              <input class="search-field" id="detailPlaylistName" type="text" required maxlength="80" autocomplete="off" />
            </div>
            <div class="form-field" style="margin-bottom:0">
              <label for="detailPlaylistDesc">Deskripsi <span class="faint">(opsional)</span></label>
              <textarea class="search-field" id="detailPlaylistDesc" maxlength="300"></textarea>
            </div>
          </div>
          <div class="dialog-actions">
            <button class="btn btn-ghost" type="button" id="cancelDetailEditBtn">Batal</button>
            <button class="btn btn-primary" type="submit">Simpan</button>
          </div>
        </form>
      </dialog>

      <dialog class="confirm-dialog" id="detailDeleteDialog" aria-labelledby="detailDeleteTitle">
        <div class="dialog-body">
          <h2 id="detailDeleteTitle">Hapus playlist?</h2>
          <p id="detailDeleteText">Playlist akan dihapus. Lagu-lagunya tetap aman di Library.</p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelDetailDeleteBtn">Batal</button>
          <button class="btn btn-danger" type="button" id="confirmDetailDeleteBtn">Hapus Playlist</button>
        </div>
      </dialog>`;
  },

  mount(rootElement) {
    if (!detail) return;

    void hydrateArtworkImages(rootElement, artworkUrls);
    unsubscribePlayer?.();
    unsubscribePlayer = subscribePlayer((snap) => {
      rootElement.querySelectorAll('[data-track-row]').forEach((row) => {
        row.classList.toggle('is-playing', snap.track?.id === row.dataset.trackId);
      });
    });

    const rerender = () => window.dispatchEvent(new CustomEvent('sonora:data-changed'));
    const trackById = (id) => detail.tracks.find((t) => t.id === id);

    async function toggleFavorite(track) {
      const nextValue = !track.isFavorite;
      await updateTrack(track.id, { isFavorite: nextValue });
      track.isFavorite = nextValue;
      rerender();
    }

    async function moveTrack(trackId, direction) {
      if (!detail.isUser) return;
      const ids = [...detail.playlist.trackIds];
      const index = ids.indexOf(trackId);
      const target = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || target < 0 || target >= ids.length) return;
      [ids[index], ids[target]] = [ids[target], ids[index]];
      await updatePlaylist(detail.playlist.id, { trackIds: ids });
      rerender();
    }

    rootElement.querySelector('#detailPlayBtn')?.addEventListener('click', async () => {
      if (detail.tracks.length) await setQueueAndPlay(detail.tracks, 0);
    });
    rootElement.querySelector('#detailShuffleBtn')?.addEventListener('click', async () => {
      if (detail.tracks.length) await setQueueAndPlay(shuffled(detail.tracks), 0);
    });

    const editDialog = rootElement.querySelector('#detailPlaylistDialog');
    const deleteDialog = rootElement.querySelector('#detailDeleteDialog');
    rootElement.querySelector('#cancelDetailEditBtn')?.addEventListener('click', () => editDialog?.close());
    rootElement.querySelector('#cancelDetailDeleteBtn')?.addEventListener('click', () => deleteDialog?.close());
    rootElement.querySelector('#detailPlaylistForm')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!detail.isUser) return;
      const name = rootElement.querySelector('#detailPlaylistName')?.value.trim() ?? '';
      if (!name) return;
      const description = rootElement.querySelector('#detailPlaylistDesc')?.value.trim() ?? '';
      await updatePlaylist(detail.playlist.id, { name, description });
      editDialog?.close();
      rerender();
    });
    rootElement.querySelector('#confirmDetailDeleteBtn')?.addEventListener('click', async (event) => {
      if (!detail.isUser) return;
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        await deletePlaylist(detail.playlist.id);
        deleteDialog?.close();
        window.location.hash = '#/playlists';
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } finally {
        btn.disabled = false;
      }
    });

    rootElement.addEventListener('click', async (event) => {
      const trackMenuBtn = event.target.closest('[data-track-menu]');
      if (trackMenuBtn) {
        const track = trackById(trackMenuBtn.dataset.trackMenu);
        if (!track) return;
        const index = detail.tracks.findIndex((t) => t.id === track.id);
        const items = [
          {
            label: 'Putar', iconName: 'play',
            onClick: () => { void setQueueAndPlay(detail.tracks, track.id); },
          },
          {
            label: 'Putar Selanjutnya', iconName: 'next',
            onClick: () => playTrackNext(track),
          },
          {
            label: 'Tambah ke Antrean', iconName: 'playlist',
            onClick: () => addToQueue(track),
          },
          {
            label: track.isFavorite ? 'Hapus dari Favorit' : 'Tambah ke Favorit', iconName: 'heart',
            onClick: () => { void toggleFavorite(track); },
          },
        ];
        if (detail.isUser) {
          items.push(
            {
              label: 'Pindah ke Atas', iconName: 'prev', disabled: index <= 0,
              onClick: () => { void moveTrack(track.id, 'up'); },
            },
            {
              label: 'Pindah ke Bawah', iconName: 'next', disabled: index < 0 || index >= detail.tracks.length - 1,
              onClick: () => { void moveTrack(track.id, 'down'); },
            },
            {
              label: 'Hapus dari Playlist', iconName: 'trash', danger: true,
              onClick: () => {
                void removeTrackFromPlaylist(detail.playlist.id, track.id).then(() => rerender());
              },
            },
          );
        }
        openActionSheet({ title: track.title, items });
        return;
      }

      const favBtn = event.target.closest('[data-fav-track]');
      if (favBtn) {
        const track = trackById(favBtn.dataset.favTrack);
        if (track) await toggleFavorite(track);
        return;
      }

      const playBtn = event.target.closest('[data-play-track]');
      if (playBtn) {
        await setQueueAndPlay(detail.tracks, playBtn.dataset.playTrack);
        return;
      }

      const detailMenuBtn = event.target.closest('#detailMenuBtn');
      if (detailMenuBtn && detail.isUser) {
        openActionSheet({
          title: detail.playlist.name,
          items: [
            {
              label: 'Edit Playlist', iconName: 'edit',
              onClick: () => {
                const nameInput = rootElement.querySelector('#detailPlaylistName');
                const descInput = rootElement.querySelector('#detailPlaylistDesc');
                if (nameInput) nameInput.value = detail.playlist.name ?? '';
                if (descInput) descInput.value = detail.playlist.description ?? '';
                editDialog?.showModal();
                nameInput?.select();
              },
            },
            {
              label: 'Hapus Playlist', iconName: 'trash', danger: true,
              onClick: () => {
                const text = rootElement.querySelector('#detailDeleteText');
                if (text) text.textContent = `“${detail.playlist.name}” akan dihapus. Lagu-lagunya tetap aman di Library.`;
                deleteDialog?.showModal();
              },
            },
          ],
        });
        return;
      }

    });
  },

  unmount() {
    unsubscribePlayer?.();
    unsubscribePlayer = null;
    revokeArtworkUrls(artworkUrls);
    // Action sheet <dialog> membersihkan dirinya sendiri saat ditutup.
  },
};

// Dipertahankan agar route builtin tetap terbaca jelas di router.
export { builtinRouteParam };

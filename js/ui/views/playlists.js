import { emptyState, escapeHtml, icon, openActionSheet, pageHead } from '../components.js';
import { BUILTIN_PLAYLISTS, builtinRouteParam, tracksForBuiltin } from '../../playlists/builtin.js';
import {
  createPlaylist,
  deletePlaylist,
  listPlaylists,
  updatePlaylist,
} from '../../db/playlistRepo.js';
import { listTracks } from '../../db/trackRepo.js';
import { setQueueAndPlay } from '../../player/playerController.js';
import { formatDuration } from '../../utils/format.js';

let lastTracks = [];
let lastPlaylists = [];

function tracksForMenuKey(key) {
  if (key.startsWith('builtin:')) {
    return tracksForBuiltin(lastTracks, key.slice('builtin:'.length));
  }
  const playlist = lastPlaylists.find((item) => item.id === key);
  if (!playlist) return [];
  const byId = new Map(lastTracks.map((t) => [t.id, t]));
  return (playlist.trackIds ?? []).map((id) => byId.get(id)).filter(Boolean);
}

function shuffled(tracks) {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function playlistRow({ menuKey, name, description, iconName, count, seconds, href, isUser }) {
  return `
    <div class="item-row" data-playlist-key="${escapeHtml(menuKey)}" data-playlist-name="${escapeHtml(name)}">
      <a class="playlist-link" href="${href}" aria-label="Buka playlist ${escapeHtml(name)}">
        <span class="item-art" aria-hidden="true">${icon(iconName)}</span>
        <span class="item-main">
          <strong>${escapeHtml(name)}</strong>
          <small>${escapeHtml(description)}</small>
        </span>
        <span class="track-meta">${count} lagu · ${formatDuration(seconds)}</span>
      </a>
      <button class="icon-btn" type="button" data-playlist-menu aria-haspopup="menu" aria-label="Menu playlist ${escapeHtml(name)}" title="Menu playlist">${icon('dots')}</button>
    </div>`;
}

export default {
  title: 'Playlist',
  label: 'Playlist',

  async render() {
    const [tracks, playlists] = await Promise.all([
      listTracks().catch(() => []),
      listPlaylists().catch(() => []),
    ]);
    lastTracks = tracks;
    lastPlaylists = playlists;
    const byId = new Map(tracks.map((t) => [t.id, t]));

    const builtinRows = BUILTIN_PLAYLISTS.map((def) => {
      const songs = tracksForBuiltin(tracks, def.kind);
      return playlistRow({
        menuKey: builtinRouteParam(def.kind),
        name: def.name,
        description: def.description,
        iconName: def.iconName,
        count: songs.length,
        seconds: songs.reduce((sum, t) => sum + (t.duration ?? 0), 0),
        href: `#/playlist/${encodeURIComponent(builtinRouteParam(def.kind))}`,
        isUser: false,
      });
    }).join('');

    const myRows = playlists.map((playlist) => {
      const songs = (playlist.trackIds ?? []).map((id) => byId.get(id)).filter(Boolean);
      return playlistRow({
        menuKey: playlist.id,
        name: playlist.name,
        description: playlist.description || `${songs.length} lagu`,
        iconName: 'playlist',
        count: songs.length,
        seconds: songs.reduce((sum, t) => sum + (t.duration ?? 0), 0),
        href: `#/playlist/${encodeURIComponent(playlist.id)}`,
        isUser: true,
      });
    }).join('');

    return `
      <div class="playlist-head-row">
        ${pageHead({ title: 'Playlist' })}
        <button class="btn btn-primary" type="button" id="createPlaylistBtn">${icon('plus')} Buat Playlist</button>
      </div>

      <section class="builtin-list" aria-labelledby="builtin-playlists-title">
        <h2 id="builtin-playlists-title">Bawaan</h2>
        ${builtinRows}
      </section>

      <section class="home-section" aria-labelledby="my-playlists-title">
        <h2 id="my-playlists-title">Playlist kamu</h2>
        ${myRows || emptyState({
          iconName: 'playlist',
          title: 'Belum ada playlist',
          text: 'Buat playlist pertamamu, lalu tambahkan lagu dari Library lewat mode Kelola.',
          headingLevel: 3,
        })}
      </section>

      <dialog class="confirm-dialog" id="playlistDialog" aria-labelledby="playlistDialogTitle">
        <form id="playlistForm">
          <div class="dialog-body">
            <h2 id="playlistDialogTitle">Playlist Baru</h2>
            <div class="form-field">
              <label for="playlistNameInput">Nama</label>
              <input class="search-field" id="playlistNameInput" type="text" required maxlength="80" placeholder="cth. Santai Pagi" autocomplete="off" />
            </div>
            <div class="form-field" style="margin-bottom:0">
              <label for="playlistDescInput">Deskripsi <span class="faint">(opsional)</span></label>
              <textarea class="search-field" id="playlistDescInput" maxlength="300" placeholder="Teman untuk perjalanan pagi…"></textarea>
            </div>
          </div>
          <div class="dialog-actions">
            <button class="btn btn-ghost" type="button" id="cancelPlaylistBtn">Batal</button>
            <button class="btn btn-primary" type="submit" id="savePlaylistBtn">Simpan</button>
          </div>
        </form>
      </dialog>

      <dialog class="confirm-dialog" id="deletePlaylistDialog" aria-labelledby="deletePlaylistTitle">
        <div class="dialog-body">
          <h2 id="deletePlaylistTitle">Hapus playlist?</h2>
          <p id="deletePlaylistText">Playlist akan dihapus. Lagu-lagunya tetap aman di Library.</p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelDeletePlaylistBtn">Batal</button>
          <button class="btn btn-danger" type="button" id="confirmDeletePlaylistBtn">Hapus Playlist</button>
        </div>
      </dialog>`;
  },

  mount(rootElement) {
    const dialog = rootElement.querySelector('#playlistDialog');
    const dialogTitle = rootElement.querySelector('#playlistDialogTitle');
    const form = rootElement.querySelector('#playlistForm');
    const nameInput = rootElement.querySelector('#playlistNameInput');
    const descInput = rootElement.querySelector('#playlistDescInput');
    const deleteDialog = rootElement.querySelector('#deletePlaylistDialog');
    const deleteText = rootElement.querySelector('#deletePlaylistText');
    let editingId = null;
    let pendingDeleteId = null;

    rootElement.querySelector('#createPlaylistBtn')?.addEventListener('click', () => {
      editingId = null;
      if (dialogTitle) dialogTitle.textContent = 'Playlist Baru';
      if (nameInput) nameInput.value = '';
      if (descInput) descInput.value = '';
      dialog?.showModal();
      nameInput?.focus();
    });

    rootElement.querySelector('#cancelPlaylistBtn')?.addEventListener('click', () => dialog?.close());

    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = nameInput?.value.trim() ?? '';
      if (!name) return;
      const description = descInput?.value.trim() ?? '';
      try {
        if (editingId) await updatePlaylist(editingId, { name, description });
        else await createPlaylist({ name, description });
        dialog?.close();
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } catch (error) {
        console.error(error);
      }
    });

    rootElement.querySelector('#cancelDeletePlaylistBtn')?.addEventListener('click', () => deleteDialog?.close());
    rootElement.querySelector('#confirmDeletePlaylistBtn')?.addEventListener('click', async (event) => {
      if (!pendingDeleteId) return;
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        await deletePlaylist(pendingDeleteId);
        deleteDialog?.close();
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } catch (error) {
        console.error(error);
      } finally {
        btn.disabled = false;
        pendingDeleteId = null;
      }
    });

    rootElement.addEventListener('click', (event) => {
      const menuBtn = event.target.closest('[data-playlist-menu]');
      if (!menuBtn) return;
      const wrap = menuBtn.closest('[data-playlist-key]');
      const key = wrap?.dataset.playlistKey;
      if (!key) return;

      const songs = tracksForMenuKey(key);
      const playlist = lastPlaylists.find((item) => item.id === key);
      const items = [
        {
          label: 'Putar', iconName: 'play', disabled: !songs.length,
          onClick: () => { if (songs.length) void setQueueAndPlay(songs, 0); },
        },
        {
          label: 'Putar Acak', iconName: 'shuffle', disabled: !songs.length,
          onClick: () => { if (songs.length) void setQueueAndPlay(shuffled(songs), 0); },
        },
      ];
      if (playlist) {
        items.push(
          {
            label: 'Edit', iconName: 'edit',
            onClick: () => {
              editingId = playlist.id;
              if (dialogTitle) dialogTitle.textContent = 'Edit Playlist';
              if (nameInput) nameInput.value = playlist.name ?? '';
              if (descInput) descInput.value = playlist.description ?? '';
              dialog?.showModal();
              nameInput?.focus();
              nameInput?.select();
            },
          },
          {
            label: 'Hapus Playlist', iconName: 'trash', danger: true,
            onClick: () => {
              pendingDeleteId = playlist.id;
              if (deleteText) deleteText.textContent = `“${playlist.name}” akan dihapus. Lagu-lagunya tetap aman di Library.`;
              deleteDialog?.showModal();
            },
          },
        );
      }
      openActionSheet({ title: wrap.dataset.playlistName || 'Playlist', items });
    });
  },

  unmount() {
    // Action sheet <dialog> membersihkan dirinya sendiri saat ditutup.
  },
};

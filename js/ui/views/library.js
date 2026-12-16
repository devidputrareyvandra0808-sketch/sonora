import { emptyState, escapeHtml, icon, openActionSheet, pageHead } from '../components.js';
import { deleteTrack, listTracks, updateTrack } from '../../db/trackRepo.js';
import {
  addTracksToPlaylist,
  createPlaylist,
  listPlaylists,
} from '../../db/playlistRepo.js';
import { BUILTIN_PLAYLISTS, builtinRouteParam } from '../../playlists/builtin.js';
import { addToQueue, getPlayerState, playTrackNext, setQueueAndPlay, subscribePlayer } from '../../player/playerController.js';
import { createFingerprint } from '../../import/fileImport.js';
import { formatDuration } from '../../utils/format.js';
import { hydrateArtworkImages, revokeArtworkUrls } from '../../utils/artworkImages.js';

let artworkUrls = new Set();

/** Library — kategori, pencarian, pengurutan, grup album/artis, multi-select, edit metadata, favorit, hapus. */

let tracksCache = [];
let playlistsCache = [];
let unsubscribePlayer = null;
let sortDocumentClickHandler = null;
let sortDocumentKeyHandler = null;

const CATEGORIES = [
  { key: 'all', label: 'Semua Lagu' },
  { key: 'favorites', label: 'Favorit' },
  { key: 'recent-added', label: 'Baru Ditambahkan' },
  { key: 'recent-played', label: 'Terakhir Diputar' },
  { key: 'albums', label: 'Album' },
  { key: 'artists', label: 'Artis' },
  { key: 'playlists', label: 'Playlist' },
];

const SORTS = {
  'added-desc': (a, b) => b.addedAt - a.addedAt,
  'title-asc': (a, b) => a.title.localeCompare(b.title, 'id'),
  'artist-asc': (a, b) => a.artist.localeCompare(b.artist, 'id') || a.title.localeCompare(b.title, 'id'),
  'album-asc': (a, b) => a.album.localeCompare(b.album, 'id') || a.title.localeCompare(b.title, 'id'),
  'duration-asc': (a, b) => a.duration - b.duration,
  'duration-desc': (a, b) => b.duration - a.duration,
};

function shuffledTracks(tracks) {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function albumKey(track) {
  return `${track.album ?? ''}|${track.artist ?? ''}`.toLowerCase();
}

function searchableText(track) {
  return [track.title, track.artist, track.album, track.albumArtist, track.genre, track.originalFileName]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function trackRowHtml(track, state) {
  const selected = state.selected.has(track.id);
  const favClass = track.isFavorite ? ' is-favorite' : '';
  const unavailableText = track.folderAvailable === false
    ? ' · Folder tidak tersedia'
    : track.sourceType === 'backup-metadata'
      ? ' · Audio tidak ada'
      : track.sourceType === 'folder'
        ? ' · Folder'
        : '';
  const manageOnlyHidden = state.manage ? '' : 'hidden';
  const normalOnlyHidden = state.manage ? 'hidden' : '';
  return `
    <div class="item-row track-row${state.manage ? ' is-manage' : ''}" data-track-row data-track-id="${escapeHtml(track.id)}">
      <input class="track-select" type="checkbox" data-select-track="${escapeHtml(track.id)}" ${selected ? 'checked' : ''} ${manageOnlyHidden} aria-label="Pilih ${escapeHtml(track.title)}" />
      <span class="item-art track-art" aria-hidden="true"><img data-artwork-img="${escapeHtml(track.artworkId ?? '')}" alt="" hidden /><span class="track-art-fallback">${icon('music')}</span></span>
      <button class="item-main track-main-btn" type="button" data-play-track="${escapeHtml(track.id)}" aria-label="Putar ${escapeHtml(track.title)}">
        <strong>${escapeHtml(track.title)}${track.isFavorite ? '' : ''}</strong>
        <small>${escapeHtml(track.artist)} — ${escapeHtml(track.album)}${unavailableText}</small>
      </button>
      <span class="track-meta" ${normalOnlyHidden}>${formatDuration(track.duration)}</span>
      <button class="icon-btn fav-btn${favClass}" type="button" data-fav-track="${escapeHtml(track.id)}" aria-pressed="${track.isFavorite ? 'true' : 'false'}" aria-label="${track.isFavorite ? 'Hapus dari favorit' : 'Tambah ke favorit'}" title="Favorit" ${normalOnlyHidden}>${icon('heart')}</button>
      <button class="icon-btn" type="button" data-track-actions-track="${escapeHtml(track.id)}" aria-haspopup="menu" aria-label="Menu lagu ${escapeHtml(track.title)}" title="Menu lagu" ${manageOnlyHidden}>${icon('dots')}</button>
    </div>`;
}

function groupRowHtml(group, index) {
  return `
    <button class="item-row group-row" type="button" data-group-index="${index}" aria-label="Lihat ${escapeHtml(group.name)}">
      <span class="item-art track-art" aria-hidden="true"><img data-artwork-img="${escapeHtml(group.artworkId ?? '')}" alt="" hidden /><span class="track-art-fallback">${icon(group.kind === 'album' ? 'library' : 'music')}</span></span>
      <span class="item-main">
        <strong>${escapeHtml(group.name)}</strong>
        <small>${escapeHtml(group.subtitle)}</small>
      </span>
      <span class="track-meta">${group.tracks.length} lagu · ${formatDuration(group.seconds)}</span>
    </button>`;
}

export default {
  title: 'Library',
  label: 'Library',

  async render() {
    const [tracks, playlists] = await Promise.all([
      listTracks().catch(() => []),
      listPlaylists().catch(() => []),
    ]);
    tracksCache = tracks;
    playlistsCache = playlists;

    if (!tracks.length) {
      return `
        ${pageHead({ title: 'Library' })}
        ${emptyState({
          iconName: 'library',
          title: 'Belum ada lagu di Library',
          text: 'Impor file musik dari perangkatmu untuk membangun koleksi.',
          actionLabel: 'Impor Musik',
          actionHref: '#/import',
        })}`;
    }

    const chips = CATEGORIES.map((cat, i) => `
      <button class="chip category-chip" type="button" data-category="${cat.key}" aria-pressed="${i === 0 ? 'true' : 'false'}">${cat.label}</button>
    `).join('');

    return `
      ${pageHead({ title: 'Library' })}

      <div class="library-toolbar">
        <div class="library-search-row">
          <label class="faint" for="library-search" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Cari di Library</label>
          <input class="search-field" id="library-search" type="search" placeholder="Cari judul, artis, album, playlist…" aria-describedby="library-count" autocomplete="off" />
          <div class="sort-menu-wrap">
            <button class="library-sort" type="button" id="librarySortBtn" aria-haspopup="listbox" aria-expanded="false" aria-controls="librarySortMenu" aria-label="Urutkan lagu">
              <span id="librarySortLabel">Baru ditambahkan</span>
              ${icon('chevron', 'icon sort-chevron')}
            </button>
            <div class="sort-menu" id="librarySortMenu" role="listbox" aria-label="Urutkan lagu" hidden>
              <button class="sort-option" type="button" role="option" data-sort-option="added-desc" aria-selected="true"><span>Baru ditambahkan</span>${icon('check', 'icon sort-check')}</button>
              <button class="sort-option" type="button" role="option" data-sort-option="title-asc" aria-selected="false"><span>Judul A–Z</span>${icon('check', 'icon sort-check')}</button>
              <button class="sort-option" type="button" role="option" data-sort-option="artist-asc" aria-selected="false"><span>Artis A–Z</span>${icon('check', 'icon sort-check')}</button>
              <button class="sort-option" type="button" role="option" data-sort-option="album-asc" aria-selected="false"><span>Album A–Z</span>${icon('check', 'icon sort-check')}</button>
              <button class="sort-option" type="button" role="option" data-sort-option="duration-asc" aria-selected="false"><span>Durasi terpendek</span>${icon('check', 'icon sort-check')}</button>
              <button class="sort-option" type="button" role="option" data-sort-option="duration-desc" aria-selected="false"><span>Durasi terpanjang</span>${icon('check', 'icon sort-check')}</button>
            </div>
          </div>
          <button class="btn btn-ghost manage-toggle" type="button" id="manageTracksBtn" aria-pressed="false">Kelola</button>
        </div>
        <div class="category-chip-row" role="group" aria-label="Kategori Library">${chips}</div>
        <div class="library-count-row">
          <p class="toolbar-hint" id="library-count" aria-live="polite"></p>
          <div class="lib-play-actions" id="libPlayActions">
            <button class="btn btn-ghost lib-play-btn" type="button" id="libPlayAllBtn">${icon('play')} Putar</button>
            <button class="btn btn-ghost lib-play-btn" type="button" id="libShuffleBtn">${icon('shuffle')} Acak</button>
          </div>
        </div>
      </div>

      <div id="libraryContent"></div>

      <div class="manage-actions" id="manageActions" hidden>
        <strong id="manageSelectionText">0 dipilih</strong>
        <button class="btn btn-primary" type="button" id="addSelectedBtn" disabled>Ke Playlist</button>
        <button class="btn btn-ghost" type="button" id="favSelectedBtn" disabled>Favorit</button>
        <button class="btn btn-danger-ghost" type="button" id="deleteSelectedBtn" disabled>Hapus</button>
        <span class="small muted" id="manageStatus" aria-live="polite"></span>
      </div>

      <dialog class="confirm-dialog" id="deleteTrackDialog" aria-labelledby="deleteTrackTitle">
        <div class="dialog-body">
          <h2 id="deleteTrackTitle">Hapus lagu ini?</h2>
          <p id="deleteTrackText">Salinan lagu di SONORA akan dihapus permanen.</p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelDeleteTrackBtn">Batal</button>
          <button class="btn btn-danger" type="button" id="confirmDeleteTrackBtn">Hapus Permanen</button>
        </div>
      </dialog>

      <dialog class="confirm-dialog" id="editTrackDialog" aria-labelledby="editTrackTitle">
        <form id="editTrackForm">
          <div class="dialog-body">
            <h2 id="editTrackTitle">Edit Metadata</h2>
            <div class="form-field"><label for="editTitle">Judul</label><input class="search-field" id="editTitle" type="text" required maxlength="200" /></div>
            <div class="form-field"><label for="editArtist">Artis</label><input class="search-field" id="editArtist" type="text" maxlength="200" /></div>
            <div class="form-field"><label for="editAlbum">Album</label><input class="search-field" id="editAlbum" type="text" maxlength="200" /></div>
            <div class="form-field"><label for="editGenre">Genre</label><input class="search-field" id="editGenre" type="text" maxlength="80" /></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--space-4)">
              <div class="form-field"><label for="editYear">Tahun</label><input class="search-field" id="editYear" type="number" min="1900" max="2100" placeholder="—" /></div>
              <div class="form-field"><label for="editTrackNumber">Trek ke-</label><input class="search-field" id="editTrackNumber" type="number" min="1" max="999" placeholder="—" /></div>
            </div>
          </div>
          <div class="dialog-actions">
            <button class="btn btn-ghost" type="button" id="cancelEditTrackBtn">Batal</button>
            <button class="btn btn-primary" type="submit">Simpan</button>
          </div>
        </form>
      </dialog>

      <dialog class="confirm-dialog" id="addPlaylistDialog" aria-labelledby="addPlaylistTitle">
        <div class="dialog-body">
          <h2 id="addPlaylistTitle">Tambah ke Playlist</h2>
          <p id="addPlaylistText" style="margin-bottom:var(--space-4)"></p>
          <div class="form-field">
            <label for="playlistSelect">Playlist</label>
            <select class="search-field" id="playlistSelect" style="width:100%"></select>
          </div>
          <div class="form-field" id="newPlaylistField" hidden style="margin-bottom:0">
            <label for="newPlaylistName">Nama playlist baru</label>
            <input class="search-field" id="newPlaylistName" type="text" maxlength="80" placeholder="Nama playlist" />
          </div>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelAddPlaylistBtn">Batal</button>
          <button class="btn btn-primary" type="button" id="confirmAddPlaylistBtn">Tambahkan</button>
        </div>
      </dialog>`;
  },

  mount(rootElement) {
    const content = rootElement.querySelector('#libraryContent');
    if (!content) return;

    const searchInput = rootElement.querySelector('#library-search');
    const sortWrap = rootElement.querySelector('.sort-menu-wrap');
    const sortBtn = rootElement.querySelector('#librarySortBtn');
    const sortLabel = rootElement.querySelector('#librarySortLabel');
    const sortMenu = rootElement.querySelector('#librarySortMenu');
    const manageBtn = rootElement.querySelector('#manageTracksBtn');
    const countText = rootElement.querySelector('#library-count');
    const libPlayActions = rootElement.querySelector('#libPlayActions');
    const libPlayAllBtn = rootElement.querySelector('#libPlayAllBtn');
    const libShuffleBtn = rootElement.querySelector('#libShuffleBtn');
    const manageActions = rootElement.querySelector('#manageActions');
    const selectionText = rootElement.querySelector('#manageSelectionText');
    const manageStatus = rootElement.querySelector('#manageStatus');
    const addSelectedBtn = rootElement.querySelector('#addSelectedBtn');
    const favSelectedBtn = rootElement.querySelector('#favSelectedBtn');
    const deleteSelectedBtn = rootElement.querySelector('#deleteSelectedBtn');

    const state = {
      category: 'all',
      groupKey: null,
      groupKind: null,
      query: '',
      sort: 'added-desc',
      manage: false,
      selected: new Set(),
    };
    let currentGroups = [];
    let currentVisibleTracks = [];

    unsubscribePlayer?.();
    unsubscribePlayer = subscribePlayer((snap) => {
      content.querySelectorAll('[data-track-row]').forEach((row) => {
        row.classList.toggle('is-playing', snap.track?.id === row.dataset.trackId);
      });
    });

    function setManageStatus(text) {
      if (manageStatus) manageStatus.textContent = text;
    }

    function baseTracksForCategory() {
      const now = Date.now();
      switch (state.category) {
        case 'favorites': return tracksCache.filter((t) => t.isFavorite);
        case 'recent-added': return tracksCache.filter((t) => now - (t.addedAt ?? 0) <= 30 * 24 * 60 * 60 * 1000);
        case 'recent-played': return tracksCache.filter((t) => t.lastPlayedAt);
        case 'album': return tracksCache.filter((t) => albumKey(t) === state.groupKey);
        case 'artist': return tracksCache.filter((t) => (t.artist ?? '').toLowerCase() === state.groupKey);
        default: return [...tracksCache];
      }
    }

    function filteredTracks() {
      let tracks = baseTracksForCategory();
      const query = state.query.trim().toLowerCase();
      if (query) {
        const textMatches = tracks.filter((t) => searchableText(t).includes(query));
        let merged = textMatches;
        if (state.category === 'all') {
          const byId = new Map(tracksCache.map((t) => [t.id, t]));
          const playlistTrackIds = new Set();
          for (const playlist of playlistsCache) {
            const nameMatch = `${playlist.name} ${playlist.description ?? ''}`.toLowerCase().includes(query);
            if (nameMatch) (playlist.trackIds ?? []).forEach((id) => playlistTrackIds.add(id));
          }
          const fromPlaylists = [...playlistTrackIds].map((id) => byId.get(id)).filter(Boolean);
          merged = [...new Set([...textMatches, ...fromPlaylists].map((t) => t.id))]
            .map((id) => byId.get(id))
            .filter(Boolean);
        }
        tracks = merged;
      }
      return tracks.sort(SORTS[state.sort] ?? SORTS['added-desc']);
    }

    function buildGroups(kind) {
      const map = new Map();
      for (const track of tracksCache) {
        const key = kind === 'album' ? albumKey(track) : (track.artist ?? '').toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            kind,
            key,
            name: kind === 'album' ? (track.album || 'Album tidak diketahui') : (track.artist || 'Artis tidak diketahui'),
            subtitle: kind === 'album' ? (track.artist || 'Artis tidak diketahui') : '',
            tracks: [],
            seconds: 0,
            artworkId: track.artworkId ?? null,
          });
        }
        const group = map.get(key);
        if (!group.artworkId && track.artworkId) group.artworkId = track.artworkId;
        group.tracks.push(track);
        group.seconds += track.duration ?? 0;
      }
      return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    }

    function updateManageActions() {
      const count = state.selected.size;
      if (manageActions) manageActions.hidden = !state.manage;
      if (selectionText) selectionText.textContent = `${count} dipilih`;
      [addSelectedBtn, favSelectedBtn, deleteSelectedBtn].forEach((btn) => {
        if (btn) btn.disabled = count === 0;
      });
    }

    function updateChips() {
      rootElement.querySelectorAll('[data-category]').forEach((chip) => {
        const activeKey = state.groupKind === 'album' ? 'albums' : state.groupKind === 'artist' ? 'artists' : state.category;
        chip.setAttribute('aria-pressed', String(chip.dataset.category === activeKey));
      });
    }

    function updateLibPlayActions(show, enabled) {
      if (!libPlayActions) return;
      libPlayActions.hidden = !show;
      [libPlayAllBtn, libShuffleBtn].forEach((btn) => { if (btn) btn.disabled = !enabled; });
    }

    function renderContent() {
      revokeArtworkUrls(artworkUrls);
      updateChips();
      currentGroups = [];

      if (state.category === 'albums' || state.category === 'artists') {
        const kind = state.category === 'albums' ? 'album' : 'artist';
        currentGroups = buildGroups(kind);
        const query = state.query.trim().toLowerCase();
        const visibleGroups = query
          ? currentGroups.filter((g) => `${g.name} ${g.subtitle}`.toLowerCase().includes(query))
          : currentGroups;
        currentVisibleTracks = [];
        content.innerHTML = visibleGroups.length
          ? `<div class="track-list">${visibleGroups.map((g) => groupRowHtml(g, currentGroups.indexOf(g))).join('')}</div>`
          : `<p class="empty-row">${icon('music')}<span>Tidak ada ${(kind === 'album' ? 'album' : 'artis')} yang cocok.</span></p>`;
        void hydrateArtworkImages(content, artworkUrls);
        if (countText) countText.textContent = `${visibleGroups.length} ${kind === 'album' ? 'album' : 'artis'}`;
        updateLibPlayActions(false, false);
        updateManageActions();
        return;
      }

      if (state.category === 'playlists') {
        const query = state.query.trim().toLowerCase();
        const byId = new Map(tracksCache.map((t) => [t.id, t]));
        const allPlaylists = [
          ...BUILTIN_PLAYLISTS.map((def) => ({ key: builtinRouteParam(def.kind), name: def.name, subtitle: def.description, iconName: def.iconName, trackIds: null, kind: def.kind })),
          ...playlistsCache.map((p) => ({ key: p.id, name: p.name, subtitle: p.description ?? '', iconName: 'playlist', trackIds: p.trackIds ?? [], kind: null })),
        ];
        const visible = allPlaylists.filter((p) => !query || `${p.name} ${p.subtitle}`.toLowerCase().includes(query));
        currentVisibleTracks = [];
        content.innerHTML = visible.length
          ? `<div class="track-list">${visible.map((p) => {
              const songs = p.kind
                ? tracksCache.filter((t) => {
                    if (p.kind === 'favorites') return t.isFavorite;
                    if (p.kind === 'recent-played') return Boolean(t.lastPlayedAt);
                    return true;
                  })
                : p.trackIds.map((id) => byId.get(id)).filter(Boolean);
              const seconds = songs.reduce((sum, t) => sum + (t.duration ?? 0), 0);
              return `
                <a class="item-row" href="#/playlist/${encodeURIComponent(p.key)}">
                  <span class="item-art" aria-hidden="true">${icon(p.iconName)}</span>
                  <span class="item-main"><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.subtitle)}</small></span>
                  <span class="track-meta">${songs.length} lagu · ${formatDuration(seconds)}</span>
                </a>`;
            }).join('')}</div>`
          : `<p class="empty-row">${icon('playlist')}<span>Tidak ada playlist yang cocok.</span></p>`;
        if (countText) countText.textContent = `${visible.length} playlist`;
        updateLibPlayActions(false, false);
        updateManageActions();
        return;
      }

      const tracks = filteredTracks();
      currentVisibleTracks = tracks;
      const groupBreadcrumb = state.groupKey
        ? `<p><button class="chip" type="button" id="clearGroupBtn">${icon('back')} Semua ${state.groupKind === 'album' ? 'Album' : 'Artis'}</button></p>`
        : '';

      content.innerHTML = tracks.length
        ? `${groupBreadcrumb}<div class="track-list">${tracks.map((t) => trackRowHtml(t, state)).join('')}</div>`
        : `<p class="empty-row">${icon('music')}<span>Tidak ada lagu pada kategori ini.</span></p>`;

      void hydrateArtworkImages(content, artworkUrls);

      if (countText) {
        countText.textContent = state.manage
          ? `Mode kelola · ${tracks.length} lagu`
          : `Menampilkan ${tracks.length} lagu`;
      }
      updateLibPlayActions(!state.manage, tracks.length > 0);
      updateManageActions();
      // Terapkan highlight lagu yang sedang diputar pada baris baru.
      const playingId = getPlayerState().track?.id ?? null;
      content.querySelectorAll('[data-track-row]').forEach((row) => {
        row.classList.toggle('is-playing', row.dataset.trackId === playingId);
      });
    }

    /* ----- Toolbar ----- */
    searchInput?.addEventListener('input', () => {
      state.query = searchInput.value;
      renderContent();
    });
    /* Menu urutan custom (pengganti <select> bawaan yang popup-nya biru/putih). */
    function closeSortMenu(focusButton = false) {
      if (!sortMenu || sortMenu.hidden) return;
      sortMenu.hidden = true;
      sortBtn?.setAttribute('aria-expanded', 'false');
      sortWrap?.classList.remove('is-open');
      if (focusButton) sortBtn?.focus({ preventScroll: true });
    }
    function openSortMenu() {
      if (!sortMenu) return;
      sortMenu.hidden = false;
      sortBtn?.setAttribute('aria-expanded', 'true');
      sortWrap?.classList.add('is-open');
      const selected = sortMenu.querySelector('[aria-selected="true"]') ?? sortMenu.querySelector('[data-sort-option]');
      selected?.focus({ preventScroll: true });
    }
    function applySort(value, label) {
      state.sort = value;
      if (sortLabel && label) sortLabel.textContent = label;
      sortMenu?.querySelectorAll('[data-sort-option]').forEach((option) => {
        option.setAttribute('aria-selected', String(option.dataset.sortOption === value));
      });
      closeSortMenu();
      renderContent();
    }
    sortBtn?.addEventListener('click', () => {
      if (sortMenu?.hidden) openSortMenu();
      else closeSortMenu();
    });
    sortBtn?.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' && sortMenu?.hidden) {
        event.preventDefault();
        openSortMenu();
      }
    });
    sortMenu?.addEventListener('click', (event) => {
      const option = event.target.closest('[data-sort-option]');
      if (!option) return;
      applySort(option.dataset.sortOption, option.querySelector('span')?.textContent?.trim() ?? '');
    });
    sortMenu?.addEventListener('keydown', (event) => {
      const options = [...sortMenu.querySelectorAll('[data-sort-option]')];
      const current = options.indexOf(document.activeElement);
      if (current < 0) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        options[Math.min(options.length - 1, current + 1)]?.focus({ preventScroll: true });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        options[Math.max(0, current - 1)]?.focus({ preventScroll: true });
      } else if (event.key === 'Home') {
        event.preventDefault();
        options[0]?.focus({ preventScroll: true });
      } else if (event.key === 'End') {
        event.preventDefault();
        options[options.length - 1]?.focus({ preventScroll: true });
      }
    });
    sortDocumentClickHandler = (event) => {
      if (!sortMenu?.hidden && !event.target.closest('.sort-menu-wrap')) closeSortMenu();
    };
    sortDocumentKeyHandler = (event) => {
      if (event.key === 'Escape' && sortMenu && !sortMenu.hidden) closeSortMenu(true);
    };
    document.addEventListener('click', sortDocumentClickHandler);
    document.addEventListener('keydown', sortDocumentKeyHandler);
    rootElement.querySelectorAll('[data-category]').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.category = chip.dataset.category;
        state.groupKey = null;
        state.groupKind = null;
        state.selected.clear();
        setManageStatus('');
        renderContent();
      });
    });
    manageBtn?.addEventListener('click', () => {
      state.manage = !state.manage;
      if (!state.manage) state.selected.clear();
      manageBtn.setAttribute('aria-pressed', String(state.manage));
      manageBtn.textContent = state.manage ? 'Selesai' : 'Kelola';
      renderContent();
    });
    libPlayAllBtn?.addEventListener('click', () => {
      if (currentVisibleTracks.length) void setQueueAndPlay(currentVisibleTracks, 0);
    });
    libShuffleBtn?.addEventListener('click', () => {
      if (currentVisibleTracks.length) void setQueueAndPlay(shuffledTracks(currentVisibleTracks), 0);
    });

    /* ----- Dialog hapus ----- */
    const deleteDialog = rootElement.querySelector('#deleteTrackDialog');
    const deleteText = rootElement.querySelector('#deleteTrackText');
    let pendingDeleteIds = [];

    function openDeleteDialog(ids, titleText) {
      pendingDeleteIds = [...ids];
      if (deleteText) deleteText.textContent = titleText;
      deleteDialog?.showModal();
    }
    rootElement.querySelector('#cancelDeleteTrackBtn')?.addEventListener('click', () => deleteDialog?.close());
    rootElement.querySelector('#confirmDeleteTrackBtn')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        for (const id of pendingDeleteIds) {
          await deleteTrack(id);
          tracksCache = tracksCache.filter((t) => t.id !== id);
          state.selected.delete(id);
          for (const playlist of playlistsCache) {
            playlist.trackIds = (playlist.trackIds ?? []).filter((trackId) => trackId !== id);
          }
          setManageStatus('');
        }
        deleteDialog?.close();
        if (!tracksCache.length) {
          window.dispatchEvent(new CustomEvent('sonora:data-changed'));
          return;
        }
        renderContent();
      } catch (error) {
        console.error(error);
        if (deleteText) deleteText.textContent = 'Gagal menghapus lagu. Coba lagi sebentar.';
      } finally {
        btn.disabled = false;
        pendingDeleteIds = [];
      }
    });

    deleteSelectedBtn?.addEventListener('click', () => {
      if (!state.selected.size) return;
      openDeleteDialog(state.selected, `${state.selected.size} lagu dan salinan audionya di SONORA akan dihapus permanen. File asli di perangkat tidak ikut terhapus.`);
    });

    /* ----- Dialog edit metadata ----- */
    const editDialog = rootElement.querySelector('#editTrackDialog');
    let editingId = null;
    const field = (id) => rootElement.querySelector(id);
    rootElement.querySelector('#cancelEditTrackBtn')?.addEventListener('click', () => editDialog?.close());
    rootElement.querySelector('#editTrackForm')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const track = tracksCache.find((t) => t.id === editingId);
      if (!track) return;
      const patch = {
        title: field('#editTitle').value.trim() || track.title,
        artist: field('#editArtist').value.trim() || 'Artis tidak diketahui',
        album: field('#editAlbum').value.trim() || 'Album tidak diketahui',
        genre: field('#editGenre').value.trim(),
        year: field('#editYear').value ? Number(field('#editYear').value) : null,
        trackNumber: field('#editTrackNumber').value ? Number(field('#editTrackNumber').value) : null,
      };
      patch.fingerprint = createFingerprint(
        { size: track.blob?.size ?? track.fileSize ?? 0, name: track.originalFileName ?? track.title },
        { ...track, ...patch, duration: track.duration },
      );
      await updateTrack(track.id, patch);
      Object.assign(track, patch);
      editDialog?.close();
      setManageStatus(`Metadata “${patch.title}” diperbarui.`);
      renderContent();
    });

    function openEditDialog(id) {
      const track = tracksCache.find((t) => t.id === id);
      if (!track) return;
      editingId = id;
      field('#editTitle').value = track.title ?? '';
      field('#editArtist').value = track.artist ?? '';
      field('#editAlbum').value = track.album ?? '';
      field('#editGenre').value = track.genre ?? '';
      field('#editYear').value = track.year ?? '';
      field('#editTrackNumber').value = track.trackNumber ?? '';
      editDialog?.showModal();
      field('#editTitle')?.select();
    }

    /* ----- Dialog tambah ke playlist ----- */
    const addDialog = rootElement.querySelector('#addPlaylistDialog');
    const addText = rootElement.querySelector('#addPlaylistText');
    const playlistSelect = rootElement.querySelector('#playlistSelect');
    const newPlaylistField = rootElement.querySelector('#newPlaylistField');
    const newPlaylistName = rootElement.querySelector('#newPlaylistName');

    function refreshPlaylistOptions() {
      if (!playlistSelect) return;
      const options = [
        '<option value="__new">Buat playlist baru…</option>',
        ...playlistsCache.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`),
      ];
      playlistSelect.innerHTML = options.join('');
      playlistSelect.value = '__new';
      if (newPlaylistField) newPlaylistField.hidden = false;
    }
    playlistSelect?.addEventListener('change', () => {
      if (newPlaylistField) newPlaylistField.hidden = playlistSelect.value !== '__new';
    });
    rootElement.querySelector('#cancelAddPlaylistBtn')?.addEventListener('click', () => addDialog?.close());
    rootElement.querySelector('#confirmAddPlaylistBtn')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      const ids = [...state.selected];
      if (!ids.length) return;
      btn.disabled = true;
      try {
        let playlistId = playlistSelect?.value;
        if (!playlistId || playlistId === '__new') {
          const name = newPlaylistName?.value.trim();
          if (!name) {
            newPlaylistName?.focus();
            return;
          }
          const created = await createPlaylist({ name, description: '' });
          playlistsCache = await listPlaylists().catch(() => playlistsCache);
          playlistId = created.id;
        }
        const added = await addTracksToPlaylist(playlistId, ids);
        const skipped = ids.length - added;
        addDialog?.close();
        setManageStatus(added
          ? `Ditambahkan ${added} lagu ke playlist${skipped ? ` (${skipped} sudah ada, dilewati)` : ''}.`
          : 'Semua lagu pilihan sudah ada di playlist itu.');
        state.selected.clear();
        renderContent();
      } catch (error) {
        console.error(error);
        setManageStatus('Gagal menambahkan ke playlist. Coba lagi.');
      } finally {
        btn.disabled = false;
      }
    });

    addSelectedBtn?.addEventListener('click', () => {
      if (!state.selected.size) return;
      if (addText) addText.textContent = `${state.selected.size} lagu akan ditambahkan. Lagu yang sudah ada di playlist tidak akan dobel.`;
      refreshPlaylistOptions();
      addDialog?.showModal();
    });

    favSelectedBtn?.addEventListener('click', async () => {
      const ids = [...state.selected];
      for (const id of ids) {
        await updateTrack(id, { isFavorite: true });
        const track = tracksCache.find((t) => t.id === id);
        if (track) track.isFavorite = true;
      }
      setManageStatus(`${ids.length} lagu ditandai favorit.`);
      state.selected.clear();
      renderContent();
    });

    /* ----- Delegasi klik pada konten ----- */
    content.addEventListener('click', async (event) => {
      const clearGroup = event.target.closest('#clearGroupBtn');
      if (clearGroup) {
        state.category = state.groupKind === 'album' ? 'albums' : 'artists';
        state.groupKey = null;
        state.groupKind = null;
        renderContent();
        return;
      }

      const groupBtn = event.target.closest('[data-group-index]');
      if (groupBtn) {
        const group = currentGroups[Number(groupBtn.dataset.groupIndex)];
        if (!group) return;
        state.groupKind = group.kind;
        state.groupKey = group.key;
        state.category = group.kind;
        renderContent();
        return;
      }

      const actionsBtn = event.target.closest('[data-track-actions-track]');
      if (actionsBtn) {
        const track = tracksCache.find((t) => t.id === actionsBtn.dataset.trackActionsTrack);
        if (!track) return;
        openActionSheet({
          title: track.title,
          items: [
            {
              label: 'Putar Selanjutnya', iconName: 'next',
              onClick: () => playTrackNext(track),
            },
            {
              label: 'Tambah ke Antrean', iconName: 'playlist',
              onClick: () => addToQueue(track),
            },
            {
              label: 'Edit Metadata', iconName: 'edit',
              onClick: () => openEditDialog(track.id),
            },
            {
              label: 'Hapus Lagu', iconName: 'trash', danger: true,
              onClick: () => openDeleteDialog(
                [track.id],
                `“${track.title}” dan salinan audionya di SONORA akan dihapus permanen. File asli di perangkat tidak ikut terhapus.`,
              ),
            },
          ],
        });
        return;
      }

      const deleteBtn = event.target.closest('[data-delete-track]');
      if (deleteBtn) {
        openDeleteDialog(
          [deleteBtn.dataset.deleteTrack],
          `“${deleteBtn.dataset.deleteTitle}” dan salinan audionya di SONORA akan dihapus permanen. File asli di perangkat tidak ikut terhapus.`,
        );
        return;
      }

      const editBtn = event.target.closest('[data-edit-track]');
      if (editBtn) {
        openEditDialog(editBtn.dataset.editTrack);
        return;
      }

      const favBtn = event.target.closest('[data-fav-track]');
      if (favBtn) {
        const track = tracksCache.find((t) => t.id === favBtn.dataset.favTrack);
        if (!track) return;
        track.isFavorite = !track.isFavorite;
        await updateTrack(track.id, { isFavorite: track.isFavorite });
        if (state.category === 'favorites') renderContent();
        else {
          favBtn.classList.toggle('is-favorite', track.isFavorite);
          favBtn.setAttribute('aria-pressed', String(track.isFavorite));
          favBtn.setAttribute('aria-label', track.isFavorite ? 'Hapus dari favorit' : 'Tambah ke favorit');
        }
        return;
      }

      const playBtn = event.target.closest('[data-play-track]');
      if (playBtn) {
        if (state.manage) return;
        const queue = currentVisibleTracks.length ? currentVisibleTracks : tracksCache;
        await setQueueAndPlay(queue, playBtn.dataset.playTrack);
      }
    });

    content.addEventListener('change', (event) => {
      const checkbox = event.target.closest('[data-select-track]');
      if (!checkbox) return;
      if (checkbox.checked) state.selected.add(checkbox.dataset.selectTrack);
      else state.selected.delete(checkbox.dataset.selectTrack);
      updateManageActions();
    });

    renderContent();
  },

  unmount() {
    unsubscribePlayer?.();
    unsubscribePlayer = null;
    revokeArtworkUrls(artworkUrls);
    if (sortDocumentClickHandler) document.removeEventListener('click', sortDocumentClickHandler);
    if (sortDocumentKeyHandler) document.removeEventListener('keydown', sortDocumentKeyHandler);
    sortDocumentClickHandler = null;
    sortDocumentKeyHandler = null;
  },
};

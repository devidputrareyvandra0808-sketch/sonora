import { getArtworkBlob } from '../db/artworkRepo.js';
import { extractEmbeddedLyrics } from '../import/metadata.js';
import { updateTrack } from '../db/trackRepo.js';
import { getSettings, setPlaybackPreferences } from '../theme.js';

/**
 * Pemutar musik SONORA (Tahap 3).
 * Satu elemen <audio> persisten di luar area konten router, jadi musik tetap
 * jalan saat berpindah halaman. Mendukung Media Session API bila tersedia.
 */

// Elemen <audio> persisten dari DOM (index.html) agar sesi media/notifikasi
// sistem stabil di HP; fallback ke elemen lepas bila DOM belum punya.
const audio = document.getElementById('sonoraAudio') ?? new Audio();
audio.preload = 'metadata';
audio.playsInline = true;

const state = {
  queue: [],
  currentIndex: -1,
  track: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  shuffle: false,
  repeatMode: 'off', // 'off' | 'all' | 'one'
  artworkUrl: null,
  artworkSize: null,
  artworkType: null,
  error: null,
  sleepEndsAt: null,
  sleepMinutes: null,
  sleepUntilTrackEnd: false,
  sleepTrackId: null,
};

const subscribers = new Set();
let sleepTimeoutId = null;
let audioObjectUrl = null;
let loadToken = 0;
let initialized = false;

function snapshot() {
  return {
    queue: state.queue,
    currentIndex: state.currentIndex,
    track: state.track,
    isPlaying: state.isPlaying,
    currentTime: state.currentTime,
    duration: state.duration || state.track?.duration || 0,
    volume: state.volume,
    shuffle: state.shuffle,
    repeatMode: state.repeatMode,
    artworkUrl: state.artworkUrl,
    artworkSize: state.artworkSize,
    artworkType: state.artworkType,
    error: state.error,
    sleepEndsAt: state.sleepEndsAt,
    sleepMinutes: state.sleepMinutes,
    sleepUntilTrackEnd: state.sleepUntilTrackEnd,
    sleepTrackId: state.sleepTrackId,
  };
}

function notify() {
  const snap = snapshot();
  subscribers.forEach((fn) => {
    try { fn(snap); } catch (error) { console.error(error); }
  });
  syncMiniPlayer(snap);
  syncMediaSession(snap);
  syncPlaybackToast(snap);
}

export function subscribePlayer(fn) {
  subscribers.add(fn);
  fn(snapshot());
  return () => subscribers.delete(fn);
}

export function getPlayerState() {
  return snapshot();
}

/* ---------- Mini-player (DOM persisten di index.html) ---------- */

let miniEls = null;

function cacheMiniEls() {
  if (miniEls) return miniEls;
  miniEls = {
    root: document.getElementById('miniPlayer'),
    icon: document.getElementById('miniArtworkIcon'),
    img: document.getElementById('miniArtworkImg'),
    artLink: document.getElementById('miniArtworkLink'),
    link: document.getElementById('miniMetaLink'),
    title: document.getElementById('miniTitle'),
    artist: document.getElementById('miniArtist'),
    prev: document.getElementById('miniPrevBtn'),
    play: document.getElementById('miniPlayBtn'),
    playIcon: document.getElementById('miniPlayIcon'),
    next: document.getElementById('miniNextBtn'),
    progress: document.getElementById('miniProgressFill'),
  };
  return miniEls;
}

function syncMiniPlayer(snap) {
  const els = cacheMiniEls();
  if (!els.title) return;
  const hasTrack = Boolean(snap.track);

  // Tanpa lagu, mini-player hilang sama sekali (tidak ada teks "Belum ada lagu").
  if (els.root) els.root.hidden = !hasTrack;
  document.body.classList.toggle('has-track', hasTrack);

  els.title.textContent = snap.track?.title ?? 'Belum ada lagu';
  els.artist.textContent = snap.track
    ? `${snap.track.artist ?? 'Artis tidak diketahui'}${snap.error ? ' · tidak dapat diputar' : ''}`
    : 'Impor untuk mulai';

  if (els.link) {
    els.link.href = '#/now-playing';
    els.link.title = 'Buka pemutar penuh';
  }
  if (els.artLink) els.artLink.href = '#/now-playing';

  const showImg = Boolean(snap.artworkUrl);
  if (els.img) {
    els.img.hidden = !showImg;
    if (showImg && els.img.getAttribute('src') !== snap.artworkUrl) els.img.src = snap.artworkUrl;
  }
  if (els.icon) els.icon.hidden = showImg;

  [els.prev, els.play, els.next].forEach((btn) => { if (btn) btn.disabled = !hasTrack; });
  els.play?.setAttribute('aria-label', snap.isPlaying ? 'Jeda' : 'Putar');
  els.playIcon?.setAttribute('href', snap.isPlaying ? '#i-pause' : '#i-play');

  const percent = snap.duration > 0 ? Math.min(100, (snap.currentTime / snap.duration) * 100) : 0;
  if (els.progress) els.progress.style.width = `${percent}%`;
}

/* ---------- Toast "Sedang diputar" (dalam aplikasi) ---------- */

let toastEls = null;
let toastTimer = null;
let toastHideTimer = null;
let announcedTrackId = null;
let pendingTrackId = null;

function cacheToastEls() {
  if (toastEls) return toastEls;
  toastEls = {
    root: document.getElementById('playbackToast'),
    icon: document.getElementById('toastArtworkIcon'),
    img: document.getElementById('toastArtworkImg'),
    title: document.getElementById('toastTitle'),
    artist: document.getElementById('toastArtist'),
    close: document.getElementById('toastCloseBtn'),
  };
  toastEls.close?.addEventListener('click', () => hidePlaybackToast(true));
  return toastEls;
}

function hidePlaybackToast(immediate = false) {
  const els = cacheToastEls();
  if (!els.root) return;
  clearTimeout(toastTimer);
  els.root.classList.remove('is-visible');
  clearTimeout(toastHideTimer);
  if (immediate) {
    els.root.hidden = true;
  } else {
    toastHideTimer = setTimeout(() => { els.root.hidden = true; }, 240);
  }
}

function showPlaybackToast(snap) {
  const els = cacheToastEls();
  if (!els.root || !snap.track) return;
  clearTimeout(toastHideTimer);
  clearTimeout(toastTimer);

  els.title.textContent = snap.track.title ?? 'Lagu tanpa judul';
  els.artist.textContent = snap.track.artist ?? 'Artis tidak diketahui';
  const showImg = Boolean(snap.artworkUrl);
  if (els.img) {
    els.img.hidden = !showImg;
    if (showImg && els.img.getAttribute('src') !== snap.artworkUrl) els.img.src = snap.artworkUrl;
  }
  if (els.icon) els.icon.hidden = showImg;

  els.root.hidden = false;
  void els.root.offsetWidth; // paksa reflow agar transisi masuk berjalan
  els.root.classList.add('is-visible');
  toastTimer = setTimeout(() => hidePlaybackToast(), 3800);
}

function syncPlaybackToast(snap) {
  const els = cacheToastEls();
  if (!els.root) return;
  if (!snap.track) {
    announcedTrackId = null;
    pendingTrackId = null;
    hidePlaybackToast(true);
    return;
  }
  if (snap.error) { pendingTrackId = null; return; }
  if (snap.track.id !== announcedTrackId && snap.track.id !== pendingTrackId) {
    pendingTrackId = snap.track.id;
  }
  if (pendingTrackId === snap.track.id && snap.isPlaying) {
    announcedTrackId = snap.track.id;
    pendingTrackId = null;
    showPlaybackToast(snap);
  }
}

/* ---------- Media Session API ---------- */

let mediaMetadataKey = null;

function syncMediaSession(snap) {
  if (!('mediaSession' in navigator)) return;
  try {
    const key = snap.track
      ? [snap.track.id, snap.track.title, snap.track.artist, snap.track.album, snap.artworkUrl ?? '', snap.artworkSize ?? '', snap.artworkType ?? ''].join('|')
      : null;
    if (key !== mediaMetadataKey) {
      mediaMetadataKey = key;
      if (snap.track) {
        const artwork = snap.artworkUrl
          ? [{ src: snap.artworkUrl, sizes: snap.artworkSize || '320x320', type: snap.artworkType || 'image/jpeg' }]
          : [];
        navigator.mediaSession.metadata = new MediaMetadata({
          title: snap.track.title ?? 'Lagu tanpa judul',
          artist: snap.track.artist ?? 'Artis tidak diketahui',
          album: snap.track.album ?? '',
          artwork,
        });
      } else {
        navigator.mediaSession.metadata = null;
      }
      // Beberapa Chrome Android kehilangan handler setelah metadata diganti;
      // pasang ulang setiap lagu berganti agar tombol notifikasi tetap responsif.
      bindMediaSessionActions();
    }
    navigator.mediaSession.playbackState = !snap.track
      ? 'none'
      : snap.isPlaying ? 'playing' : 'paused';

    if (snap.duration > 0 && Number.isFinite(snap.currentTime)) {
      navigator.mediaSession.setPositionState?.({
        duration: snap.duration,
        playbackRate: 1,
        position: Math.min(snap.currentTime, snap.duration),
      });
    }
  } catch {
    /* Media Session bersifat oportunistik; kegagalan di sini tidak fatal. */
  }
}

function bindMediaSessionActions() {
  if (!('mediaSession' in navigator)) return;
  const actions = {
    play: () => { void play(); },
    pause: () => pause(),
    previoustrack: () => prev(),
    nexttrack: () => next(),
    stop: () => pause(),
    seekto: (details) => {
      if (typeof details?.seekTime === 'number') seekTo(details.seekTime);
    },
    seekbackward: (details) => {
      const offset = typeof details?.seekOffset === 'number' ? details.seekOffset : 10;
      seekTo((audio.currentTime || 0) - offset);
    },
    seekforward: (details) => {
      const offset = typeof details?.seekOffset === 'number' ? details.seekOffset : 10;
      seekTo((audio.currentTime || 0) + offset);
    },
  };
  for (const [action, handler] of Object.entries(actions)) {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* abaikan */ }
  }
}

/* ---------- Inti pemutaran ---------- */

function revokeUrls() {
  if (audioObjectUrl) {
    URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = null;
  }
  if (state.artworkUrl) {
    URL.revokeObjectURL(state.artworkUrl);
    state.artworkUrl = null;
  }
  state.artworkSize = null;
  state.artworkType = null;
}

async function loadCurrentTrack({ autoplay = true } = {}) {
  const token = ++loadToken;
  const track = state.queue[state.currentIndex] ?? null;
  state.track = track;
  state.error = null;
  state.currentTime = 0;
  state.duration = track?.duration ?? 0;
  if (state.sleepUntilTrackEnd && track?.id !== state.sleepTrackId) clearSleepTimerInternal();
  revokeUrls();

  if (!track) {
    audio.removeAttribute('src');
    audio.load();
    state.isPlaying = false;
    notify();
    return;
  }

  // Lagu folder tidak menyimpan Blob; selesaikan dari folder asalnya saat diputar.
  let playBlob = track.blob;
  if (!playBlob && track.sourceType === 'folder') {
    try {
      const { getFolderFile } = await import('../import/folderAccess.js');
      playBlob = await getFolderFile(track);
    } catch {
      playBlob = null;
    }
  }
  if (!playBlob) {
    state.error = track.sourceType === 'folder'
      ? 'File folder tidak tersedia. Periksa apakah file masih ada di foldernya.'
      : 'Audio lagu ini tidak ada dalam backup. Impor file aslinya untuk memutarnya.';
    state.isPlaying = false;
    notify();
    return;
  }

  // Lirik bawaan file (USLT) untuk lagu yang terlanjur diimpor sebelum parser membacanya.
  let effectiveTrack = track;
  if (!track.lyrics) {
    const lyrics = await extractEmbeddedLyrics(playBlob);
    if (token === loadToken && lyrics) {
      effectiveTrack = { ...track, lyrics };
      updateTrack(track.id, { lyrics }).catch(() => { /* lirik bersifat best-effort */ });
    }
  }

  audioObjectUrl = URL.createObjectURL(playBlob);
  audio.src = audioObjectUrl;

  if (track.artworkId) {
    try {
      const blob = await getArtworkBlob(track.artworkId);
      if (token === loadToken && blob) {
        state.artworkUrl = URL.createObjectURL(blob);
        state.artworkType = blob.type || 'image/jpeg';
        try {
          const bitmap = await createImageBitmap(blob);
          if (token === loadToken && bitmap) {
            state.artworkSize = `${bitmap.width}x${bitmap.height}`;
            bitmap.close?.();
          }
        } catch {
          /* Ukuran artwork hanya untuk notifikasi sistem; gagal pun tidak fatal. */
        }
      }
    } catch {
      /* artwork gagal dimuat tidak menghalangi pemutaran */
    }
  }

  // Statistik putar (untuk Recently/Most Played di tahap berikutnya).
  state.track = { ...effectiveTrack, playCount: (effectiveTrack.playCount ?? 0) + 1, lastPlayedAt: Date.now() };
  state.queue[state.currentIndex] = state.track;
  updateTrack(track.id, { playCount: state.track.playCount, lastPlayedAt: state.track.lastPlayedAt })
    .catch(() => { /* statistik bersifat best-effort */ });

  notify();

  if (autoplay) {
    try {
      await audio.play();
    } catch (error) {
      if (error?.name !== 'AbortError' && token === loadToken) {
        state.error = 'Lagu tidak dapat diputar di browser ini.';
        state.isPlaying = false;
        notify();
      }
    }
  }
}

export async function setQueueAndPlay(tracks, startTrackIdOrIndex, { autoplay = true } = {}) {
  state.queue = [...tracks];
  if (typeof startTrackIdOrIndex === 'number') {
    state.currentIndex = startTrackIdOrIndex;
  } else {
    const found = state.queue.findIndex((t) => t.id === startTrackIdOrIndex);
    state.currentIndex = found >= 0 ? found : 0;
  }
  if (!state.queue.length) {
    state.currentIndex = -1;
    await loadCurrentTrack({ autoplay: false });
    return;
  }
  await loadCurrentTrack({ autoplay });
}

/* ---------- Antrean ---------- */

export async function playQueueIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.queue.length) return;
  if (index === state.currentIndex) {
    if (!state.track) return;
    if (audio.paused) await play();
    else seekTo(0);
    return;
  }
  state.currentIndex = index;
  await loadCurrentTrack({ autoplay: true });
}

export function setCurrentTrackLyrics(lyrics) {
  if (!state.track) return;
  state.track = { ...state.track, lyrics: lyrics ?? '' };
  if (state.currentIndex >= 0 && state.currentIndex < state.queue.length) {
    state.queue[state.currentIndex] = state.track;
  }
  notify();
}

export function removeQueueIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.queue.length) return;
  if (index === state.currentIndex) return; // lagu yang sedang jalan tidak dikeluarkan dari sini
  state.queue = state.queue.filter((_, i) => i !== index);
  if (index < state.currentIndex) state.currentIndex -= 1;
  notify();
}

export function addToQueue(track) {
  if (!track) return;
  state.queue = [...state.queue, track];
  notify();
}

export function playTrackNext(track) {
  if (!track) return;
  if (!state.queue.length || state.currentIndex < 0) {
    state.queue = [track];
    state.currentIndex = 0;
    void loadCurrentTrack({ autoplay: false });
    return;
  }
  const insertAt = state.currentIndex + 1;
  state.queue = [
    ...state.queue.slice(0, insertAt),
    track,
    ...state.queue.slice(insertAt),
  ];
  notify();
}

export function clearUpcomingQueue() {
  if (state.track) {
    state.queue = [state.track];
    state.currentIndex = 0;
  } else {
    state.queue = [];
    state.currentIndex = -1;
  }
  notify();
}

/* ---------- Sleep timer ---------- */

function clearSleepTimerInternal() {
  if (sleepTimeoutId) {
    clearTimeout(sleepTimeoutId);
    sleepTimeoutId = null;
  }
  state.sleepEndsAt = null;
  state.sleepMinutes = null;
  state.sleepUntilTrackEnd = false;
  state.sleepTrackId = null;
}

export function clearSleepTimer() {
  clearSleepTimerInternal();
  notify();
}

export function setSleepTimerMinutes(minutes) {
  clearSleepTimerInternal();
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) {
    notify();
    return;
  }
  const ms = Math.round(mins * 60000);
  state.sleepEndsAt = Date.now() + ms;
  state.sleepMinutes = mins;
  sleepTimeoutId = setTimeout(() => {
    clearSleepTimerInternal();
    pause();
    notify();
  }, ms);
  notify();
}

export function setSleepTimerUntilTrackEnd() {
  clearSleepTimerInternal();
  state.sleepUntilTrackEnd = true;
  state.sleepTrackId = state.track?.id ?? null;
  notify();
}

export async function play() {
  if (!state.track) return;
  try {
    await audio.play();
  } catch (error) {
    if (error?.name !== 'AbortError') {
      state.error = 'Lagu tidak dapat diputar di browser ini.';
      state.isPlaying = false;
      notify();
    }
  }
}

export function pause() {
  audio.pause();
}

export async function togglePlay() {
  if (!state.track) return;
  if (audio.paused) await play();
  else pause();
}

function randomIndexExcluding(current, length) {
  if (length <= 1) return current;
  let next = current;
  while (next === current) {
    next = Math.floor(Math.random() * length);
  }
  return next;
}

export async function next() {
  if (!state.queue.length) return;
  let target;
  if (state.shuffle) {
    target = randomIndexExcluding(state.currentIndex, state.queue.length);
  } else if (state.currentIndex < state.queue.length - 1) {
    target = state.currentIndex + 1;
  } else if (state.repeatMode === 'all') {
    target = 0;
  } else {
    audio.currentTime = 0;
    pause();
    return;
  }
  state.currentIndex = target;
  await loadCurrentTrack({ autoplay: true });
}

export async function prev() {
  if (!state.queue.length) return;
  if (audio.currentTime > 5) {
    seekTo(0);
    return;
  }
  let target;
  if (state.currentIndex > 0) {
    target = state.currentIndex - 1;
  } else if (state.repeatMode === 'all') {
    target = state.queue.length - 1;
  } else {
    seekTo(0);
    return;
  }
  state.currentIndex = target;
  await loadCurrentTrack({ autoplay: true });
}

export function seekTo(seconds) {
  const duration = audio.duration || state.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  const target = Math.min(Math.max(0, seconds), duration);
  audio.currentTime = target;
  state.currentTime = target;
  notify();
}

export function setVolume(volume) {
  const value = Math.min(1, Math.max(0, volume));
  state.volume = value;
  audio.volume = value;
  setPlaybackPreferences({ volume: value });
  notify();
}

export function toggleShuffle() {
  state.shuffle = !state.shuffle;
  setPlaybackPreferences({ shuffle: state.shuffle });
  notify();
}

export function cycleRepeat() {
  state.repeatMode = state.repeatMode === 'off' ? 'all' : state.repeatMode === 'all' ? 'one' : 'off';
  setPlaybackPreferences({ repeatMode: state.repeatMode });
  notify();
}

function handleEnded() {
  if (state.sleepUntilTrackEnd && state.sleepTrackId && state.track?.id === state.sleepTrackId) {
    clearSleepTimerInternal();
    pause();
    notify(); // audio yang sudah ended tidak menembakkan event pause lagi
    return;
  }
  if (state.repeatMode === 'one') {
    audio.currentTime = 0;
    void play();
    return;
  }
  void next();
}

/* ---------- Init ---------- */

export function initPlayer() {
  if (initialized) return;
  initialized = true;
  if (!audio.isConnected) document.body.appendChild(audio);
  audio.playsInline = true;

  const prefs = getSettings();
  state.volume = typeof prefs.volume === 'number' ? prefs.volume : 1;
  state.shuffle = prefs.shuffle === true;
  state.repeatMode = ['off', 'all', 'one'].includes(prefs.repeatMode) ? prefs.repeatMode : 'off';
  audio.volume = state.volume;

  audio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audio.duration)) state.duration = audio.duration;
    notify();
  });
  audio.addEventListener('timeupdate', () => {
    state.currentTime = audio.currentTime || 0;
    notify();
  });
  audio.addEventListener('play', () => { state.isPlaying = true; state.error = null; notify(); });
  audio.addEventListener('pause', () => { state.isPlaying = false; notify(); });
  audio.addEventListener('ended', handleEnded);
  audio.addEventListener('error', () => {
    if (!audio.src || !state.track) return;
    state.error = `Tidak dapat memutar “${state.track.title}”. File mungkin rusak atau format tidak didukung browser ini.`;
    state.isPlaying = false;
    notify();
  });

  const els = cacheMiniEls();
  els.play?.addEventListener('click', () => { void togglePlay(); });
  els.next?.addEventListener('click', () => { void next(); });
  els.prev?.addEventListener('click', () => { void prev(); });

  bindMediaSessionActions();
  // Saat halaman terlihat lagi (buka kunci / kembali dari notifikasi), segarkan
  // handler + status: halaman yang sempat dibekukan browser bisa kehilangan keduanya.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    bindMediaSessionActions();
    if (state.track && audio.src) state.isPlaying = !audio.paused;
    notify();
  });
  notify();
}

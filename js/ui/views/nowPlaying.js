import { icon, pageHead } from '../components.js';
import {
  cycleRepeat,
  getPlayerState,
  next,
  pause,
  prev,
  seekTo,
  setVolume,
  subscribePlayer,
  togglePlay,
  toggleShuffle,
} from '../../player/playerController.js';
import { formatDuration } from '../../utils/format.js';

let unsubscribePlayer = null;

function repeatLabel(mode) {
  if (mode === 'one') return 'Ulang satu lagu';
  if (mode === 'all') return 'Ulang semua';
  return 'Ulang nonaktif';
}

export default {
  title: 'Sedang Diputar',
  label: 'Sedang Diputar',

  render() {
    const snap = getPlayerState();
    const track = snap.track;
    const percent = snap.duration > 0 ? Math.min(100, (snap.currentTime / snap.duration) * 100) : 0;
    const hasTrack = Boolean(track);

    return `
      ${pageHead({ title: 'Sedang Diputar' })}

      <div class="now-playing-layout">
        <div class="np-artwork" role="img" aria-label="${hasTrack ? '' : 'Artwork belum tersedia karena belum ada lagu yang diputar'}">
          <span id="npArtworkIcon" ${snap.artworkUrl ? 'hidden' : ''}>${icon('library')}</span>
          <img id="npArtworkImg" alt="Artwork ${track ? '' : ''}" ${snap.artworkUrl ? `src="${snap.artworkUrl}"` : 'hidden'} />
        </div>

        <div>
          <div class="np-info">
            <h2 id="npTitle">${track ? track.title : 'Belum ada lagu'}</h2>
            <p class="np-artist" id="npArtist">${track?.artist ?? '—'}</p>
            <p class="np-album" id="npAlbum">${track ? `Album · ${track.album ?? '—'}${track.year ? ` · ${track.year}` : ''}` : 'Album —'}</p>
          </div>

          <div class="np-progress">
            <label class="faint" for="npProgress" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Posisi lagu</label>
            <input id="npProgress" type="range" min="0" max="1000" step="1" value="${Math.round(percent * 10)}" ${hasTrack ? '' : 'disabled'} aria-describedby="npTimes" />
            <div class="np-times" id="npTimes">
              <span id="npCurrentTime">${formatDuration(snap.currentTime)}</span><span id="npDuration">${formatDuration(snap.duration)}</span>
            </div>
          </div>

          <div class="np-controls" role="group" aria-label="Kontrol pemutaran">
            <button class="icon-btn player-toggle ${snap.shuffle ? 'is-active' : ''}" id="npShuffleBtn" type="button" ${hasTrack ? '' : 'disabled'} aria-pressed="${snap.shuffle}" aria-label="Acak ${snap.shuffle ? 'aktif' : 'nonaktif'}">${icon('shuffle')}</button>
            <button class="icon-btn" id="npPrevBtn" type="button" ${hasTrack ? '' : 'disabled'} aria-label="Sebelumnya">${icon('prev')}</button>
            <button class="play-btn" id="npPlayBtn" type="button" ${hasTrack ? '' : 'disabled'} aria-label="${snap.isPlaying ? 'Jeda' : 'Putar'}">
              <svg class="icon" aria-hidden="true"><use id="npPlayIcon" href="${snap.isPlaying ? '#i-pause' : '#i-play'}"/></svg>
            </button>
            <button class="icon-btn" id="npNextBtn" type="button" ${hasTrack ? '' : 'disabled'} aria-label="Berikutnya">${icon('next')}</button>
            <button class="icon-btn player-toggle repeat-one-icon ${snap.repeatMode !== 'off' ? 'is-active' : ''} ${snap.repeatMode === 'one' ? 'is-active' : ''}" id="npRepeatBtn" type="button" ${hasTrack ? '' : 'disabled'} aria-pressed="${snap.repeatMode !== 'off'}" aria-label="${repeatLabel(snap.repeatMode)}">${icon('repeat')}</button>
          </div>

          <div class="np-volume">
            ${icon('volume')}
            <label class="faint" for="npVolume" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Volume</label>
            <input id="npVolume" type="range" min="0" max="100" step="1" value="${Math.round(snap.volume * 100)}" ${hasTrack ? '' : 'disabled'} aria-describedby="npVolumeValue" />
            <span id="npVolumeValue" class="small" style="min-width:3ch;text-align:right">${Math.round(snap.volume * 100)}%</span>
          </div>

          <p class="np-note small ${snap.error ? 'np-error' : 'muted'}" id="npNote" aria-live="polite">
            ${snap.error
              ? snap.error
              : hasTrack
                ? ''
                : `Pemutar akan aktif setelah kamu mengimpor lagu. <a href="#/import" style="color:var(--accent);font-weight:650">Impor musik sekarang</a>`}
          </p>
        </div>
      </div>`;
  },

  mount(rootElement) {
    const els = {
      icon: rootElement.querySelector('#npArtworkIcon'),
      img: rootElement.querySelector('#npArtworkImg'),
      title: rootElement.querySelector('#npTitle'),
      artist: rootElement.querySelector('#npArtist'),
      album: rootElement.querySelector('#npAlbum'),
      progress: rootElement.querySelector('#npProgress'),
      currentTime: rootElement.querySelector('#npCurrentTime'),
      duration: rootElement.querySelector('#npDuration'),
      shuffle: rootElement.querySelector('#npShuffleBtn'),
      prev: rootElement.querySelector('#npPrevBtn'),
      play: rootElement.querySelector('#npPlayBtn'),
      playIcon: rootElement.querySelector('#npPlayIcon'),
      next: rootElement.querySelector('#npNextBtn'),
      repeat: rootElement.querySelector('#npRepeatBtn'),
      volume: rootElement.querySelector('#npVolume'),
      volumeValue: rootElement.querySelector('#npVolumeValue'),
      note: rootElement.querySelector('#npNote'),
    };
    let scrubbing = false;

    function update(snap) {
      const track = snap.track;
      const hasTrack = Boolean(track);

      if (els.title) els.title.textContent = track?.title ?? 'Belum ada lagu';
      if (els.artist) els.artist.textContent = track?.artist ?? '—';
      if (els.album) {
        els.album.textContent = track
          ? `Album · ${track.album ?? '—'}${track.year ? ` · ${track.year}` : ''}`
          : 'Album —';
      }

      const showImg = Boolean(snap.artworkUrl);
      if (els.img) {
        els.img.hidden = !showImg;
        if (showImg && els.img.getAttribute('src') !== snap.artworkUrl) els.img.src = snap.artworkUrl;
        els.img.alt = track ? `Artwork ${track.title}` : '';
      }
      if (els.icon) els.icon.hidden = showImg;

      if (els.progress) {
        els.progress.disabled = !hasTrack;
        if (!scrubbing) {
          els.progress.value = snap.duration > 0 ? Math.round((snap.currentTime / snap.duration) * 1000) : 0;
        }
      }
      if (els.currentTime) {
        els.currentTime.textContent = formatDuration(
          scrubbing && els.progress && snap.duration > 0
            ? (Number(els.progress.value) / 1000) * snap.duration
            : snap.currentTime,
        );
      }
      if (els.duration) els.duration.textContent = formatDuration(snap.duration);

      [els.shuffle, els.prev, els.play, els.next, els.repeat, els.volume].forEach((btn) => {
        if (btn) btn.disabled = !hasTrack;
      });

      els.shuffle?.classList.toggle('is-active', snap.shuffle);
      els.shuffle?.setAttribute('aria-pressed', String(snap.shuffle));
      els.shuffle?.setAttribute('aria-label', `Acak ${snap.shuffle ? 'aktif' : 'nonaktif'}`);

      els.repeat?.classList.toggle('is-active', snap.repeatMode !== 'off');
      els.repeat?.classList.toggle('is-active', snap.repeatMode === 'one');
      els.repeat?.setAttribute('aria-pressed', String(snap.repeatMode !== 'off'));
      els.repeat?.setAttribute('aria-label', repeatLabel(snap.repeatMode));

      els.play?.setAttribute('aria-label', snap.isPlaying ? 'Jeda' : 'Putar');
      els.playIcon?.setAttribute('href', snap.isPlaying ? '#i-pause' : '#i-play');

      if (els.volume && document.activeElement !== els.volume) {
        els.volume.value = String(Math.round(snap.volume * 100));
      }
      if (els.volumeValue) els.volumeValue.textContent = `${Math.round(snap.volume * 100)}%`;

      if (els.note) {
        els.note.classList.toggle('np-error', Boolean(snap.error));
        els.note.classList.toggle('muted', !snap.error);
        if (snap.error) {
          els.note.textContent = snap.error;
        } else if (hasTrack) {
          els.note.textContent = '';
        }
      }
    }

    unsubscribePlayer?.();
    unsubscribePlayer = subscribePlayer(update);

    els.play?.addEventListener('click', () => { void togglePlay(); });
    els.next?.addEventListener('click', () => { void next(); });
    els.prev?.addEventListener('click', () => { void prev(); });
    els.shuffle?.addEventListener('click', () => toggleShuffle());
    els.repeat?.addEventListener('click', () => cycleRepeat());

    els.progress?.addEventListener('pointerdown', () => { scrubbing = true; });
    els.progress?.addEventListener('input', () => {
      scrubbing = true;
      const snap = getPlayerState();
      if (els.currentTime && snap.duration > 0) {
        els.currentTime.textContent = formatDuration((Number(els.progress.value) / 1000) * snap.duration);
      }
    });
    els.progress?.addEventListener('change', () => {
      const snap = getPlayerState();
      if (snap.duration > 0) seekTo((Number(els.progress.value) / 1000) * snap.duration);
      scrubbing = false;
    });

    els.volume?.addEventListener('input', () => {
      setVolume(Number(els.volume.value) / 100);
    });
  },

  unmount() {
    unsubscribePlayer?.();
    unsubscribePlayer = null;
  },
};

// pause() tersedia untuk pemakaian eksternal bila diperlukan; impor di atas menjaga tree-shaking tetap jujur.
export { pause };

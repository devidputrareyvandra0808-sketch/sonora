import { escapeHtml, icon, openActionSheet, pageHead } from '../components.js';
import {
  clearSleepTimer,
  clearUpcomingQueue,
  cycleRepeat,
  getPlayerState,
  next,
  pause,
  playQueueIndex,
  prev,
  removeQueueIndex,
  seekTo,
  setCurrentTrackLyrics,
  setSleepTimerMinutes,
  setSleepTimerUntilTrackEnd,
  setVolume,
  subscribePlayer,
  togglePlay,
  toggleShuffle,
} from '../../player/playerController.js';
import { formatDuration } from '../../utils/format.js';
import { updateTrack } from '../../db/trackRepo.js';
import { hydrateArtworkImages, revokeArtworkUrls } from '../../utils/artworkImages.js';

let unsubscribePlayer = null;
const queueArtworkUrls = new Set();

function repeatLabel(mode) {
  if (mode === 'one') return 'Ulang satu lagu';
  if (mode === 'all') return 'Ulang semua';
  return 'Ulang nonaktif';
}

function sleepTimerLabel(snap) {
  if (snap.sleepUntilTrackEnd) return 'S.d. lagu selesai';
  if (snap.sleepEndsAt) {
    const remaining = Math.max(1, Math.ceil((snap.sleepEndsAt - Date.now()) / 60000));
    return `Timer ${remaining} mnt`;
  }
  return 'Timer tidur';
}

function queueCountText(snap) {
  if (!snap.queue.length) return 'Belum ada lagu yang diputar';
  const seconds = snap.queue.reduce((sum, t) => sum + (t.duration ?? 0), 0);
  return `${snap.queue.length} lagu · ${formatDuration(seconds)}`;
}

function queueRowHtml(track, index, currentIndex) {
  const isCurrent = index === currentIndex;
  return `
    <div class="item-row track-row queue-row${isCurrent ? ' is-current' : ''}" data-queue-row data-queue-index="${index}" ${isCurrent ? 'aria-current="true"' : ''}>
      <span class="queue-now" aria-hidden="true"><svg class="icon"><use href="#i-play"/></svg></span>
      <span class="item-art track-art" aria-hidden="true"><img data-artwork-img="${escapeHtml(track.artworkId ?? '')}" alt="" hidden /><span class="track-art-fallback">${icon('music')}</span></span>
      <button class="item-main track-main-btn" type="button" data-queue-jump="${index}" aria-label="Putar ${escapeHtml(track.title)}">
        <strong>${escapeHtml(track.title)}</strong>
        <small>${escapeHtml(track.artist)} — ${escapeHtml(track.album)}</small>
      </button>
      <span class="track-meta">${formatDuration(track.duration)}</span>
      <button class="icon-btn queue-remove" type="button" data-queue-remove="${index}" ${isCurrent ? 'disabled' : ''} aria-label="Keluarkan ${escapeHtml(track.title)} dari antrean" title="Keluarkan dari antrean">${icon('trash')}</button>
    </div>`;
}

function parseLrc(text) {
  const lines = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const match = raw.match(/^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/);
    if (!match) continue;
    const time = Number(match[1]) * 60 + Number(match[2])
      + (match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0);
    const lineText = match[4].trim();
    if (lineText) lines.push({ time, text: lineText });
  }
  return lines.length >= 2 ? lines : null;
}

function lyricsBodyHtml(track) {
  if (!track) return `<p class="muted small">Belum ada lagu yang diputar.</p>`;
  if (!track.lyrics) {
    return `<p class="muted small">Belum ada lirik untuk lagu ini. Isi lewat tombol di atas supaya bisa dibaca sambil mendengarkan.</p>`;
  }
  const synced = parseLrc(track.lyrics);
  if (synced) {
    return `<div class="lyrics-lines">${synced.map((line) => `<p class="lyric-line" data-lyric-time="${line.time}">${escapeHtml(line.text)}</p>`).join('')}</div>`;
  }
  return `<pre class="lyrics-text">${escapeHtml(track.lyrics)}</pre>`;
}

function queueListHtml(snap) {
  if (!snap.queue.length) {
    return `<p class="empty-row">${icon('playlist')}<span>Belum ada antrean. Putar lagu dari Library atau Playlist.</span></p>`;
  }
  return snap.queue.map((track, i) => queueRowHtml(track, i, snap.currentIndex)).join('');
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

          <div class="np-sleep">
            <button class="btn btn-ghost sleep-timer-btn${snap.sleepEndsAt || snap.sleepUntilTrackEnd ? ' is-active' : ''}" id="sleepTimerBtn" type="button" ${hasTrack ? '' : 'disabled'} aria-label="Atur timer tidur">
              ${icon('clock')}<span id="sleepTimerLabel">${sleepTimerLabel(snap)}</span>
            </button>
          </div>

          <p class="np-note small ${snap.error ? 'np-error' : 'muted'}" id="npNote" aria-live="polite">
            ${snap.error
              ? snap.error
              : hasTrack
                ? ''
                : `Pemutar akan aktif setelah kamu mengimpor lagu. <a href="#/import" style="color:var(--accent);font-weight:650">Impor musik sekarang</a>`}
          </p>
        </div>
      </div>

      <section class="queue-panel" aria-labelledby="queueTitle">
        <div class="queue-head">
          <div>
            <h2 id="queueTitle">Antrean</h2>
            <p class="muted small" id="queueCount">${queueCountText(snap)}</p>
          </div>
          <button class="btn btn-ghost" type="button" id="clearQueueBtn" ${snap.queue.length > 1 ? '' : 'disabled'}>Bersihkan</button>
        </div>
        <div class="queue-list" id="queueList">${queueListHtml(snap)}</div>
      </section>

      <section class="lyrics-panel" aria-labelledby="lyricsTitle">
        <div class="lyrics-head">
          <h2 id="lyricsTitle">Lirik</h2>
          <button class="btn btn-ghost" type="button" id="editLyricsBtn" ${hasTrack ? '' : 'disabled'}>
            ${icon('edit')}<span id="editLyricsLabel">${track?.lyrics ? 'Sunting lirik' : 'Isi lirik'}</span>
          </button>
        </div>
        <div class="lyrics-body" id="lyricsBody">${lyricsBodyHtml(track)}</div>
      </section>

      <dialog class="confirm-dialog" id="lyricsDialog" aria-labelledby="lyricsDialogTitle">
        <form id="lyricsForm">
          <div class="dialog-body">
            <h2 id="lyricsDialogTitle">Lirik lagu</h2>
            <p class="small muted" style="margin-bottom:var(--space-4)">Tempel lirik biasa, atau pakai format LRC dengan penanda waktu di awal baris — contoh: <span class="faint">[00:12.00] satu baris lirik</span>. Baris aktif akan mengikuti posisi lagu. Kosongkan field untuk menghapus lirik.</p>
            <div class="form-field" style="margin-bottom:0">
              <label for="lyricsInput">Teks lirik</label>
              <textarea class="search-field" id="lyricsInput" maxlength="20000" rows="10" placeholder="Baris pertama lirik…"></textarea>
            </div>
          </div>
          <div class="dialog-actions">
            <button class="btn btn-ghost" type="button" id="cancelLyricsBtn">Batal</button>
            <button class="btn btn-primary" type="submit">Simpan</button>
          </div>
        </form>
      </dialog>`;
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
      sleepBtn: rootElement.querySelector('#sleepTimerBtn'),
      sleepLabel: rootElement.querySelector('#sleepTimerLabel'),
      queueList: rootElement.querySelector('#queueList'),
      queueCount: rootElement.querySelector('#queueCount'),
      clearQueue: rootElement.querySelector('#clearQueueBtn'),
      lyricsBody: rootElement.querySelector('#lyricsBody'),
      editLyricsBtn: rootElement.querySelector('#editLyricsBtn'),
      editLyricsLabel: rootElement.querySelector('#editLyricsLabel'),
    };
    let scrubbing = false;
    let lastQueueSignature = null;
    let lastQueueIndex = null;
    let lastLyricsText = null;
    let lastLyricLineIndex = -2;

    function highlightLyric(snap) {
      const lines = els.lyricsBody?.querySelectorAll('[data-lyric-time]');
      if (!lines?.length) return;
      let active = -1;
      lines.forEach((el, i) => { if (Number(el.dataset.lyricTime) <= snap.currentTime) active = i; });
      if (active === lastLyricLineIndex) return;
      lastLyricLineIndex = active;
      lines.forEach((el, i) => el.classList.toggle('is-active', i === active));
      const activeEl = lines[active];
      const container = els.lyricsBody.querySelector('.lyrics-lines');
      if (activeEl && container) {
        container.scrollTop = Math.max(0, activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2);
      }
    }

    function renderLyrics(snap) {
      if (!els.lyricsBody) return;
      els.lyricsBody.innerHTML = lyricsBodyHtml(snap.track);
      lastLyricLineIndex = -2;
      if (els.editLyricsLabel) els.editLyricsLabel.textContent = snap.track?.lyrics ? 'Sunting lirik' : 'Isi lirik';
      if (els.editLyricsBtn) els.editLyricsBtn.disabled = !snap.track;
      highlightLyric(snap);
    }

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

      if (els.sleepLabel) els.sleepLabel.textContent = sleepTimerLabel(snap);
      els.sleepBtn?.classList.toggle('is-active', Boolean(snap.sleepEndsAt || snap.sleepUntilTrackEnd));
      if (els.sleepBtn) els.sleepBtn.disabled = !hasTrack;

      // Antrean: bangun ulang hanya bila isi antrean berubah (bukan tiap timeupdate).
      const signature = snap.queue.map((t) => t.id).join('|');
      if (signature !== lastQueueSignature) {
        lastQueueSignature = signature;
        if (els.queueList) {
          els.queueList.innerHTML = queueListHtml(snap);
          void hydrateArtworkImages(rootElement, queueArtworkUrls);
        }
      }
      if (els.queueCount) els.queueCount.textContent = queueCountText(snap);
      if (els.clearQueue) els.clearQueue.disabled = snap.queue.length <= 1;

      rootElement.querySelectorAll('[data-queue-row]').forEach((row) => {
        const index = Number(row.dataset.queueIndex);
        const isCurrent = index === snap.currentIndex;
        row.classList.toggle('is-current', isCurrent);
        if (isCurrent) row.setAttribute('aria-current', 'true');
        else row.removeAttribute('aria-current');
        const removeBtn = row.querySelector('[data-queue-remove]');
        if (removeBtn) removeBtn.disabled = isCurrent;
        const use = row.querySelector('.queue-now use');
        if (use && isCurrent) use.setAttribute('href', snap.isPlaying ? '#i-pause' : '#i-play');
      });

      if (lastQueueIndex !== null && snap.currentIndex !== lastQueueIndex && els.queueList) {
        const row = els.queueList.querySelector(`[data-queue-index="${snap.currentIndex}"]`);
        if (row) {
          els.queueList.scrollTop = Math.max(0, row.offsetTop - els.queueList.clientHeight / 2 + row.clientHeight / 2);
        }
      }
      lastQueueIndex = snap.currentIndex;

      const lyricsText = snap.track?.lyrics ?? '';
      if (lyricsText !== lastLyricsText) {
        lastLyricsText = lyricsText;
        renderLyrics(snap);
      } else {
        highlightLyric(snap);
      }
    }

    void hydrateArtworkImages(rootElement, queueArtworkUrls);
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

    els.sleepBtn?.addEventListener('click', () => {
      const snap = getPlayerState();
      const items = [];
      if (snap.sleepEndsAt || snap.sleepUntilTrackEnd) {
        items.push({ label: 'Matikan timer', iconName: 'clock', onClick: () => clearSleepTimer() });
      }
      for (const mins of [5, 15, 30, 45, 60]) {
        items.push({
          label: `${mins} menit${snap.sleepMinutes === mins ? ' ✓' : ''}`,
          iconName: 'clock',
          onClick: () => setSleepTimerMinutes(mins),
        });
      }
      items.push({
        label: `Sampai lagu ini selesai${snap.sleepUntilTrackEnd ? ' ✓' : ''}`,
        iconName: 'clock',
        onClick: () => setSleepTimerUntilTrackEnd(),
      });
      openActionSheet({ title: 'Timer tidur', items });
    });

    els.clearQueue?.addEventListener('click', () => clearUpcomingQueue());

    rootElement.addEventListener('click', (event) => {
      const removeBtn = event.target.closest('[data-queue-remove]');
      if (removeBtn) {
        if (!removeBtn.disabled) removeQueueIndex(Number(removeBtn.dataset.queueRemove));
        return;
      }
      const jumpBtn = event.target.closest('[data-queue-jump]');
      if (jumpBtn) void playQueueIndex(Number(jumpBtn.dataset.queueJump));
    });

    const lyricsDialog = rootElement.querySelector('#lyricsDialog');
    const lyricsForm = rootElement.querySelector('#lyricsForm');
    const lyricsInput = rootElement.querySelector('#lyricsInput');
    els.editLyricsBtn?.addEventListener('click', () => {
      const snap = getPlayerState();
      if (!snap.track) return;
      if (lyricsInput) lyricsInput.value = snap.track.lyrics ?? '';
      lyricsDialog?.showModal();
      lyricsInput?.focus();
    });
    rootElement.querySelector('#cancelLyricsBtn')?.addEventListener('click', () => lyricsDialog?.close());
    lyricsForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const snap = getPlayerState();
      if (!snap.track) return;
      const value = lyricsInput?.value.trim() ?? '';
      await updateTrack(snap.track.id, { lyrics: value });
      setCurrentTrackLyrics(value);
      lyricsDialog?.close();
    });
  },

  unmount() {
    unsubscribePlayer?.();
    unsubscribePlayer = null;
    revokeArtworkUrls(queueArtworkUrls);
  },
};

// pause() tersedia untuk pemakaian eksternal bila diperlukan; impor di atas menjaga tree-shaking tetap jujur.
export { pause };

import { APP_VERSION, STAGE_LABEL } from '../../config.js';
import { getSettings, setAccent, setTheme } from '../../theme.js';
import { icon, pageHead } from '../components.js';
import { clearAllTracks } from '../../db/trackRepo.js';
import { getAppState } from '../../db/appStateRepo.js';
import { formatBytes } from '../../utils/format.js';
import { clearAppCaches, getStorageEstimate, requestPersistentStorage } from '../../utils/storage.js';
import { getPlayerState, setVolume, subscribePlayer } from '../../player/playerController.js';
import { canInstallApp, promptInstallApp } from '../../pwa.js';
import { exportFullBackup, exportMetadataBackup, inspectBackupFile, restoreBackupFile } from '../../backup/backup.js';

let lastBackupStatus = '';

let unsubscribePlayer = null;
let installAvailabilityHandler = null;

/** Pengaturan — tema/aksen berfungsi; storage: estimasi, izin persisten, hapus cache aplikasi, hapus semua lagu. */

let lastStorageStatus = '';

function updateConnectionLabels() {
  const online = navigator.onLine;
  document.querySelectorAll('.js-connection-status').forEach((el) => {
    el.textContent = online ? 'Online' : 'Offline';
  });
  document.querySelectorAll('.connection-pill').forEach((pill) => {
    pill.dataset.state = online ? 'online' : 'offline';
  });
}

function lastBackupText(info) {
  if (!info?.at) return 'Belum ada backup tercatat di perangkat ini.';
  const date = new Date(info.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  const kindLabel = info.kind === 'full' ? 'penuh' : 'metadata';
  const days = Math.floor((Date.now() - info.at) / 86400000);
  const stale = days >= 30 ? ` — ${days} hari lalu, sebaiknya backup lagi.` : '.';
  return `Terakhir backup: ${date} (${kindLabel})${stale}`;
}

async function persistedLabel() {
  if (!navigator.storage?.persisted) return 'Tidak didukung browser ini';
  try {
    return (await navigator.storage.persisted()) ? 'Aktif' : 'Belum aktif';
  } catch {
    return 'Tidak diketahui';
  }
}

export default {
  title: 'Pengaturan',
  label: 'Pengaturan',

  async render() {
    const { theme, accent } = getSettings();
    const estimate = await getStorageEstimate().catch(() => ({ usage: null, quota: null, usagePercent: null }));
    const persisted = await persistedLabel();
    const lastBackup = await getAppState('lastBackup').catch(() => null);

    return `
      ${pageHead({ title: 'Pengaturan' })}

      <div class="settings-stack">
        <section class="panel" aria-labelledby="settings-theme-title">
          <h2 id="settings-theme-title">${icon('sun')} Tema &amp; tampilan</h2>

          <div class="setting-row">
            <div class="setting-text">
              <strong>Tema aplikasi</strong>
            </div>
            <div class="segmented" role="radiogroup" aria-label="Tema aplikasi">
              <label>
                <input type="radio" name="theme" value="dark" ${theme === 'dark' ? 'checked' : ''} />
                <span class="seg-option">${icon('moon')} Gelap</span>
              </label>
              <label>
                <input type="radio" name="theme" value="light" ${theme === 'light' ? 'checked' : ''} />
                <span class="seg-option">${icon('sun')} Terang</span>
              </label>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-text">
              <strong>Warna aksen</strong>
            </div>
            <div class="accent-swatches" role="group" aria-label="Warna aksen">
              <button class="swatch" type="button" data-accent-choice="copper" aria-pressed="${accent === 'copper'}" aria-label="Aksen copper" title="Copper"></button>
              <button class="swatch" type="button" data-accent-choice="sage" aria-pressed="${accent === 'sage'}" aria-label="Aksen sage" title="Sage"></button>
              <button class="swatch" type="button" data-accent-choice="terracotta" aria-pressed="${accent === 'terracotta'}" aria-label="Aksen terracotta" title="Terracotta"></button>
            </div>
          </div>
        </section>

        <section class="panel" aria-labelledby="settings-audio-title">
          <h2 id="settings-audio-title">${icon('volume')} Audio</h2>
          <div class="setting-row">
            <div class="setting-text">
              <strong>Volume</strong>
            </div>
            <div style="display:flex;align-items:center;gap:var(--space-3);flex:none;width:min(240px,100%)">
              <label class="faint" for="settingsVolume" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Volume</label>
              <input id="settingsVolume" type="range" min="0" max="100" step="1" value="${Math.round(getPlayerState().volume * 100)}" aria-describedby="settingsVolumeValue" />
              <strong id="settingsVolumeValue" style="min-width:3.2ch;text-align:right">${Math.round(getPlayerState().volume * 100)}%</strong>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-text">
              <strong>Kontrol layar kunci</strong>
            </div>
            <span class="badge">Bila didukung</span>
          </div>
        </section>

        <section class="panel" aria-labelledby="settings-storage-title">
          <h2 id="settings-storage-title">${icon('database')} Penyimpanan &amp; data</h2>
          <div class="storage-rows">
            <div class="storage-row">
              <span>Koneksi</span>
              <strong><span class="js-connection-status">Online</span></strong>
            </div>
            <div class="storage-row"><span>Digunakan aplikasi (musik + cache)</span><strong>${estimate.usage != null ? formatBytes(estimate.usage) : '—'}</strong></div>
            <div class="storage-row"><span>Perkiraan kapasitas perangkat</span><strong>${estimate.quota != null ? `${formatBytes(estimate.quota)}${estimate.usagePercent != null ? ` (${estimate.usagePercent}% terpakai)` : ''}` : 'Mengikuti browser'}</strong></div>
            <div class="storage-row"><span>Penyimpanan persisten</span><strong id="storagePersistValue">${persisted}</strong></div>
          </div>

          <div class="setting-row">
            <div class="setting-text">
              <strong>Izinkan penyimpanan persisten</strong>
            </div>
            <button class="btn btn-ghost" type="button" id="persistStorageBtn">Minta Izin</button>
          </div>

          <details class="advanced-storage">
            <summary>Penyimpanan lanjutan</summary>

          <div class="setting-row">
            <div class="setting-text">
              <strong>Hapus cache aplikasi</strong>
            </div>
            <button class="btn btn-ghost" type="button" id="clearCacheBtn">Hapus Cache</button>
          </div>

          <div class="setting-row">
            <div class="setting-text">
              <strong>Hapus semua lagu</strong>
            </div>
            <button class="btn btn-danger-ghost" type="button" id="clearTracksBtn">Hapus Semua</button>
          </div>
          </details>

          <p class="storage-action-status muted small" id="storageActionStatus" aria-live="polite">${lastStorageStatus}</p>
        </section>

        <section class="panel" aria-labelledby="settings-backup-title">
          <h2 id="settings-backup-title">${icon('shield')} Backup &amp; restore</h2>
          <p class="muted" style="margin:0 0 var(--space-4)">Backup penuh menyertakan audio. Metadata saja tidak.</p>
          <div style="display:flex;gap:var(--space-3);flex-wrap:wrap">
            <button class="btn btn-primary" type="button" id="exportFullBtn">Backup Penuh (.zip)</button>
            <button class="btn btn-ghost" type="button" id="exportMetaBtn">Backup Metadata (.json)</button>
            <button class="btn btn-ghost" type="button" id="restoreBtn">Pulihkan Backup</button>
          </div>
          <input id="restoreInput" type="file" accept=".zip,.json,application/json,application/zip" hidden />
          <p class="small muted" id="lastBackupText" style="margin:var(--space-3) 0 0">${lastBackupText(lastBackup)}</p>
          <p class="storage-action-status muted small" id="backupStatus" aria-live="polite">${lastBackupStatus}</p>
        </section>

        <section class="panel" aria-labelledby="settings-about-title">
          <h2 id="settings-about-title">${icon('library')} Tentang SONORA</h2>
          <div class="storage-rows">
            <div class="storage-row"><span>Versi</span><strong>${APP_VERSION}</strong></div>
            <div class="storage-row"><span>Tahap pengembangan</span><strong>${STAGE_LABEL}</strong></div>
            <div class="storage-row"><span>Cara kerja</span><strong>Offline-first, tanpa akun</strong></div>
            <div class="storage-row">
              <span>Aplikasi di layar utama</span>
              <button class="btn btn-primary" type="button" id="installAppBtn" hidden>Instal SONORA</button>
            </div>
          </div>
          <p class="small muted" style="margin:var(--space-3) 0 0">
            Musik disimpan lokal di browser perangkatmu. Menghapus data situs/browser, mencopot aplikasi,
            atau pembersihan data perangkat dapat menghapus koleksi lokal — karena itu backup berkala sangat dianjurkan.
          </p>
        </section>
      </div>

      <dialog class="confirm-dialog" id="clearCacheDialog" aria-labelledby="clearCacheTitle">
        <div class="dialog-body">
          <h2 id="clearCacheTitle">Hapus cache aplikasi?</h2>
          <p>File tampilan aplikasi yang tersimpan akan dibersihkan lalu dibangun ulang saat aplikasi dibuka online berikutnya. Musik, playlist, dan tema tetap aman.</p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelClearCacheBtn">Batal</button>
          <button class="btn btn-primary" type="button" id="confirmClearCacheBtn">Hapus Cache</button>
        </div>
      </dialog>

      <dialog class="confirm-dialog" id="restorePreviewDialog" aria-labelledby="restorePreviewTitle">
        <div class="dialog-body">
          <h2 id="restorePreviewTitle">Pulihkan backup ini?</h2>
          <div class="storage-rows" style="margin:0">
            <div class="storage-row"><span>File</span><strong id="restorePreviewFile" style="overflow-wrap:anywhere;text-align:right">—</strong></div>
            <div class="storage-row"><span>Jenis</span><strong id="restorePreviewKind">—</strong></div>
            <div class="storage-row"><span>Dibuat</span><strong id="restorePreviewDate">—</strong></div>
            <div class="storage-row"><span>Lagu</span><strong id="restorePreviewTracks">—</strong></div>
            <div class="storage-row"><span>Audio</span><strong id="restorePreviewAudio">—</strong></div>
            <div class="storage-row"><span>Playlist</span><strong id="restorePreviewPlaylists">—</strong></div>
          </div>
          <p class="small muted" id="restorePreviewNote" style="margin-top:var(--space-4)"></p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelRestoreBtn">Batal</button>
          <button class="btn btn-primary" type="button" id="confirmRestoreBtn">Pulihkan</button>
        </div>
      </dialog>

      <dialog class="confirm-dialog" id="clearTracksDialog" aria-labelledby="clearTracksTitle">
        <div class="dialog-body">
          <h2 id="clearTracksTitle">Hapus semua lagu?</h2>
          <p>Semua salinan audio di SONORA akan dihapus permanen dan playlist menjadi kosong. Tindakan ini tidak bisa dibatalkan. File asli di penyimpanan perangkat tidak ikut terhapus.</p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelClearTracksBtn">Batal</button>
          <button class="btn btn-danger" type="button" id="confirmClearTracksBtn">Hapus Semua Lagu</button>
        </div>
      </dialog>`;
  },

  mount(rootElement) {
    rootElement.querySelectorAll('input[name="theme"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (input.checked) setTheme(input.value);
      });
    });

    rootElement.querySelectorAll('[data-accent-choice]').forEach((button) => {
      button.addEventListener('click', () => setAccent(button.dataset.accentChoice));
    });

    updateConnectionLabels();

    const installBtn = rootElement.querySelector('#installAppBtn');
    const updateInstallBtn = () => {
      if (installBtn) installBtn.hidden = !canInstallApp();
    };
    installAvailabilityHandler = updateInstallBtn;
    window.addEventListener('sonora:install-availability', installAvailabilityHandler);
    updateInstallBtn();
    installBtn?.addEventListener('click', async () => {
      await promptInstallApp();
      updateInstallBtn();
    });

    const volumeInput = rootElement.querySelector('#settingsVolume');
    const volumeValue = rootElement.querySelector('#settingsVolumeValue');
    unsubscribePlayer?.();
    unsubscribePlayer = subscribePlayer((snap) => {
      if (volumeInput && document.activeElement !== volumeInput) {
        volumeInput.value = String(Math.round(snap.volume * 100));
      }
      if (volumeValue) volumeValue.textContent = `${Math.round(snap.volume * 100)}%`;
    });
    volumeInput?.addEventListener('input', () => setVolume(Number(volumeInput.value) / 100));

    const status = rootElement.querySelector('#storageActionStatus');
    const setStatus = (text) => { lastStorageStatus = text; if (status) status.textContent = text; };

    const persistBtn = rootElement.querySelector('#persistStorageBtn');
    persistBtn?.addEventListener('click', async () => {
      persistBtn.disabled = true;
      setStatus('Meminta izin penyimpanan persisten ke browser…');
      const result = await requestPersistentStorage();
      const valueEl = rootElement.querySelector('#storagePersistValue');
      if (!result.supported) {
        setStatus('Browser ini tidak mendukung izin penyimpanan persisten. Musik tetap tersimpan, tetapi bisa dibersihkan browser kapan saja.');
      } else if (result.persisted) {
        if (valueEl) valueEl.textContent = 'Aktif';
        setStatus('Izin diberikan: browser akan menjaga data SONORA lebih lama.');
      } else {
        if (valueEl) valueEl.textContent = 'Belum aktif';
        setStatus('Browser belum memberikan izin persisten (ini wajar). Pertimbangkan backup berkala di tahap backup nanti.');
      }
      persistBtn.disabled = false;
    });

    const clearCacheDialog = rootElement.querySelector('#clearCacheDialog');
    rootElement.querySelector('#clearCacheBtn')?.addEventListener('click', () => clearCacheDialog?.showModal());
    rootElement.querySelector('#cancelClearCacheBtn')?.addEventListener('click', () => clearCacheDialog?.close());
    rootElement.querySelector('#confirmClearCacheBtn')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        const removed = await clearAppCaches();
        clearCacheDialog?.close();
        setStatus(
          removed.length
            ? `Cache aplikasi dibersihkan (${removed.length} cache). Musik dan playlist tetap aman; cache akan dibangun ulang saat online.`
            : 'Tidak ada cache aplikasi yang perlu dibersihkan saat ini. Musik dan playlist tidak terpengaruh.',
        );
      } catch (error) {
        console.error(error);
        setStatus('Gagal membersihkan cache. Coba lagi sebentar.');
      } finally {
        btn.disabled = false;
      }
    });

    const clearTracksDialog = rootElement.querySelector('#clearTracksDialog');
    rootElement.querySelector('#clearTracksBtn')?.addEventListener('click', () => clearTracksDialog?.showModal());
    rootElement.querySelector('#cancelClearTracksBtn')?.addEventListener('click', () => clearTracksDialog?.close());
    rootElement.querySelector('#confirmClearTracksBtn')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        await clearAllTracks();
        clearTracksDialog?.close();
        setStatus('Semua lagu berhasil dihapus dari SONORA.');
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } catch (error) {
        console.error(error);
        setStatus('Gagal menghapus semua lagu. Coba lagi sebentar.');
      } finally {
        btn.disabled = false;
      }
    });

    /* ----- Backup & restore ----- */
    const backupStatus = rootElement.querySelector('#backupStatus');
    const setBackupStatus = (text) => {
      lastBackupStatus = text;
      if (backupStatus) backupStatus.textContent = text;
    };
    const exportFullBtn = rootElement.querySelector('#exportFullBtn');
    const exportMetaBtn = rootElement.querySelector('#exportMetaBtn');
    const restoreBtn = rootElement.querySelector('#restoreBtn');
    const restoreInput = rootElement.querySelector('#restoreInput');
    const formatMB = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

    function backupProgressText(prefix, progress) {
      if (!progress) return `${prefix}…`;
      const where = progress.fileName ? `: ${progress.fileName}` : '';
      return `${prefix} ${progress.current}/${progress.total}${where}`;
    }

    exportFullBtn?.addEventListener('click', async () => {
      exportFullBtn.disabled = true;
      try {
        const result = await exportFullBackup((progress) => {
          setBackupStatus(backupProgressText('Membuat backup penuh…', progress));
        });
        if (result.cancelled) {
          setBackupStatus('Pembuatan backup dibatalkan.');
        } else {
          setBackupStatus(`Backup penuh tersimpan: ${result.fileName} (${formatMB(result.size)}, ${result.trackCount} lagu${result.missingAudio ? `, ${result.missingAudio} audio tidak tersedia` : ''}). Simpan di tempat aman.`);
          const lt = rootElement.querySelector('#lastBackupText');
          if (lt) lt.textContent = lastBackupText({ at: Date.now(), kind: 'full' });
        }
      } catch (error) {
        console.error(error);
        setBackupStatus(error?.message ?? 'Backup penuh gagal dibuat.');
      } finally {
        exportFullBtn.disabled = false;
      }
    });

    exportMetaBtn?.addEventListener('click', async () => {
      exportMetaBtn.disabled = true;
      try {
        const result = await exportMetadataBackup();
        setBackupStatus(`Backup metadata tersimpan: ${result.fileName} (${result.trackCount} lagu, ${result.playlistCount} playlist). File audio tidak ikut di dalamnya.`);
        const lt = rootElement.querySelector('#lastBackupText');
        if (lt) lt.textContent = lastBackupText({ at: Date.now(), kind: 'metadata' });
      } catch (error) {
        console.error(error);
        setBackupStatus(error?.message ?? 'Backup metadata gagal dibuat.');
      } finally {
        exportMetaBtn.disabled = false;
      }
    });

    /* ----- Pratinjau isi backup sebelum benar-benar dipulihkan ----- */
    const restorePreviewDialog = rootElement.querySelector('#restorePreviewDialog');
    let pendingRestoreFile = null;

    function fillRestorePreview(summary) {
      const setText = (id, text) => {
        const el = rootElement.querySelector(id);
        if (el) el.textContent = text;
      };
      setText('#restorePreviewFile', `${summary.fileName} (${formatMB(summary.fileSize)})`);
      setText('#restorePreviewKind', summary.kind === 'full' ? 'Backup Penuh (.zip)' : 'Backup Metadata (.json)');
      setText('#restorePreviewDate', summary.exportedAt
        ? new Date(summary.exportedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
        : 'Tidak diketahui');
      setText('#restorePreviewTracks', `${summary.newTrackCount} lagu baru${summary.duplicateCount ? ` · ${summary.duplicateCount} sudah ada (dilewati)` : ''} dari ${summary.trackCount} lagu`);
      setText('#restorePreviewAudio', summary.kind === 'full'
        ? `${summary.withAudioCount} lagu (${formatMB(summary.audioBytes)})${summary.missingAudioCount ? ` · ${summary.missingAudioCount} tanpa audio` : ''}`
        : 'Tidak ada — lagu hasil pulih perlu file aslinya');
      setText('#restorePreviewPlaylists', `${summary.playlistCount} playlist${summary.mergePlaylistCount ? ` (${summary.mergePlaylistCount} digabung ke playlist yang sudah ada)` : ''}`);
      const notes = ['Lagu yang sudah ada tidak akan digandakan.'];
      if (summary.kind !== 'full') notes.push('Backup metadata tidak berisi audio, jadi lagu hasil pulih belum bisa diputar sampai file aslinya diimpor.');
      notes.push('Tema dan volume dari backup ikut diterapkan.');
      setText('#restorePreviewNote', notes.join(' '));
    }

    restorePreviewDialog?.addEventListener('close', () => { pendingRestoreFile = null; });
    rootElement.querySelector('#cancelRestoreBtn')?.addEventListener('click', () => {
      restorePreviewDialog?.close();
      setBackupStatus('Pemulihan dibatalkan.');
    });
    rootElement.querySelector('#confirmRestoreBtn')?.addEventListener('click', async (event) => {
      const file = pendingRestoreFile;
      pendingRestoreFile = null;
      restorePreviewDialog?.close();
      if (!file) return;
      const btn = event.currentTarget;
      btn.disabled = true;
      if (restoreBtn) restoreBtn.disabled = true;
      setBackupStatus('Memulihkan backup…');
      try {
        const result = await restoreBackupFile(file, (progress) => {
          setBackupStatus(backupProgressText('Memulihkan…', progress));
        });
        setBackupStatus(`Selesai: ${result.added} lagu dipulihkan${result.skippedDuplicates ? `, ${result.skippedDuplicates} duplikat dilewati` : ''}${result.missingAudio ? `, ${result.missingAudio} tanpa audio (backup metadata)` : ''} · ${result.playlistsRestored} playlist.`);
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } catch (error) {
        console.error(error);
        setBackupStatus(error?.message ?? 'Gagal memulihkan backup.');
      } finally {
        btn.disabled = false;
        if (restoreBtn) restoreBtn.disabled = false;
      }
    });

    restoreBtn?.addEventListener('click', () => restoreInput?.click());
    restoreInput?.addEventListener('change', async () => {
      const file = restoreInput.files?.[0];
      restoreInput.value = '';
      if (!file) return;
      if (restoreBtn) restoreBtn.disabled = true;
      setBackupStatus('Memeriksa isi backup…');
      try {
        const summary = await inspectBackupFile(file);
        pendingRestoreFile = file;
        fillRestorePreview(summary);
        restorePreviewDialog?.showModal();
      } catch (error) {
        console.error(error);
        pendingRestoreFile = null;
        setBackupStatus(error?.message ?? 'File backup tidak valid.');
      } finally {
        if (restoreBtn) restoreBtn.disabled = false;
      }
    });
  },

  unmount() {
    unsubscribePlayer?.();
    unsubscribePlayer = null;
    if (installAvailabilityHandler) {
      window.removeEventListener('sonora:install-availability', installAvailabilityHandler);
      installAvailabilityHandler = null;
    }
  },
};

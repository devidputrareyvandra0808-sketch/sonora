import { AUDIO_ACCEPT } from '../../config.js';
import { escapeHtml, icon, pageHead } from '../components.js';
import { audioExtensionOf, importAudioFiles, importZipFile, isAudioFileName } from '../../import/fileImport.js';
import { formatBytes, formatDuration } from '../../utils/format.js';
import { getStorageEstimate } from '../../utils/storage.js';
import { listTracks } from '../../db/trackRepo.js';
import {
  checkFolderAvailability,
  disconnectFolder,
  getStoredFolderHandle,
  importFolderTrackCopy,
  isFolderAccessSupported,
  pickAndScanFolder,
  rescanStoredFolder,
} from '../../import/folderAccess.js';

/** Impor Musik — salinan permanen ke IndexedDB dengan progres. Folder Music menyusul di Tahap 6. */

let lastSummary = null;

function renderSummary(summary) {
  if (!summary) return '';
  const { added, duplicates, failed } = summary;
  const details = [
    ...duplicates.map((item) => `<li>Duplikat dilewati: ${escapeHtml(item.fileName)}${item.existingTitle ? ` — sudah ada sebagai “${escapeHtml(item.existingTitle)}”` : ''}</li>`),
    ...failed.map((item) => `<li class="failed">Gagal: ${escapeHtml(item.fileName)} — ${escapeHtml(item.reason)}</li>`),
  ].join('');

  return `
    <section class="import-summary" aria-live="polite">
      <strong>Impor selesai:</strong>
      ${added.length} lagu ditambahkan
      ${duplicates.length ? ` · ${duplicates.length} duplikat dilewati` : ''}
      ${failed.length ? ` · ${failed.length} gagal` : ''}.
      ${details ? `<ul>${details}</ul>` : '<p style="margin:var(--space-2) 0 0">Semua file berhasil tersimpan.</p>'}
    </section>`;
}

function storageValueText(estimate) {
  if (estimate.usage == null) return 'Tidak tersedia di browser ini';
  return formatBytes(estimate.usage);
}

function quotaValueText(estimate) {
  if (estimate.quota == null) return 'Mengikuti perangkat/browser';
  return `${formatBytes(estimate.quota)}${estimate.usagePercent != null ? ` (${estimate.usagePercent}% terpakai)` : ''}`;
}

export default {
  title: 'Impor Musik',
  label: 'Impor Musik',

  async render() {
    const estimate = await getStorageEstimate().catch(() => ({ usage: null, quota: null, usagePercent: null }));
    const folderSupported = isFolderAccessSupported();
    const storedHandle = folderSupported ? await getStoredFolderHandle().catch(() => null) : null;
    const allTracks = storedHandle ? await listTracks().catch(() => []) : [];
    const folderTracks = allTracks.filter((t) => t.sourceType === 'folder');
    const importedFingerprints = new Set(
      allTracks.filter((t) => t.sourceType === 'import').map((t) => t.fingerprint),
    );
    const folderUnavailableCount = folderTracks.filter((t) => t.folderAvailable === false).length;

    return `
      ${pageHead({ title: 'Impor Musik' })}

      <div class="import-methods" id="importDropzone">
        <section class="panel method-card" aria-labelledby="import-copy-title">
          <h2 id="import-copy-title">${icon('import')} Import Music <span class="badge">Disarankan</span></h2>
          <p>Salinan tersimpan di SONORA dan tetap bisa diputar setelah file asli dihapus. File asli tidak diubah. Sekali proses bisa banyak file, satu folder penuh, atau satu ZIP berisi banyak lagu.</p>
          <div style="display:flex;gap:var(--space-3);flex-wrap:wrap">
            <button class="btn btn-primary" type="button" id="importFilesBtn">
              ${icon('music')} Pilih File Audio
            </button>
            <button class="btn btn-ghost" type="button" id="importFolderBtn">
              ${icon('folder')} Pilih Folder
            </button>
            <button class="btn btn-ghost" type="button" id="importZipBtn">
              ${icon('database')} Impor dari ZIP
            </button>
          </div>
          <input id="audioInput" type="file" accept="${AUDIO_ACCEPT}" multiple hidden />
          <input id="folderInput" type="file" webkitdirectory multiple hidden />
          <input id="zipInput" type="file" accept=".zip,application/zip" hidden />
          <p class="small muted" style="margin:var(--space-3) 0 0">Di laptop kamu juga bisa menyeret &amp; menjatuhkan file, folder, atau ZIP ke kotak ini.</p>
        </section>

        <section class="panel method-card" aria-labelledby="import-folder-title">
          <h2 id="import-folder-title">${icon('folder')} Folder Music <span class="badge">${folderSupported ? 'Chrome/Edge' : 'Tidak didukung'}</span></h2>
          <p>Putar langsung dari folder tanpa menyalin. Memerlukan izin browser; file harus tetap di tempatnya.</p>
          <button class="btn btn-ghost" type="button" id="pickFolderBtn" ${folderSupported ? '' : 'disabled'}>
            ${icon('folder')} ${folderSupported ? 'Pilih Folder' : 'Tidak didukung browser ini'}
          </button>
          ${folderSupported ? '' : '<p class="small muted" style="margin:var(--space-3) 0 0">Browser ini tidak mendukung akses folder langsung. Gunakan Import Music untuk salinan permanen.</p>'}
        </section>
      </div>

      ${storedHandle ? `
      <section class="panel" aria-labelledby="folder-connected-title" style="margin-bottom:var(--space-4)">
        <h2 id="folder-connected-title" style="margin:0 0 var(--space-2);font-family:var(--font-display);font-size:1.25rem;font-weight:600;display:flex;gap:var(--space-3);align-items:center">
          ${icon('folder')} ${escapeHtml(storedHandle.name || 'Folder terhubung')}
        </h2>
        <p class="muted" style="margin:0 0 var(--space-4)">
          ${folderTracks.length} lagu dari folder${folderUnavailableCount ? ` · ${folderUnavailableCount} tidak tersedia` : ''}.
          Browser bisa meminta izin ulang saat folder dipindai atau lagu diputar.
        </p>
        <div style="display:flex;gap:var(--space-3);flex-wrap:wrap">
          <button class="btn btn-ghost" type="button" id="rescanFolderBtn">Pindai Ulang</button>
          <button class="btn btn-ghost" type="button" id="checkFolderBtn">Periksa File</button>
          <button class="btn btn-primary" type="button" id="importAllFolderBtn" ${folderTracks.length ? '' : 'disabled'}>Impor Semua Salinan</button>
          <button class="btn btn-danger-ghost" type="button" id="disconnectFolderBtn">Putuskan Folder</button>
        </div>
        <div class="track-list" style="margin-top:var(--space-4)">
          ${folderTracks.length ? folderTracks.map((track) => {
            const alreadyImported = importedFingerprints.has(track.fingerprint);
            const unavailable = track.folderAvailable === false;
            return `
              <div class="item-row">
                <span class="item-art" aria-hidden="true">${icon('music')}</span>
                <span class="item-main">
                  <strong>${escapeHtml(track.title)}</strong>
                  <small>${escapeHtml(track.artist)} · ${escapeHtml(track.folderPath ?? track.originalFileName)}</small>
                </span>
                <span class="track-meta">${formatDuration(track.duration)}${unavailable ? ' · Tidak tersedia' : ''}</span>
                <button class="btn btn-ghost" type="button" data-import-folder-track="${escapeHtml(track.id)}" ${(alreadyImported || unavailable) ? 'disabled' : ''}>${alreadyImported ? 'Sudah Diimpor' : 'Impor Salinan'}</button>
              </div>`;
          }).join('') : '<p class="empty-row">Tidak ada file audio di folder ini.</p>'}
        </div>
      </section>` : ''}

      <section class="import-progress" id="importProgress" hidden aria-label="Progres impor">
        <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="importProgressBar">
          <div class="progress-bar" id="importProgressFill"></div>
        </div>
        <p class="import-status" id="importStatus" aria-live="polite">Menyiapkan…</p>
      </section>

      <div id="importResult">${renderSummary(lastSummary)}</div>

      <section class="panel" aria-labelledby="storage-title" style="margin-top:var(--space-4)">
        <h2 id="storage-title" style="margin:0;font-family:var(--font-display);font-size:1.25rem;font-weight:600;display:flex;gap:var(--space-3);align-items:center">
          ${icon('database')} Penyimpanan lokal
        </h2>
        <div class="storage-rows">
          <div class="storage-row"><span>Digunakan aplikasi (musik + cache)</span><strong>${storageValueText(estimate)}</strong></div>
          <div class="storage-row"><span>Perkiraan kapasitas perangkat</span><strong>${quotaValueText(estimate)}</strong></div>
        </div>
        <p class="small muted" style="margin:var(--space-3) 0 0">Musik hanya tersimpan di perangkat ini.</p>
      </section>

      <dialog class="confirm-dialog" id="disconnectFolderDialog" aria-labelledby="disconnectFolderTitle">
        <div class="dialog-body">
          <h2 id="disconnectFolderTitle">Putuskan folder?</h2>
          <p>Lagu dari folder akan dihapus dari daftar SONORA. Salinan yang sudah diimpor tetap aman, dan file di folder tidak ikut terhapus.</p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" type="button" id="cancelDisconnectBtn">Batal</button>
          <button class="btn btn-danger" type="button" id="confirmDisconnectBtn">Putuskan</button>
        </div>
      </dialog>`;
  },

  mount(rootElement) {
    const button = rootElement.querySelector('#importFilesBtn');
    const input = rootElement.querySelector('#audioInput');
    const folderButton = rootElement.querySelector('#importFolderBtn');
    const folderInput = rootElement.querySelector('#folderInput');
    const zipButton = rootElement.querySelector('#importZipBtn');
    const zipInput = rootElement.querySelector('#zipInput');
    const dropzone = rootElement.querySelector('#importDropzone');
    if (folderInput && 'webkitdirectory' in folderInput) folderInput.setAttribute('webkitdirectory', '');
    const progressSection = rootElement.querySelector('#importProgress');
    const progressFill = rootElement.querySelector('#importProgressFill');
    const progressBar = rootElement.querySelector('#importProgressBar');
    const status = rootElement.querySelector('#importStatus');
    const resultContainer = rootElement.querySelector('#importResult');
    if (!button || !input) return;

    function showProgress(percent, text) {
      if (progressSection) progressSection.hidden = false;
      if (progressFill) progressFill.style.width = `${percent}%`;
      progressBar?.setAttribute('aria-valuenow', String(percent));
      if (status) status.textContent = text;
    }

    button.addEventListener('click', () => input.click());
    folderButton?.addEventListener('click', () => folderInput?.click());
    zipButton?.addEventListener('click', () => zipInput?.click());

    function setImportButtonsDisabled(disabled) {
      [button, folderButton, zipButton].forEach((btn) => { if (btn) btn.disabled = disabled; });
    }

    async function runImportFiles(files) {
      if (!files.length) return null;
      setImportButtonsDisabled(true);
      if (progressSection) progressSection.hidden = false;
      if (resultContainer) resultContainer.innerHTML = '';

      try {
        const summary = await importAudioFiles(files, (progress) => {
          const percent = progress.total ? Math.round((progress.current / progress.total) * 100) : 0;
          if (progressFill) progressFill.style.width = `${percent}%`;
          progressBar?.setAttribute('aria-valuenow', String(percent));
          if (status) {
            status.textContent = progress.fileName
              ? `Memproses ${progress.current} dari ${progress.total}: ${progress.fileName} — berhasil ${progress.added}, duplikat ${progress.duplicates}, gagal ${progress.failed}`
              : 'Selesai.';
          }
        });

        lastSummary = summary;
        if (resultContainer) resultContainer.innerHTML = renderSummary(summary);
        // Segarkan halaman lain (Library/Beranda/angka penyimpanan) tanpa reload penuh.
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
        return summary;
      } catch (error) {
        console.error(error);
        lastSummary = { added: [], duplicates: [], failed: [{ fileName: 'Semua file', reason: 'Impor gagal total. Coba lagi.' }] };
        if (resultContainer) resultContainer.innerHTML = renderSummary(lastSummary);
        return lastSummary;
      } finally {
        setImportButtonsDisabled(false);
      }
    }

    async function runImportZip(file) {
      if (!file) return null;
      setImportButtonsDisabled(true);
      if (progressSection) progressSection.hidden = false;
      if (resultContainer) resultContainer.innerHTML = '';

      try {
        const summary = await importZipFile(file, (progress) => {
          const percent = progress.total ? Math.round((progress.current / progress.total) * 100) : 0;
          if (progressFill) progressFill.style.width = `${percent}%`;
          progressBar?.setAttribute('aria-valuenow', String(percent));
          if (status) {
            status.textContent = progress.fileName
              ? `ZIP ${progress.current} dari ${progress.total}: ${progress.fileName} — berhasil ${progress.added}, duplikat ${progress.duplicates}, gagal ${progress.failed}`
              : 'Selesai.';
          }
        });

        lastSummary = summary;
        if (resultContainer) resultContainer.innerHTML = renderSummary(summary);
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
        return summary;
      } catch (error) {
        console.error(error);
        lastSummary = { added: [], duplicates: [], failed: [{ fileName: file.name, reason: error?.message ?? 'ZIP tidak bisa dibaca. Coba lagi.' }] };
        if (resultContainer) resultContainer.innerHTML = renderSummary(lastSummary);
        return lastSummary;
      } finally {
        setImportButtonsDisabled(false);
      }
    }

    async function runFolderScan(scanFn, label) {
      try {
        showProgress(0, `${label}…`);
        await scanFn((progress) => {
          const percent = progress.total ? Math.round((progress.current / progress.total) * 100) : 0;
          showProgress(percent, `${label} ${progress.current}/${progress.total}: ${progress.fileName}`);
        });
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } catch (error) {
        console.error(error);
        showProgress(0, error?.name === 'AbortError' ? 'Pemilihan folder dibatalkan.' : (error?.message ?? 'Gagal memindai folder.'));
      }
    }

    rootElement.querySelector('#pickFolderBtn')?.addEventListener('click', () => {
      void runFolderScan(pickAndScanFolder, 'Memindai folder');
    });
    rootElement.querySelector('#rescanFolderBtn')?.addEventListener('click', () => {
      void runFolderScan(rescanStoredFolder, 'Memindai ulang');
    });
    rootElement.querySelector('#checkFolderBtn')?.addEventListener('click', async () => {
      showProgress(0, 'Memeriksa file di folder…');
      try {
        await checkFolderAvailability();
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } catch (error) {
        showProgress(0, error?.message ?? 'Gagal memeriksa folder.');
      }
    });
    rootElement.querySelector('#importAllFolderBtn')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      btn.disabled = true;
      const folderTracks = (await listTracks().catch(() => [])).filter((t) => t.sourceType === 'folder' && t.folderAvailable !== false);
      let imported = 0;
      let duplicates = 0;
      let failed = 0;
      for (let i = 0; i < folderTracks.length; i += 1) {
        const percent = folderTracks.length ? Math.round(((i + 1) / folderTracks.length) * 100) : 100;
        showProgress(percent, `Mengimpor salinan ${i + 1}/${folderTracks.length}: ${folderTracks[i].title}`);
        try {
          const result = await importFolderTrackCopy(folderTracks[i]);
          if (result.duplicate) duplicates += 1;
          else imported += 1;
        } catch {
          failed += 1;
        }
      }
      showProgress(100, `Selesai: ${imported} salinan ditambahkan, ${duplicates} sudah ada${failed ? `, ${failed} gagal` : ''}.`);
      window.dispatchEvent(new CustomEvent('sonora:data-changed'));
    });

    const disconnectDialog = rootElement.querySelector('#disconnectFolderDialog');
    rootElement.querySelector('#disconnectFolderBtn')?.addEventListener('click', () => disconnectDialog?.showModal());
    rootElement.querySelector('#cancelDisconnectBtn')?.addEventListener('click', () => disconnectDialog?.close());
    rootElement.querySelector('#confirmDisconnectBtn')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        await disconnectFolder();
        disconnectDialog?.close();
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } finally {
        btn.disabled = false;
      }
    });

    rootElement.addEventListener('click', async (event) => {
      const btn = event.target.closest('[data-import-folder-track]');
      if (!btn || btn.disabled) return;
      const track = (await listTracks().catch(() => [])).find((t) => t.id === btn.dataset.importFolderTrack);
      if (!track) return;
      btn.disabled = true;
      showProgress(0, `Mengimpor salinan “${track.title}”…`);
      try {
        const result = await importFolderTrackCopy(track);
        showProgress(100, result.duplicate ? 'Salinan lagu ini sudah ada di SONORA.' : 'Salinan permanen tersimpan.');
        window.dispatchEvent(new CustomEvent('sonora:data-changed'));
      } catch (error) {
        showProgress(0, error?.message ?? 'Gagal mengimpor salinan.');
        btn.disabled = false;
      }
    });

    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.value = '';
      await runImportFiles(files);
    });

    folderInput?.addEventListener('change', async () => {
      const files = [...folderInput.files].filter((f) => isAudioFileName(f.name) || f.type.startsWith('audio/'));
      folderInput.value = '';
      if (!files.length) {
        showProgress(0, 'Tidak ada file audio di folder yang dipilih.');
        return;
      }
      await runImportFiles(files);
    });

    zipInput?.addEventListener('change', async () => {
      const file = zipInput.files?.[0] ?? null;
      zipInput.value = '';
      await runImportZip(file);
    });

    /* ----- Seret & letakkan file/folder/ZIP ----- */
    async function collectDroppedFiles(dataTransfer) {
      const files = [];
      const items = [...(dataTransfer?.items ?? [])].filter((i) => i.kind === 'file');

      async function walkHandle(handle) {
        if (handle.kind === 'file') {
          files.push(await handle.getFile());
        } else if (handle.kind === 'directory') {
          for await (const child of handle.values()) await walkHandle(child);
        }
      }

      if (items.some((i) => typeof i.getAsFileSystemHandle === 'function')) {
        for (const item of items) {
          try {
            const handle = await item.getAsFileSystemHandle();
            if (handle) await walkHandle(handle);
          } catch { /* lanjut ke cara berikutnya */ }
        }
        if (files.length) return files;
      }

      async function walkEntry(entry) {
        if (entry.isFile) {
          const file = await new Promise((resolve) => entry.file(resolve));
          if (file) files.push(file);
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          const batch = await new Promise((resolve) => reader.readEntries(resolve));
          for (const child of batch ?? []) await walkEntry(child);
        }
      }

      const entries = items.map((i) => (typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null)).filter(Boolean);
      for (const entry of entries) {
        try { await walkEntry(entry); } catch { /* abaikan entri bermasalah */ }
      }
      if (files.length) return files;

      return [...(dataTransfer?.files ?? [])];
    }

    if (dropzone) {
      dropzone.addEventListener('dragover', (event) => {
        event.preventDefault();
        dropzone.classList.add('is-dragover');
      });
      dropzone.addEventListener('dragleave', (event) => {
        if (event.target === dropzone) dropzone.classList.remove('is-dragover');
      });
      dropzone.addEventListener('drop', async (event) => {
        event.preventDefault();
        dropzone.classList.remove('is-dragover');
        const collected = await collectDroppedFiles(event.dataTransfer);
        const zips = collected.filter((f) => audioExtensionOf(f.name) === 'zip' || f.type === 'application/zip' || f.type === 'application/x-zip-compressed');
        const audios = collected.filter((f) => !zips.includes(f) && (isAudioFileName(f.name) || f.type.startsWith('audio/')));

        const combined = { added: [], duplicates: [], failed: [] };
        let didAny = false;
        if (audios.length) {
          const summary = await runImportFiles(audios);
          if (summary) {
            combined.added.push(...summary.added);
            combined.duplicates.push(...summary.duplicates);
            combined.failed.push(...summary.failed);
            didAny = true;
          }
        }
        for (const zip of zips) {
          const summary = await runImportZip(zip);
          if (summary) {
            combined.added.push(...summary.added);
            combined.duplicates.push(...summary.duplicates);
            combined.failed.push(...summary.failed);
            didAny = true;
          }
        }
        if (!didAny) {
          showProgress(0, 'Tidak ada file audio atau ZIP yang bisa diimpor dari yang dijatuhkan.');
        } else if (audios.length && zips.length) {
          lastSummary = combined;
          if (resultContainer) resultContainer.innerHTML = renderSummary(combined);
        }
      });
    }
  },
};

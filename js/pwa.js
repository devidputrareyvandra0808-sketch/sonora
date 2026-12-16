/** PWA: registrasi Service Worker + prompt instal aplikasi. */

let deferredInstallPrompt = null;
let swRegistration = null;
let lastSwUpdateCheck = 0;
const SW_RELOAD_GUARD_KEY = 'sonora-sw-reload-at';

function checkForSwUpdate() {
  if (!swRegistration) return;
  const now = Date.now();
  if (now - lastSwUpdateCheck < 60000) return;
  lastSwUpdateCheck = now;
  swRegistration.update().catch(() => { /* offline: update dicek kunjungan berikutnya */ });
}

/**
 * Tab yang sudah terbuka tidak otomatis memakai aset versi baru.
 * Bila Service Worker baru mengambil alih (controllerchange) pada tab yang
 * sebelumnya sudah dikendalikan SW lama, muat ulang sekali agar UI terbaru
 * langsung tampil — tanpa menunggu tab ditutup manual.
 */
function initSwAutoUpdate() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // pemasangan pertama: halaman sudah dari jaringan
    try {
      const last = Number(sessionStorage.getItem(SW_RELOAD_GUARD_KEY) ?? 0);
      if (Date.now() - last < 15000) return;
      sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
    } catch { /* penyimpanan sesi tidak tersedia: tetap reload sekali */ }
    window.location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForSwUpdate();
  });
  window.addEventListener('focus', checkForSwUpdate);
}

export function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function canInstallApp() {
  return Boolean(deferredInstallPrompt) && !isStandalone();
}

export async function promptInstallApp() {
  if (!deferredInstallPrompt) return 'unavailable';
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice.catch(() => null);
  window.dispatchEvent(new CustomEvent('sonora:install-availability'));
  return choice?.outcome ?? 'dismissed';
}

export function initPwa() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    window.dispatchEvent(new CustomEvent('sonora:install-availability'));
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    window.dispatchEvent(new CustomEvent('sonora:install-availability'));
  });

  if ('serviceWorker' in navigator && ['http:', 'https:'].includes(window.location.protocol)) {
    initSwAutoUpdate();
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js')
        .then((registration) => {
          swRegistration = registration;
          lastSwUpdateCheck = Date.now();
        })
        .catch((error) => {
          console.warn('Service Worker SONORA belum terdaftar:', error);
        });
    });
  }
}

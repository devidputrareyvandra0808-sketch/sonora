/** PWA: registrasi Service Worker + prompt instal aplikasi. */

let deferredInstallPrompt = null;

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
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((error) => {
        console.warn('Service Worker SONORA belum terdaftar:', error);
      });
    });
  }
}

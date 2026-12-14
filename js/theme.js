import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from './config.js';

const root = document.documentElement;
let settings = loadSettings();

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      theme: parsed.theme === 'light' ? 'light' : DEFAULT_SETTINGS.theme,
      accent: ['copper', 'sage', 'terracotta'].includes(parsed.accent)
        ? parsed.accent
        : DEFAULT_SETTINGS.accent,
      volume: typeof parsed.volume === 'number' ? Math.min(1, Math.max(0, parsed.volume)) : DEFAULT_SETTINGS.volume,
      shuffle: parsed.shuffle === true,
      repeatMode: ['off', 'all', 'one'].includes(parsed.repeatMode) ? parsed.repeatMode : 'off',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* Penyimpanan bisa ditolak browser; tema tetap berlaku untuk sesi ini. */
  }
}

/** Terapkan settings ke DOM dan sinkronkan semua kontrol tema/aksen yang ada. */
function applyToDom() {
  root.dataset.theme = settings.theme;
  root.dataset.accent = settings.accent;

  document.querySelectorAll('input[name="theme"]').forEach((input) => {
    input.checked = input.value === settings.theme;
  });
  document.querySelectorAll('[data-accent-choice]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.accentChoice === settings.accent));
  });
  document.querySelectorAll('.js-theme-toggle').forEach((button) => {
    button.setAttribute(
      'aria-label',
      settings.theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap',
    );
  });
}

export function getSettings() {
  return { ...settings };
}

export function initTheme() {
  applyToDom();
}

export function setTheme(theme) {
  settings = { ...settings, theme: theme === 'light' ? 'light' : 'dark' };
  persistSettings();
  applyToDom();
}

export function toggleTheme() {
  setTheme(settings.theme === 'dark' ? 'light' : 'dark');
}

export function setAccent(accent) {
  if (!['copper', 'sage', 'terracotta'].includes(accent)) return;
  settings = { ...settings, accent };
  persistSettings();
  applyToDom();
}

/** Preferensi pemutar (volume/shuffle/repeat) — disimpan bersama pengaturan tampilan. */
export function setPlaybackPreferences(patch) {
  const next = { ...settings };
  if (typeof patch.volume === 'number') next.volume = Math.min(1, Math.max(0, patch.volume));
  if (typeof patch.shuffle === 'boolean') next.shuffle = patch.shuffle;
  if (['off', 'all', 'one'].includes(patch.repeatMode)) next.repeatMode = patch.repeatMode;
  settings = next;
  persistSettings();
}

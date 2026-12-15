/** Komponen UI bersama untuk Tahap 1. Semua string di sini statis (tidak ada data pengguna). */

/** Loloskan teks dari file/metadata pengguna sebelum masuk innerHTML. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

export function pageHead({ eyebrow, title, description }) {
  return `
    <header class="page-head">
      ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}
      <h1>${title}</h1>
      ${description ? `<p>${description}</p>` : ''}
    </header>`;
}

export function emptyState({ iconName = 'music', title, text, actionLabel, actionHref, headingLevel = 2 }) {
  const Tag = `h${headingLevel}`;
  return `
    <section class="empty-state">
      <div class="empty-icon" aria-hidden="true">${icon(iconName)}</div>
      <${Tag}>${title}</${Tag}>
      <p>${text}</p>
      ${actionLabel && actionHref ? `<a class="btn btn-primary" href="${actionHref}">${actionLabel}</a>` : ''}
    </section>`;
}

export function emptyRow(iconName, text) {
  return `<div class="empty-row">${icon(iconName)}<span>${text}</span></div>`;
}

/**
 * Action sheet menu (⋯) berbasis <dialog> top layer.
 * Selalu di atas mini-player/nav dan tidak terpotong overflow baris mana pun.
 * Di HP tampil sebagai lembar bawah; di desktop sebagai kartu di tengah.
 * items: [{ label, iconName?, danger?, disabled?, onClick? }]
 */
export function openActionSheet({ title = 'Menu', items = [] } = {}) {
  document.querySelector('.action-sheet.is-open')?.remove();

  const dialog = document.createElement('dialog');
  dialog.className = 'action-sheet is-open';
  dialog.setAttribute('aria-label', title);
  dialog.tabIndex = -1;
  dialog.innerHTML = `
    <div class="sheet-handle" aria-hidden="true"></div>
    <div class="sheet-head">
      <h2>${escapeHtml(title)}</h2>
      <button class="icon-btn sheet-close" type="button" data-sheet-close aria-label="Tutup menu" title="Tutup">
        <svg class="icon sheet-close-icon" aria-hidden="true"><use href="#i-plus"/></svg>
      </button>
    </div>
    <div class="sheet-items" role="menu">
      ${items.map((item, index) => `
        <button class="sheet-item${item.danger ? ' danger' : ''}" type="button" role="menuitem"
          data-sheet-index="${index}" ${item.disabled ? 'disabled' : ''}>
          ${item.iconName ? icon(item.iconName) : ''}<span>${escapeHtml(item.label)}</span>
        </button>`).join('')}
    </div>`;

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) { dialog.close(); return; }
    if (event.target.closest('[data-sheet-close]')) { dialog.close(); return; }
    const button = event.target.closest('[data-sheet-index]');
    if (!button || button.disabled) return;
    const item = items[Number(button.dataset.sheetIndex)];
    dialog.close();
    item?.onClick?.();
  });
  dialog.addEventListener('close', () => dialog.remove());

  document.body.appendChild(dialog);
  dialog.showModal();
  // Dialog native otomatis memfokuskan tombol pertama (ring kotak di HP).
  // Pindahkan fokus ke dialognya sendiri; pengguna keyboard tetap bisa Tab.
  dialog.focus({ preventScroll: true });
  return dialog;
}

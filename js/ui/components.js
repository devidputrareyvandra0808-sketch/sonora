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

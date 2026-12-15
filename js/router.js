/**
 * Hash router — dipilih agar aplikasi statis tetap jalan di GitHub Pages
 * (sub-path /sonora/) dan bisa dibuka offline setelah Service Worker aktif (Tahap 5).
 *
 * routes: { [routeKey]: { title, label, render(): string, mount?(root) } }
 */

function parseRouteKey() {
  const raw = window.location.hash.replace(/^#/, '');
  const key = raw.replace(/^\//, '').split('?')[0];
  return key === '' ? 'home' : key;
}

function renderNotFound(outlet) {
  outlet.innerHTML = `
    <section class="empty-state">
      <div class="empty-icon" aria-hidden="true">
        <svg class="icon"><use href="#i-library"/></svg>
      </div>
      <h1>Halaman tidak ditemukan</h1>
      <p>Alamat yang kamu buka tidak ada di SONORA.</p>
      <a class="btn btn-primary" href="#/home">Kembali ke Beranda</a>
    </section>`;
}

export function initRouter(routes, outlet) {
  const pageLabel = document.getElementById('currentPageLabel');
  let renderToken = 0;
  let currentRoute = null;

  async function render() {
    const token = ++renderToken;
    const key = parseRouteKey();
    let route = routes[key];
    let routeParam = null;
    if (!route && key.startsWith('playlist/')) {
      route = routes['playlist-detail'];
      routeParam = decodeURIComponent(key.slice('playlist/'.length));
    }

    document.body.dataset.route = key;
    document.querySelectorAll('[data-route]').forEach((link) => {
      const isActive = link.dataset.route === key
        || key.startsWith(`${link.dataset.route}/`)
        || (key.startsWith('playlist/') && link.dataset.route === 'playlists');
      link.classList.toggle('active', isActive);
      if (isActive) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    if (!route) {
      if (pageLabel) pageLabel.textContent = 'Tidak ditemukan';
      document.title = 'SONORA — Halaman tidak ditemukan';
      renderNotFound(outlet);
      return;
    }

    let content;
    try {
      content = await route.render(routeParam);
    } catch (error) {
      console.error(error);
      content = `
        <section class="empty-state">
          <div class="empty-icon" aria-hidden="true">
            <svg class="icon"><use href="#i-library"/></svg>
          </div>
          <h1>Gagal memuat halaman</h1>
          <p>Terjadi masalah saat membaca data lokal. Muat ulang halaman atau mulai ulang browser.</p>
          <button class="btn btn-primary" type="button" onclick="location.reload()">Muat Ulang</button>
        </section>`;
    }
    if (token !== renderToken) return; // navigasi berubah saat render berjalan

    try { currentRoute?.unmount?.(outlet); } catch { /* unmount tidak boleh memblokir navigasi */ }
    currentRoute = route;
    outlet.innerHTML = content;
    route.mount?.(outlet, routeParam);
    document.title = `SONORA — ${route.title}`;
    if (pageLabel) pageLabel.textContent = route.label;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  window.addEventListener('hashchange', render);
  // Dipicu setelah impor/hapus lagu agar halaman aktif langsung segar tanpa reload penuh.
  window.addEventListener('sonora:data-changed', () => { void render(); });
  void render();
  return { render };
}

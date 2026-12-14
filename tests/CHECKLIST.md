# SONORA — Checklist Pengujian per Tahap

## Tahap 1 — Fondasi (target saat ini)

- [ ] Dibuka via server statis lokal (`node tools/dev-server.mjs` → `http://127.0.0.1:8000/`) tanpa error di console.
- [ ] Keenam rute berfungsi: `#/home`, `#/library`, `#/playlists`, `#/now-playing`, `#/import`, `#/settings`.
- [ ] Refresh di rute mana pun tetap menampilkan halaman yang benar.
- [ ] Rute tidak dikenal menampilkan halaman "tidak ditemukan" dengan tombol kembali.
- [ ] Desktop: sidebar tampil; tablet kecil: sidebar ikon; HP: bottom navigation + mini-player mudah dijangkau.
- [ ] Tidak ada overflow horizontal di lebar 360px, 768px, dan desktop.
- [ ] Diuji di HP/emulasi 390px: bottom navigation 6 item terlihat semua, mini-player mudah dijangkau, target sentuh ≥ 44px.
- [ ] Empty state informatif di Beranda, Library, Playlist, Sedang Diputar, dan Impor.
- [ ] Toggle tema gelap/terang berfungsi dan tersimpan setelah reload (header & Pengaturan sinkron).
- [ ] Pilihan aksen copper/sage/terracotta berfungsi dan tersimpan.
- [ ] Indikator Online/Offline berubah saat koneksi dimatikan/dinyalakan (mode pesawat / DevTools).
- [ ] Mini-player saat kosong menampilkan status jujur dan kontrol nonaktif (bukan tombol hiasan).
- [ ] Tidak ada request jaringan eksternal (font/CDN/API) — semua aset lokal.
- [ ] Fokus keyboard terlihat dan target sentuh ≥ 44px.

## Tahap 2 — Penyimpanan & Impor (terverifikasi otomatis via Chrome/CDP)

- [x] Impor WAV valid → 1 track tersimpan di IndexedDB lengkap dengan Blob, judul dari nama file, durasi terbaca.
- [x] Library menampilkan lagu yang diimpor; Beranda menghitung total lagu dari data nyata.
- [x] Impor file yang sama dua kali → duplikat dilewati, jumlah lagu tetap 1.
- [x] File rusak (bukan audio) → tercatat gagal dengan alasan, tidak masuk koleksi.
- [x] Hapus lagu dari Library (dialog konfirmasi) → track & salinannya hilang, Library kembali kosong.
- [x] Pengaturan: tombol izin persisten, hapus cache aplikasi, dan hapus semua lagu tersedia dengan konfirmasi.
- [ ] Manual di HP: impor lagu MP3 asli dari penyimpanan HP, lalu hapus file aslinya dan pastikan salinannya tetap tampil di Library (pemutaran diuji di Tahap 3).

## Tahap 3 — Pemutar Musik (terverifikasi otomatis via Chrome/CDP)

- [x] Klik lagu di Library → mini-player & Now Playing menampilkan judul yang benar, ikon berubah ke pause, waktu berjalan.
- [x] Pause stabil (posisi tidak bergerak); play lagi melanjutkan pemutaran.
- [x] Seek ke 75% menerapkan posisi baru.
- [x] Next berpindah lagu dan mini-player tetap sinkron saat berpindah halaman.
- [x] Volume 25% tersimpan di pengaturan dan tetap 25% setelah reload.
- [x] Shuffle aktif (aria-pressed); repeat bersiklus off → all → one; repeat-one memutar ulang lagu yang sama.
- [x] Media Session (bila tersedia): metadata judul lagu terbaca, playbackState = playing.
- [x] Mode Kelola Library: hapus tersembunyi secara default, muncul saat Kelola aktif, tersembunyi lagi setelah Selesai.
- [x] Pengaturan: bagian Penyimpanan lanjutan tertutup secara default (hapus cache/semua lagu tidak langsung terlihat).
- [ ] Manual di HP fisik: putar lagu MP3 asli, kunci layar / pindah aplikasi, pastikan kontrol layar kunci & background playback bekerja sesuai browser.

## Tahap 4 — Playlist & Library (terverifikasi otomatis via Chrome/CDP)

- [x] Buat playlist dari Library (multi-select) dan dari halaman Playlist; nama dari menu ⋯ bisa diedit.
- [x] Tambah lagu yang sudah ada di playlist yang sama → dilewati (anti-dobel), jumlah tetap.
- [x] Urutkan lagu lewat menu ⋯ (Pindah ke Atas/Bawah) tersimpan di urutan playlist.
- [x] Keluarkan lagu dari playlist → lagu tetap ada di Library; hapus playlist → lagu tetap aman.
- [x] Favorit per lagu & kategori Favorit; playlist bawaan Favorites terisi.
- [x] Kategori Album: grup "Album tidak diketahui" tampil dan bisa dibuka; pencarian & pengurutan bekerja.
- [x] Edit metadata lagu tersimpan.

## Tahap 5 — PWA & Offline (terverifikasi otomatis via Chrome/CDP)

- [x] Manifest valid (nama, display standalone, ikon 192/512 + maskable).
- [x] Service Worker terdaftar, aktif, dan mengendalikan halaman; cache `sonora-v1` berisi 35 aset app-shell.
- [x] Jaringan diputus lalu halaman dimuat ulang → aplikasi tetap terbuka dari cache, indikator "Offline".
- [x] Library tetap tampil saat offline dan lagu dari IndexedDB berhasil diputar.
- [x] Hapus cache aplikasi dari Pengaturan menghapus cache `sonora-v1` tanpa menyentuh musik/playlist.
- [ ] Manual di HP fisik: instal SONORA ke layar utama (Android Chrome), buka dari ikon saat mode pesawat.

## Tahap 6 — Folder & Backup (terverifikasi otomatis via Chrome/CDP)

- [x] Backup Penuh terunduh sebagai `.zip` (manifest + audio + direktori ZIP terbaca), berisi 2 lagu test.
- [x] Kosongkan semua lagu lewat Pengaturan, lalu Pulihkan dari zip itu: 2 lagu kembali **dengan Blob audio**, playlist kembali menyatu (tidak dobel).
- [x] Backup Metadata `.json` berhasil dibuat dan statusnya melaporkan jumlah lagu/playlist.
- [x] Folder Music terdeteksi di Chrome (tombol Pilih Folder aktif); folder tes terpindai, lagu folder bisa diputar dari file aslinya.
- [x] Impor Salinan dari lagu folder membuat satu salinan permanen ber-Blob (anti-dobel berlaku).
- [ ] Manual di Chrome/Android fisik: pilih folder musik sungguhan, putar dari folder, cabut/pindah file, pastikan status "Tidak tersedia" dan izin ulang bekerja.

## Kriteria anti-dobel & penyimpanan — dicatat sekarang, diuji di Tahap 2/4

- [ ] File yang sama diimpor dua kali → impor kedua dilewati dengan pesan; hanya satu salinan audio tersimpan.
- [ ] Lagu yang sama ditambahkan dua kali ke satu playlist → dicegah (satu lagu maksimal sekali per playlist).
- [ ] Lagu yang sama masuk banyak playlist → hanya referensi ID; tidak ada salinan audio baru per playlist.
- [ ] Menghapus lagu dari playlist tidak menghapus audio koleksi.
- [ ] Artwork: thumbnail kecil dipakai bersama per album, bukan cover penuh per lagu.
- [ ] Estimasi penyimpanan (terpakai/kuota) tampil; impor gagal dengan pesan jelas saat kuota hampir penuh.
- [ ] Perkiraan ukuran: 300 lagu MP3 umum ≈ 1–2 GB (WAV/FLAC jauh lebih besar).

## Skenario wajib akhir (spec §13) — diuji pada tahap terkait

1. Buka SONORA saat online. *(Tahap 5)*
2. Impor beberapa lagu dari perangkat. *(Tahap 2)*
3. Pastikan lagu tersimpan di IndexedDB. *(Tahap 2)*
4. Buat playlist dan tambahkan lagu. *(Tahap 4)*
5. Tutup aplikasi. *(Tahap 4/5)*
6. Matikan koneksi internet. *(Tahap 5)*
7. Buka SONORA kembali. *(Tahap 5)*
8. Pastikan Library dan playlist tetap tampil. *(Tahap 5)*
9. Putar lagu yang sudah diimpor. *(Tahap 3/5)*
10. Hapus file musik asli dari folder Download. *(Tahap 2)*
11. Buka SONORA kembali dan pastikan salinan lagu masih dapat diputar. *(Tahap 2/3)*
12. Uji backup dan restore. *(Tahap 6)*
13. Uji kondisi penyimpanan hampir penuh. *(Tahap 2/6)*

# SONORA — Pemutar Musik Pribadi (Offline-First)

SONORA adalah pemutar musik pribadi yang berjalan 100% gratis: tanpa akun, tanpa server
berbayar, tanpa API berbayar. Koleksi musik pengguna disimpan **lokal** di IndexedDB
perangkat masing-masing. Tujuan hosting gratis (GitHub Pages) hanya mendistribusikan
file aplikasi — tidak pernah menyimpan musik pengguna.

## Status pengembangan

- **Tahap 1 — Fondasi (selesai):** struktur proyek, UI responsif, navigasi 6 halaman,
  tema gelap/terang + aksen, komponen dasar, empty state informatif.
- **Tahap 2 — Penyimpanan & Impor (selesai):** IndexedDB menyimpan salinan Blob audio,
  metadata lokal (ID3v2/ID3v1 + nama file), thumbnail artwork per album, pencegahan
  duplikasi impor, progres impor, daftar Library dengan pencarian/pengurutan dasar,
  hapus lagu per item, estimasi penyimpanan, izin persisten, dan hapus cache aplikasi
  di Pengaturan (cache aplikasi ≠ data musik).
- **Tahap 3 — Pemutar Musik (selesai):** playback dari Blob IndexedDB, queue dari
  Library/Beranda, play/pause, next/previous, shuffle, repeat off/all/one, seek,
  volume tersimpan, mini-player persisten, dan Media Session API bila didukung.
  Di Library, tombol hapus lagu hanya muncul dalam mode Kelola agar daftar tetap bersih.
- **Tahap 4 — Playlist & Library (selesai):** CRUD playlist (hapus lewat menu ⋯,
  lagu tidak ikut terhapus), tambah lagu anti-dobel per playlist, urutkan lagu,
  putar/acak playlist, playlist bawaan, favorit, kategori Library, grup Album/Artis,
  pencarian (termasuk nama playlist), multi-select, dan edit metadata.
- **Tahap 5 — PWA & Offline (selesai):** manifest + ikon 192/512, Service Worker
  cache-first (`sonora-v11`) untuk app-shell, tombol Instal SONORA bila browser
  menawarkan, dan indikator Online/Offline. Musik tetap di IndexedDB, bukan di cache.
- **Tahap 6 — Folder & Backup (selesai):** Folder Music via File System Access API
  (Chrome/Edge; browser lain memakai Import Music) dengan status ketersediaan file
  dan tombol impor salinan permanen; Backup Penuh `.zip` (audio + artwork +
  metadata + playlist, ditulis per-file tanpa memuat seluruh backup ke memori)
  dan Backup Metadata `.json`, lengkap dengan restore anti-dobel via fingerprint.
- **Tahap 7 — UI, Notifikasi & Deploy (selesai, v0.8.3):** deploy gratis ke GitHub
  Pages, notifikasi pemutaran sistem (Media Session) + toast dalam aplikasi,
  menu ⋯ sebagai action sheet (tidak lagi tertutup elemen lain), mini-player
  yang hilang saat kosong/double tombol play dihapus, navigasi bawah 5 item,
  dan mode Kelola Library yang ringkas (satu menu ⋯ per lagu, checkbox custom,
  bar aksi sticky). Dilengkapi antrean (Up Next) + sleep timer di halaman Sedang
  Diputar, pratinjau isi backup sebelum dipulihkan, dan update Service Worker
  otomatis (halaman reload sekali ke versi baru, aset kode network-first).
  Ditambah Putar Selanjutnya/Tambah ke Antrean dari menu lagu, tombol Putar
  Semua/Acak di Beranda & Library, serta pengingat backup terakhir di Beranda
  dan Pengaturan. Panel Lirik di halaman Sedang Diputar membaca lirik USLT
  bawaan file (termasuk parse malas untuk lagu lama) dan mendukung isi manual
  format LRC tersinkron; lirik ikut tercakup backup penuh/metadata. Impor
  massal sekarang juga mendukung pilih folder, impor dari ZIP (STORE/DEFLATE),
  dan drag-and-drop file/folder/ZIP di halaman Impor.

Rencana tahap lengkap: lihat `tests/CHECKLIST.md`.

## Menjalankan secara lokal

Tidak perlu install apa pun. Buka terminal di folder ini lalu jalankan server statis:

```powershell
node tools/dev-server.mjs
```

Lalu buka <http://127.0.0.1:8000/>. (Server bawaan Node — tanpa install apa pun.
Bila Python terpasang, `python -m http.server 8000 --bind 127.0.0.1` juga bisa.)

> Catatan: buka lewat `http://localhost`, **bukan** dobel-klik `index.html` (`file://`).
> Service Worker dan penyimpanan browser membutuhkan origin yang aman (localhost/HTTPS).
> Navigasi memakai hash (`#/home`, `#/library`, …) sehingga aman di GitHub Pages sub-path.

## Deploy (GitHub Pages — sudah live)

1. Buat akun GitHub dan repository publik bernama `sonora` (kode saja — tanpa musik).
2. Push seluruh isi folder ini ke repository tersebut.
3. Aktifkan **Settings → Pages → Deploy from a branch (`main` / root)**, atau pakai
   GitHub Actions bila diinginkan.
4. Aplikasi terbit di `https://<username>.github.io/sonora/`.

Tidak perlu memberikan password/token GitHub kepada siapa pun di chat — login cukup
dilakukan di browser/`git` pada komputermu sendiri. Folder ini juga aman disalin ke
flashdisk sebagai backup; cukup ekstrak ke folder internal sebelum dijalankan/disajikan.

## Batasan yang jujur

- Kapasitas penyimpanan mengikuti ruang kosong perangkat dan kuota yang diberikan browser.
- **Istilahnya "impor", bukan upload.** Musik tidak dikirim ke GitHub/internet. Saat
  diimpor, SONORA menyalin file ke penyimpanan internal aplikasi (IndexedDB) di
  perangkat yang sama — karena itu salinannya tetap bisa diputar setelah file asli
  dihapus. Selama proses impor, sesaat kedua salinan ada, jadi perlu ruang kosong
  kira-kira sebesar file yang diimpor.
- **Soal hemat memori:** mengimpor lalu menghapus file asli membuat total ruang
  terpakai kira-kira tetap (salinan di aplikasi menggantikan file asli) — manfaatnya
  koleksi rapi dan terpusat. Jika tujuan utamanya membebaskan memori internal HP,
  simpan file di flashdisk/microSD/OTG dan putar lewat mode Folder Music tanpa
  menyalin, atau backup ke flashdisk/PC lalu kosongkan salinan di aplikasi.
- **Anti-dobel (wajib di Tahap 2 & 4):** impor mencegah file yang sama masuk dua kali
  (fingerprint ukuran+durasi+metadata). Playlist hanya menyimpan daftar ID lagu
  terurut — bukan salinan audio — jadi lagu yang sama boleh ada di banyak playlist
  tanpa menggandakan file, dan lagu yang sama tidak bisa dua kali di dalam satu
  playlist. Artwork disimpan sebagai thumbnail kecil yang dipakai bersama per album,
  bukan cover penuh per lagu.
- **Perkiraan ukuran lagu:** MP3 128 kbps ≈ 3,5 MB/lagu, 256 kbps ≈ 6,5 MB/lagu,
  320 kbps ≈ 8,5 MB/lagu (lagu ±3,5 menit). Jadi 300 lagu MP3 umum kira-kira
  1–2 GB; WAV/FLAC bisa 20–40 MB/lagu sehingga ratusan lagu dapat mencapai 6–12 GB.
  Kuota aktual mengikuti ruang kosong perangkat dan kebijakan browser.
- Menghapus data situs/browser atau mencopot aplikasi dapat menghapus koleksi lokal;
  karena itu fitur backup/restore dibuat di tahap akhir.
- Format audio yang bisa diputar mengikuti browser/perangkat (minimal MP3 & WAV).

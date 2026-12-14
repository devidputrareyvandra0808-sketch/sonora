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
  cache-first untuk app-shell, tombol Instal SONORA bila browser
  menawarkan, dan indikator Online/Offline. Musik tetap di IndexedDB, bukan di cache.
- **Tahap 6 — Folder Music & Backup/Restore (selesai):** putar langsung dari folder
  (termasuk subfolder) tanpa menyalin bila browser mendukung File System Access API
  (Chrome/Edge) — handle folder disimpan persisten di IndexedDB, lagu bertanda
  "Folder" di Library; dan backup seluruh koleksi ke satu file `.sonora`
  (metadata + playlist + favorit + statistik + audio + artwork + pengaturan),
  restore mengganti seluruh koleksi setelah validasi penuh file backup.
- Tahap 7 berikutnya: deploy gratis ke GitHub Pages.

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

## Deploy (Tahap 7, belum sekarang)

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
  simpan file di flashdisk/microSD/OTG dan putar lewat Folder Music tanpa menyalin
  (butuh Chrome/Edge; file harus tetap di tempatnya dan perangkat/foldernya
  terhubung saat diputar — bila file hilang/pindah, SONORA menampilkan pesan jujur
  dan lagu tidak dihitung terputar), atau backup ke flashdisk/PC lalu kosongkan
  salinan di aplikasi.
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
  karena itu buat backup berkala: Pengaturan → **Buat Backup** menghasilkan satu file
  `.sonora` (± ukuran koleksi). **Pulihkan Backup** mengganti seluruh koleksi sekarang
  setelah file divalidasi penuh (file rusak/terpotong ditolak tanpa mengubah data).
  File `.sonora` berisi musikmu — simpan di luar folder aplikasi (mis. folder
  `backup\` di flashdisk); jangan diunggah ke GitHub/internet dan jangan ikut
  ter-deploy. Lagu Folder Music yang file-nya sedang tidak ditemukan dilewati saat
  backup dan dilaporkan; hasil restore selalu menjadi salinan tersimpan.
- Format audio yang bisa diputar mengikuti browser/perangkat (minimal MP3 & WAV).

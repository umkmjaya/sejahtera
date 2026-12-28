# Studio Instrumen

Web untuk membuat video musik instrumen 1–6 jam: 6 slot lagu (minimal 1), 1 video latar
7–15 detik yang di-loop lembut, render di Railway, semua media di Google Drive.

## 1. Siapkan Google Drive (sekali saja)

1. Buka https://console.cloud.google.com, buat project baru.
2. **APIs & Services > Library**: aktifkan **Google Drive API**.
3. **OAuth consent screen**: pilih External, isi nama aplikasi dan email, tambahkan scope
   `.../auth/drive.file`, lalu **Publish app** (status *In production*).
   Jika tetap *Testing*, refresh token kedaluwarsa setelah 7 hari.
4. **Credentials > Create credentials > OAuth client ID > Web application**.
   Di *Authorized redirect URIs* isi `https://DOMAIN-RAILWAY-ANDA/oauth/callback`
   (domain didapat di langkah 2; boleh ditambahkan belakangan).
5. Catat Client ID dan Client Secret.

## 2. Deploy ke Railway

1. Kode ada di repository GitHub ini.
2. Railway: **New Project > Deploy from GitHub repo**. Dockerfile terbaca otomatis.
3. **Settings > Networking > Generate Domain**.
4. Di tab **Variables** isi:

| Variabel | Isi |
|---|---|
| `APP_PASSWORD` | kata sandi untuk masuk web (buat yang panjang) |
| `SECRET_KEY` | teks acak panjang |
| `GOOGLE_CLIENT_ID` | dari langkah 1 |
| `GOOGLE_CLIENT_SECRET` | dari langkah 1 |
| `GOOGLE_REFRESH_TOKEN` | diisi di langkah 3 |
| `SUPABASE_URL` | `https://lfuffbzgzpfrtpuurfqv.supabase.co` |
| `SUPABASE_SECRET_KEY` | Supabase > Project Settings > API Keys > **Secret key**. Rahasia, jangan ditaruh di GitHub |

## 3. Hubungkan Drive

Buka `https://DOMAIN-ANDA/setup/google`, masuk, izinkan akses, salin token yang muncul
ke `GOOGLE_REFRESH_TOKEN`, lalu deploy ulang. Selesai.

Status dan riwayat render disimpan di tabel `render_jobs` Supabase
(skema di `supabase/migrations`). Media tetap di Google Drive.

## Hal yang perlu diketahui

- **Paket Railway.** Free/Trial hanya punya disk sementara 1 GB, tidak cukup untuk video
  panjang. Pakai **Hobby** atau di atasnya.
- **Ukuran video** (720p, pengaturan bawaan), maksimal kira-kira 0,63 GB per jam
  (6 jam ±3,8 GB). Google Drive gratis hanya 15 GB, dipakai bersama Gmail dan Foto.
- **Upload** harus selesai dalam 5 menit (batas Railway). Pakai MP3 bila internet lambat.
- Pengaturan opsional: `VIDEO_WIDTH`, `VIDEO_HEIGHT` (1920 dan 1080 untuk Full HD),
  `VIDEO_KBPS` (bawaan 1200; naikkan ke 2500 untuk 1080p), `MAX_UPLOAD_MB` (500).
- Aplikasi hanya bisa melihat file yang ia buat sendiri di Drive Anda.
- Video latar tidak dipakai suaranya. Bagian tepi dipotong bila rasionya bukan 16:9.
- Jika server restart saat render, pekerjaan diulang otomatis.

## Coba di komputer sendiri (butuh Python dan FFmpeg)

    pip install -r requirements.txt
    STORAGE=local APP_PASSWORD=rahasia flask --app app:create_app run

## Dasbor (Cloudflare Pages)

Folder `dashboard/`, tanpa proses build. Login memakai akun Supabase Auth yang
terdaftar di tabel `app_admins`.

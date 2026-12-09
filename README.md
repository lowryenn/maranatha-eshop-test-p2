# Maranatha — Toko Online Sederhana

[![CI](https://github.com/lowryenn/maranatha-eshop-test-p2/actions/workflows/ci.yml/badge.svg)](https://github.com/lowryenn/maranatha-eshop-test-p2/actions/workflows/ci.yml)

Toko online contoh untuk belajar full-stack development:

- **Backend**: Hono (API) + MySQL via Drizzle ORM — port `8787`
- **Frontend**: SvelteKit — port `5173` (dev)
- **Pembayaran**: transfer bank **manual** — checkout → order menunggu (`pending`) → admin approve (`paid`) atau cancel

## Prasyarat

1. **[Bun](https://bun.sh)** ≥ 1.1 — runtime + package manager (menggantikan Node + npm)
   ```bash
   curl -fsSL https://bun.sh/install | bash
   ```
2. **Docker** — hanya untuk menjalankan MySQL. (Tidak perlu instal MySQL langsung.)

## Cara Menjalankan (5 langkah)

```bash
# 1. Nyalakan database MySQL di Docker
docker compose up -d mysql

# 2. Salin file environment
cp .env.example .env

# 3. Install semua dependensi
bun install

# 4. Buat tabel + isi data contoh
bun run db:migrate
bun run db:seed

# 5. Jalankan aplikasi
bun run dev
```

Buka **http://localhost:5173** di browser. Selesai!

> Kalau `bun run dev` dihentikan lalu dijalankan lagi, langkah 4 tidak perlu diulang.

## Akun untuk Mencoba

| Akun | Alamat | Password |
|---|---|---|
| Admin | http://localhost:5173/admin | `admin123` (dari `ADMIN_PASSWORD` di `.env`) |
| Pembeli demo | login di web | email `demo@maranatha.dev` / `demo1234` |

## Alur Belanja

1. Pilih produk → masukkan keranjang → checkout
2. Order dibuat dengan status **`pending`** + muncul instruksi transfer di halaman `/order/:kode`
3. Admin buka `/admin` → **approve** → status jadi `paid` (stok produk dikurangi)
   atau **cancel** → status jadi `cancelled`

> Catatan: total harga **selalu dihitung di server** — angka dari browser tidak dipercaya.

## Struktur Proyek

```
apps/api         API Hono: products, orders, auth admin & member, upload gambar (S3/MinIO)
apps/web         SvelteKit: storefront, cart (localStorage), halaman admin
packages/shared  Tipe & skema zod yang dipakai keduanya
scripts/smoke.sh Uji E2E cepat: buat order → admin approve → status paid
docs/            Spesifikasi desain & rencana implementasi
```

Panduan detail untuk kontributor ada di [AGENTS.md](AGENTS.md).
Daftar tugas latihan (testing & CI/CD) ada di [TASK_FOR_YOU.md](TASK_FOR_YOU.md).
Panduan peta test, cara menjalankan, dan menulis test ada di [docs/testing.md](docs/testing.md).

## Menjalankan Test API

Test butuh database MySQL kedua (port `3308`), sudah disiapkan di docker-compose:

```bash
docker compose up -d mysql-test
cd apps/api && bun test
```

## Deploy dengan Docker (opsional)

```bash
docker compose --profile deploy build
docker compose --profile deploy up -d   # web di :3002, api di :8788
```

`migrate-seed` otomatis berjalan sekali saat start. Untuk fitur upload gambar:
`docker compose --profile dev up -d minio minio-init`

Pada push ke branch `main`, GitHub Actions (`.github/workflows/ci.yml`) otomatis membangun dan mem-push image `apps/api/Dockerfile` (`ghcr.io/lowryenn/maranatha-eshop-test-p2-api`) dan `apps/web/Dockerfile` (`ghcr.io/lowryenn/maranatha-eshop-test-p2-web`) dengan tag `sha` dan `latest` setelah seluruh test lulus. Untuk deploy manual di server, tarik/build image terbaru lalu jalankan `docker compose --profile deploy up -d`.

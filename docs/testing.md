# Panduan Testing

Panduan ini menjelaskan test yang sudah tersedia, cara menjalankannya, dan pola untuk menambah test. Kondisi saat ini mencakup integration test API dengan MySQL nyata. Unit test API dan test Playwright web belum tersedia.

## Peta Test

Semua file test yang ada berada di `apps/api/tests/` dan menggunakan `bun:test`. Request HTTP dibuat in-process melalui `app.request()`; kebutuhan eksternal utamanya adalah MySQL test di `localhost:3308`.

| File | Yang diuji | Jenis | Kebutuhan |
|---|---|---|---|
| `apps/api/tests/db.test.ts` | Seed produk dan member demo, seed idempoten, keunikan kode order, dan verifikasi password member demo | Integration | MySQL :3308 |
| `apps/api/tests/products.test.ts` | Daftar produk aktif, detail produk, produk tidak dikenal/nonaktif, dan health check | Integration | MySQL :3308 |
| `apps/api/tests/orders.test.ts` | Pembuatan order, perhitungan total server, snapshot item, order member, produk tidak tersedia, stok, validasi, dan lookup kode order | Integration | MySQL :3308 |
| `apps/api/tests/admin-auth.test.ts` | Login/logout admin, cookie sesi, dan akses endpoint terlindungi | Integration | MySQL :3308 |
| `apps/api/tests/admin-orders.test.ts` | Otorisasi, approve/cancel order, perubahan stok dan status, serta filter daftar order | Integration | MySQL :3308 |
| `apps/api/tests/admin-products.test.ts` | Otorisasi, tambah/ubah produk, daftar admin/publik, serta presign upload dan validasi content-type | Integration | MySQL :3308 |
| `apps/api/tests/member-auth.test.ts` | Registrasi, email duplikat, login, sesi member, dan logout | Integration | MySQL :3308 |

`apps/api/tests/setup.ts` adalah helper setup database, bukan file test. Belum ada file di `apps/api/tests/unit/` maupun `apps/web/e2e/`, sehingga saat ini belum ada unit test atau E2E Playwright yang dapat dijalankan.

## Cara Menjalankan

### Integration test API

Prasyarat: Bun versi minimal 1.1, Docker, dependensi terpasang, serta port `3308` tersedia.

Dari root repository:

```sh
bun install
docker compose up -d mysql-test
```

Lalu jalankan suite dari direktori API:

```sh
cd apps/api
bun test
```

Untuk menjalankan satu file, tetap dari `apps/api`:

```sh
bun test tests/orders.test.ts
```

Test menggunakan database `maranatha_test` di `localhost:3308` dengan kredensial lokal `root:root`. URL test saat ini ditetapkan langsung sebagai `mysql://root:root@localhost:3308/maranatha_test` di `apps/api/tests/setup.ts`; variabel `DATABASE_URL_TEST` **belum dibaca/didukung** oleh setup tersebut. Jangan arahkan test ke database development atau production. Setup test mengatur `DATABASE_URL` ke URL test sebelum menjalankan migrasi.

Jalankan test dari `apps/api` karena migrasi mencari direktori `./drizzle` relatif terhadap working directory. Script test di root tidak mengubah working directory ke `apps/api`.

### Unit test API

Belum ada unit test saat ini. Setelah file unit ditambahkan di `apps/api/tests/unit/`, jalankan satu file dari `apps/api`, misalnya:

```sh
bun test tests/unit/order-code.test.ts
```

Unit test untuk fungsi murni tidak seharusnya memerlukan MySQL atau jaringan. Untuk memastikan seluruh suite unit dan integration berjalan bersama, gunakan `bun test` dari `apps/api`.

### E2E Playwright web

Playwright belum dikonfigurasi dan belum ada direktori `apps/web/e2e/` di repository saat ini. Setelah tugas E2E menambahkan dependensi, konfigurasi, dan test, install browser (sekali per mesin) dari root:

```sh
bunx playwright install
```

Kemudian jalankan test dari `apps/web`:

```sh
cd apps/web
bunx playwright test
```

E2E memerlukan aplikasi web, API, dan database yang sudah dimigrasi serta di-seed. Ikuti konfigurasi `webServer`/base URL yang akan ditambahkan bersama Playwright; perintah di atas belum dapat dijalankan sampai setup tersebut tersedia.

### Pemeriksaan web

Untuk pemeriksaan Svelte (`svelte-check`), jalankan dari root:

```sh
bun run check --filter web
```

## Cara Menulis Test Baru

### Integration test API

Tambahkan file `*.test.ts` di `apps/api/tests/`, dikelompokkan berdasarkan fitur. Ikuti pola file yang ada, terutama `apps/api/tests/admin-auth.test.ts`:

1. Import `beforeAll`, `afterAll`, `describe`, `test`, dan `expect` dari `bun:test`.
2. Pada `beforeAll`, panggil `setupTestDb()` lalu ambil pool dengan `getTestPool()`; pada `afterAll`, panggil `teardownTestDb()`.
3. Buat app memakai `buildApp({ pool, env })` atau `buildApp({ pool, env, uploads })` bila menguji upload.
4. Panggil endpoint dengan `app.request(path, init)` dan assert status serta JSON response.
5. Untuk test yang mengubah data, panggil `resetToSeed()` sebelum aksi agar kondisi database terisolasi.

Contoh test baca endpoint yang bisa dijadikan template di dalam file `apps/api/tests/*.test.ts`:

```ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import { buildApp } from "../src/app";
import type { Env } from "../src/env";
import { getTestPool, setupTestDb, teardownTestDb } from "./setup";

let pool: ReturnType<typeof getTestPool>;

const env: Env = {
  adminPassword: "secret-admin",
  adminSessionSecret: "test-secret",
  shippingFlatFee: 15000,
  bankName: "BCA",
  bankAccountNumber: "1234567890",
  bankAccountHolder: "PT Test",
  s3Bucket: "maranatha",
  s3Region: "us-east-1",
  s3PublicBaseUrl: "http://localhost:9000/maranatha",
  awsAccessKeyId: "test",
  awsSecretAccessKey: "test",
};

beforeAll(async () => {
  await setupTestDb();
  pool = getTestPool();
});

afterAll(async () => {
  await teardownTestDb();
});

test("daftar produk mengembalikan 200", async () => {
  const app = buildApp({ pool, env });
  const response = await app.request("/api/products");

  expect(response.status).toBe(200);
  expect(await response.json()).toBeArray();
});
```

Di test yang membutuhkan autentikasi, buat cookie dari helper token, bukan melakukan login tambahan. Contoh admin dari `admin-auth.test.ts`:

```ts
const cookie = `${ADMIN_COOKIE}=${adminToken(env.adminSessionSecret)}`;
const response = await app.request("/api/admin/me", {
  headers: { cookie },
});

expect(response.status).toBe(200);
```

Untuk sesi member, gunakan pola yang sama dengan `memberToken(env.adminSessionSecret, memberId)` dan `MEMBER_COOKIE` dari `apps/api/src/lib/member-session.ts`. Nilai `Env` test dibuat sebagai object lokal; route tidak perlu membaca env proses.

Assert kontrak error dengan status dan body yang sesuai, bukan hanya memeriksa bahwa request gagal:

```ts
expect(response.status).toBe(400);
expect(await response.json()).toEqual({ error: "VALIDATION" });
```

Untuk `OUT_OF_STOCK` saat membuat order, body juga memuat daftar stok:

```ts
expect(response.status).toBe(409);
expect(await response.json()).toEqual({
  error: "OUT_OF_STOCK",
  items: [{ productId, available }],
});
```

### Unit test API

Letakkan satu file per modul di `apps/api/tests/unit/`, dengan nama seperti `order-code.test.ts`. Uji fungsi/library tanpa database dan jaringan. Jangan import `apps/api/src/index.ts`, karena entry point membaca environment dan memulai koneksi aplikasi.

### Test Playwright

Setelah setup Playwright tersedia, letakkan skenario browser di `apps/web/e2e/` dengan ekstensi `*.spec.ts`. Gunakan pola Playwright seperti berikut sebagai titik awal; saat ini belum ada contoh E2E di repository:

```ts
import { expect, test } from "@playwright/test";

test("halaman utama menampilkan produk", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading")).toBeVisible();
});
```

Fokus pada aksi dan hasil yang terlihat oleh pengguna. Jangan menguji detail implementasi internal komponen.

## Konvensi Penamaan dan Struktur

| Jenis | Lokasi | Pola nama |
|---|---|---|
| Unit API | `apps/api/tests/unit/` | `*.test.ts`, umumnya satu file per modul |
| Integration API | `apps/api/tests/` | `*.test.ts`, dikelompokkan per fitur/route |
| E2E web | `apps/web/e2e/` | `*.spec.ts`, dikelompokkan per alur pengguna |

Gunakan nama test yang menjelaskan kondisi dan hasil yang diharapkan. Integration API mengikuti pola `buildApp()` + `app.request()` yang sudah dipakai; jangan membuat pola setup database kedua.

## Kontrak Error API

Error API umumnya berupa JSON `{ "error": "KODE" }`; assert kode dan status yang relevan. Kode berikut berasal dari implementasi route saat ini:

| Kode | Status | Kondisi umum |
|---|---:|---|
| `VALIDATION` | 400 | Body atau data produk tidak valid |
| `PRODUCT_UNAVAILABLE` | 400 | Produk order tidak ditemukan atau tidak aktif |
| `INVALID_CONTENT_TYPE` | 400 | Content-type upload tidak diizinkan |
| `WRONG_PASSWORD` | 401 | Password admin salah |
| `WRONG_CREDENTIALS` | 401 | Email/password member salah |
| `UNAUTHORIZED` | 401 | Sesi tidak valid atau tidak ada pada endpoint terlindungi |
| `EMAIL_TAKEN` | 409 | Email member sudah digunakan |
| `OUT_OF_STOCK` | 409 | Stok tidak cukup; saat pembuatan order response juga memuat `items` |
| `INVALID_STATE` | 409 | Transisi status order tidak diizinkan |
| `NOT_FOUND` | 404 | Resource tidak ditemukan |
| `INTERNAL` | 500 | Kegagalan internal pada pembuatan order |

Tidak semua response 404 memakai kode `NOT_FOUND` (contohnya lookup order dengan kode yang tidak ada saat ini hanya diuji berdasarkan status). Periksa route yang diuji sebelum menetapkan assertion body.

## Pemecahan Masalah Umum

| Gejala | Kemungkinan penyebab | Tindakan |
|---|---|---|
| `ER_ACCESS_DENIED` / koneksi ditolak | MySQL belum siap, kredensial/port tidak cocok, atau container berhenti | Pastikan `mysql-test` berjalan dan siap; konfigurasi repo memakai `root:root` pada host port `3308` |
| Port `3308` bentrok | Port sedang digunakan proses lain | Hentikan proses/container yang memakai port tersebut sebelum menjalankan service test |
| Migrasi tidak ditemukan | Test dijalankan dari root repository | Jalankan `cd apps/api` lalu `bun test` |
| Data test saling memengaruhi | Test berbagi database | Panggil `resetToSeed()` sebelum test yang mengubah data dan jangan jalankan test mutatif secara paralel terhadap DB yang sama |
| Browser Playwright tidak ditemukan | Browser belum di-install | Setelah setup Playwright ditambahkan, jalankan `bunx playwright install` |

Hindari memakai database development pada port `3306` untuk test: setup akan menghapus dan mengisi ulang tabel database test saat `resetToSeed()` dipanggil.
## 1. Peta test

Semua test di bawah ini adalah **integration test**: memanggil API lewat `app.request(...)` ke MySQL nyata di port 3308.

| File | Jumlah test | Yang diuji | Jenis | Butuh |
|---|---|---|---|---|
| `apps/api/tests/db.test.ts` | 4 | Skema dan seed (8 produk aktif), seed idempoten, `orders.code` unik, member demo | Integration | MySQL :3308 |
| `apps/api/tests/products.test.ts` | 5 | `GET /api/products` (hanya aktif), `GET /api/products/:id` (detail, 404 id tak dikenal, 404 produk nonaktif), `GET /health` | Integration | MySQL :3308 |
| `apps/api/tests/orders.test.ts` | 7 | `POST /api/orders`: total dihitung server, order member, produk tak tersedia, stok kurang, validasi body; `GET /api/orders/:code` 404 | Integration | MySQL :3308 |
| `apps/api/tests/admin-auth.test.ts` | 6 | Login/logout admin, cookie HttpOnly SameSite, endpoint terlindungi 401 tanpa cookie, token secret lain ditolak | Integration | MySQL :3308 |
| `apps/api/tests/admin-orders.test.ts` | 8 | Guard auth, approve (stok berkurang, approve ulang 409, stok kurang 409), cancel, daftar order dengan filter status | Integration | MySQL :3308 |
| `apps/api/tests/admin-products.test.ts` | 6 | Guard auth, create/patch produk, presign upload (tolak content-type, URL dan policy) | Integration | MySQL :3308 |
| `apps/api/tests/member-auth.test.ts` | 6 | Register (auto-login, email kembar), login benar/salah, `/me`, logout | Integration | MySQL :3308 |

Siap, ini versi Markdown tinggal copy-paste ke VS Code.

markdown

```markdown


### 2. `docs/testing.md` — Cara Menulis Test Baru

```markdown
## Cara Menulis Test Baru

### Integration Test API

Integration test menggunakan `buildApp()` untuk membuat aplikasi dengan database testing.

Langkah-langkah:
1. Import fungsi dan modul yang dibutuhkan.
2. Gunakan `setupTestDb()` untuk menyiapkan database.
3. Gunakan `resetToSeed()` untuk mengembalikan database ke kondisi awal.
4. Buat aplikasi menggunakan `buildApp({ pool, env, uploads })`.
5. Jalankan request menggunakan `app.request()`.
6. Periksa hasil menggunakan `expect()`.

Contoh:

```typescript
const app = buildApp({
  pool,
  env,
  uploads
});

const response = await app.request("/api/products");

expect(response.status).toBe(200);


### 3. `docs/testing.md` — Konvensi Penamaan dan Struktur

```markdown
## Konvensi Penamaan dan Struktur

| Jenis Test | Lokasi | Format File |
|---|---|---|
| Unit Test | `apps/api/tests/unit/` | `*.test.ts` |
| Integration Test | `apps/api/tests/` | `*.test.ts` |
| E2E Test | `apps/web/e2e/` | `*.spec.ts` |

### Aturan Penamaan

1. Gunakan nama file sesuai modul atau fitur yang diuji.
2. Unit test dibuat berdasarkan modul.
3. Integration test dikelompokkan berdasarkan fitur API.
4. E2E test dikelompokkan berdasarkan skenario pengguna.
5. Gunakan `.test.ts` untuk unit dan integration test.
6. Gunakan `.spec.ts` untuk E2E Playwright.

## Pemecahan Masalah Umum

| Error | Penyebab | Solusi |
|---|---|---|
| `ER_ACCESS_DENIED` | Username atau password database salah | Periksa konfigurasi `DATABASE_URL_TEST` |
| Database connection refused | MySQL belum berjalan | Jalankan Docker Compose |
| Port 3308 already in use | Port sedang digunakan | Periksa proses yang menggunakan port 3308 |
| Migration not found | Perintah dijalankan dari direktori yang salah | Jalankan dari folder `apps/api` |
| Test flaky | Kondisi test tidak konsisten | Gunakan `resetToSeed()` |
| Playwright browser not found | Browser belum terinstall | Jalankan `bunx playwright install` |

### Tips

- Pastikan database aktif sebelum integration test.
- Periksa konfigurasi environment.
- Pastikan migration sudah dijalankan.
- Hindari ketergantungan antar-test.

## 5. Kontrak Error API

Semua error API berbentuk `{ "error": "CODE" }` dengan kode huruf besar.

### Pemetaan Error

| File | Kode Error | Status | Kondisi |
|---|---|---|---|
| `admin-auth.ts` | `WRONG_PASSWORD` | 401 | Password admin salah |
| `admin-orders.ts` | `NOT_FOUND` | 404 | Order tidak ditemukan |
| `admin-orders.ts` | `INVALID_STATE` | 409 | Approve/cancel order yang statusnya bukan `pending` |
| `admin-orders.ts` | `OUT_OF_STOCK` | 409 | Stok kurang saat approve order |
| `admin-products.ts` | `VALIDATION` | 400 | Data produk tidak valid |
| `admin-products.ts` | `NOT_FOUND` | 404 | Produk tidak ditemukan |
| `admin-products.ts` | `INVALID_CONTENT_TYPE` | 400 | Tipe file upload selain jpeg/png/webp |
| `member-auth.ts` | `VALIDATION` | 400 | Body register/login tidak valid |
| `member-auth.ts` | `EMAIL_TAKEN` | 409 | Email sudah terdaftar |
| `member-auth.ts` | `WRONG_CREDENTIALS` | 401 | Email/password member salah |
| `member-auth.ts` | `UNAUTHORIZED` | 401 | Tidak memiliki sesi valid |
| `orders.ts` | `VALIDATION` | 400 | Body order tidak valid |
| `orders.ts` | `PRODUCT_UNAVAILABLE` | 400 | Produk tidak ditemukan atau nonaktif |
| `orders.ts` | `OUT_OF_STOCK` | 409 | Qty melebihi stok saat membuat order |
| `orders.ts` | `INTERNAL` | 500 | Internal server error |
| `orders.ts` | `NOT_FOUND` | 404 | Order tidak ditemukan |
| `products.ts` | `NOT_FOUND` | 404 | Produk tidak ditemukan |

### Format Assertion pada Test

Di test, assert **status dan body persis**:

\`\`\`ts
expect(res.status).toBe(400);
expect(await res.json()).toEqual({ error: "VALIDATION" });
\`\`\`

### Contoh Error OUT_OF_STOCK

Saat membuat order, response menyertakan informasi stok:

\`\`\`ts
expect(res.status).toBe(409);
expect(await res.json()).toEqual({
  error: "OUT_OF_STOCK",
  items: [{ productId, available }],
});
\`\`\`

### Catatan

- `INTERNAL` ditemukan pada implementasi `orders.ts`, tetapi belum tercantum dalam daftar kontrak awal.
- `UNAUTHORIZED` untuk endpoint admin perlu diverifikasi pada middleware atau handler autentikasi.
- Pastikan seluruh response error sesuai dengan status HTTP dan struktur body yang ditentukan.
```
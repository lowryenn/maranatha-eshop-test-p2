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
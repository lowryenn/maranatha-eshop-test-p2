import { test, expect } from "@playwright/test";

test("home dan halaman produk menampilkan kartu produk (SSR)", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Maranatha", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Produk Terbaru" })).toBeVisible();

  const homeCards = page.locator('a[href^="/products/"]');
  await expect(homeCards.first()).toBeVisible();
  expect(await homeCards.count()).toBeGreaterThan(0);

  await page.getByRole("link", { name: "Produk", exact: true }).click();
  await page.waitForURL("/products");

  await expect(page.getByRole("heading", { name: "Semua Produk" })).toBeVisible();
  const productCards = page.locator('a[href^="/products/"]');
  await expect(productCards.first()).toBeVisible();
  expect(await productCards.count()).toBeGreaterThanOrEqual(4);
});

test("tambah ke cart menambah badge dan qty tersimpan setelah reload", async ({ page }) => {
  await page.goto("/products");
  await expect(page.locator("header").getByRole("link", { name: "Login" })).toBeVisible();
  await page.locator('a[href^="/products/"]').first().click();
  await page.waitForURL(/\/products\/\d+/);

  await expect(page.getByRole("button", { name: "Tambah ke Cart" })).toBeVisible();
  await page.getByLabel("Jumlah").fill("2");
  await page.getByRole("button", { name: "Tambah ke Cart" }).click();

  await expect(page.getByTestId("cart-badge")).toHaveText("2");

  await page.reload();
  await expect(page.getByTestId("cart-badge")).toHaveText("2");

  await page.getByRole("link", { name: /Cart/ }).click();
  await page.waitForURL("/cart");
  await expect(page.locator('input[type="number"]').first()).toHaveValue("2");
});

test.describe.serial("checkout order dan approval admin", () => {
  let orderCode = "";

  test("checkout order redirect ke /order/:code dengan status pending dan instruksi transfer", async ({
    page,
  }) => {
    await page.goto("/products");
    await expect(page.locator("header").getByRole("link", { name: "Login" })).toBeVisible();
    await page.locator('a[href^="/products/"]').first().click();
    await page.waitForURL(/\/products\/\d+/);
    await page.getByRole("button", { name: "Tambah ke Cart" }).click();
    await expect(page.getByTestId("cart-badge")).toHaveText("1");

    await page.getByRole("link", { name: /Cart/ }).click();
    await page.waitForURL("/cart");
    await page.getByRole("link", { name: "Lanjut ke Checkout" }).click();
    await page.waitForURL("/checkout");

    await page.getByLabel("Nama").fill("Budi E2E");
    await page.getByLabel("Email").fill("budi.e2e@example.com");
    await page.getByLabel("Telepon").fill("081234567890");
    await page.getByLabel("Alamat Pengiriman").fill("Jl. Surya Sumantri No. 65, Bandung");
    await page.getByRole("button", { name: "Buat Pesanan" }).click();

    await page.waitForURL(/\/order\/ORD-[A-Z0-9]+/);
    orderCode = new URL(page.url()).pathname.split("/").pop() ?? "";
    expect(orderCode).toMatch(/^ORD-[A-Z0-9]+$/);

    await expect(page.getByText("Menunggu Pembayaran")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Instruksi Pembayaran" })).toBeVisible();
    await expect(page.getByText(/BCA — 1234567890/)).toBeVisible();
  });

  test("login admin approve order lalu halaman order menampilkan paid", async ({ page }) => {
    expect(orderCode).toMatch(/^ORD-[A-Z0-9]+$/);

    await page.goto("/admin");
    await expect(page.getByLabel("Password Admin")).toBeVisible();
    await page.getByLabel("Password Admin").fill(process.env.ADMIN_PASSWORD ?? "admin123");
    await page.getByRole("button", { name: "Masuk" }).click();

    const orderRow = page.locator("div.p-4", { hasText: orderCode });
    await expect(orderRow).toBeVisible();
    await orderRow.getByRole("button", { name: "Approve" }).click();
    await expect(orderRow).toHaveCount(0);

    await page.goto(`/order/${orderCode}`);
    await expect(page.getByText("Sudah Dibayar")).toBeVisible();
    await expect(page.getByText(/Pembayaran diterima/)).toBeVisible();
  });
});

test("register member, login, dan logout", async ({ page }) => {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;

  await page.goto("/register");
  await expect(page.locator("header").getByRole("link", { name: "Login" })).toBeVisible();
  await page.getByLabel("Nama").fill("Siswa E2E");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/Password/).fill("rahasia123");
  await page.getByRole("button", { name: "Daftar" }).click();

  await page.waitForURL("/");
  await expect(page.locator("header").getByText("Siswa E2E")).toBeVisible();
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page.locator("header").getByRole("link", { name: "Login" })).toBeVisible();

  await page.locator("header").getByRole("link", { name: "Login" }).click();
  await page.waitForURL("/login");
  await expect(page.getByRole("button", { name: "Login" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("rahasia123");
  await page.getByRole("button", { name: "Login" }).click();

  await page.waitForURL("/");
  await expect(page.locator("header").getByText("Siswa E2E")).toBeVisible();
  await expect(page.getByRole("button", { name: "Logout" })).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page.locator("header").getByRole("link", { name: "Login" })).toBeVisible();
});

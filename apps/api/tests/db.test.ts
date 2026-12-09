import { describe, test, expect, beforeAll } from "bun:test";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { createPool } from "mysql2/promise";
import { setupTestDb, getTestPool, resetToSeed } from "./setup";

let pool: ReturnType<typeof getTestPool>;

beforeAll(async () => {
  await setupTestDb();
  pool = getTestPool();
});

type CountRow = RowDataPacket & { c: number };

describe("db schema + seed", () => {
  test("products seeded with 8 active rows, unsplash images, positive price", async () => {
    const [rows] = await pool.query<(RowDataPacket & {
      name: string;
      price: number;
      stock: number;
      image_url: string;
      is_active: number;
    })[]>("SELECT name, price, stock, image_url, is_active FROM products ORDER BY id");
    const products = rows;
    expect(products.length).toBe(8);
    for (const p of products) {
      expect(p.is_active).toBe(1);
      expect(p.price).toBeGreaterThan(0);
      expect(p.image_url.startsWith("https://images.unsplash.com/")).toBe(true);
      expect(p.stock).toBeGreaterThan(0);
    }
    const names = products.map((p) => p.name);
    expect(names).toEqual([
      "Kaos Katun Maranatha",
      "Kemeja Flanel",
      "Tote Bag Kanvas",
      "Mug Keramik",
      "Topi Baseball",
      "Hoodie Fleece",
      "Stiker Pack",
      "Gantungan Kunci",
    ]);
  });

  test("seed is idempotent", async () => {
    await resetToSeed();
    const [rows] = await pool.query<CountRow[]>("SELECT COUNT(*) AS c FROM products");
    expect(rows[0]!.c).toBe(8);
  });

  test("orders.code is unique", async () => {
    const base = {
      customer_name: "A",
      customer_email: "a@b.co",
      customer_phone: "08123",
      shipping_address: "Jalan Test No 1",
      subtotal: 100,
      shipping_fee: 0,
      total: 100,
      status: "pending",
    };
    await pool.query(
      "INSERT INTO orders (code, customer_name, customer_email, customer_phone, shipping_address, subtotal, shipping_fee, total, status) VALUES ('ORD-DUPLICATE', ?, ?, ?, ?, ?, ?, ?, ?)",
      ["A", base.customer_email, base.customer_phone, base.shipping_address, base.subtotal, base.shipping_fee, base.total, base.status]
    );
    let inserted = true;
    try {
      await pool.query(
        "INSERT INTO orders (code, customer_name, customer_email, customer_phone, shipping_address, subtotal, shipping_fee, total, status) VALUES ('ORD-DUPLICATE', ?, ?, ?, ?, ?, ?, ?, ?)",
        ["B", "b@b.co", "08124", "Jalan Test No 2", 100, 0, 100, "pending"]
      );
    } catch {
      inserted = false; // duplicate rejected — expected
    }
    expect(inserted).toBe(false);
    await pool.query("DELETE FROM orders WHERE code = 'ORD-DUPLICATE'");
  });

  test("demo member exists and password verifies", async () => {
    const [rows] = await pool.query<(RowDataPacket & { password_hash: string })[]>(
      "SELECT password_hash FROM members WHERE email = 'demo@maranatha.dev'"
    );
    expect(rows.length).toBe(1);
    const ok = await Bun.password.verify("demo1234", rows[0]!.password_hash);
    expect(ok).toBe(true);
  });
});

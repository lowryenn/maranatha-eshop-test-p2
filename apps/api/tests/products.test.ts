import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import type { RowDataPacket } from "mysql2/promise";
import { setupTestDb, getTestPool, teardownTestDb, resetToSeed } from "./setup";
import { buildApp } from "../src/app";
import type { Env } from "../src/env";

let pool: ReturnType<typeof getTestPool>;

beforeAll(async () => {
  await setupTestDb();
  pool = getTestPool();
});

afterAll(async () => {
  await teardownTestDb();
});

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

describe("GET /api/products", () => {
  test("returns only active products", async () => {
    await resetToSeed(); // buang sisa produk dari test file lain
    const app = buildApp({ pool, env });
    const res = await app.request("/api/products");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: { id: number; name: string; price: number; stock: number; imageUrl: string; isActive: boolean }[];
    };
    expect(body.items.length).toBe(8);
    for (const p of body.items) {
      expect(p.isActive).toBe(true);
      expect(p.price).toBeGreaterThan(0);
      expect(typeof p.imageUrl).toBe("string");
    }
  });
});

describe("GET /api/products/:id", () => {
  test("returns product detail by id", async () => {
    const app = buildApp({ pool, env });
    const list = (await (await app.request("/api/products")).json()) as { items: { id: number }[] };
    const first = list.items[0]!;
    const res = await app.request(`/api/products/${first.id}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: number; name: string; description: string };
    expect(body.id).toBe(first.id);
    expect(typeof body.name).toBe("string");
    expect(typeof body.description).toBe("string");
  });

  test("404 for unknown id", async () => {
    const app = buildApp({ pool, env });
    const res = await app.request("/api/products/9999");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("NOT_FOUND");
  });

  test("404 for inactive product", async () => {
    const app = buildApp({ pool, env });
    // arsipkan satu produk langsung di db
    const [rows] = await pool.query<(RowDataPacket & { id: number })[]>("SELECT id FROM products LIMIT 1");
    const id = rows[0]!.id;
    await pool.query("UPDATE products SET is_active = 0 WHERE id = ?", [id]);
    const res = await app.request(`/api/products/${id}`);
    expect(res.status).toBe(404);
    await pool.query("UPDATE products SET is_active = 1 WHERE id = ?", [id]);
  });
});

describe("GET /health", () => {
  test("returns ok", async () => {
    const app = buildApp({ pool, env });
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });
});

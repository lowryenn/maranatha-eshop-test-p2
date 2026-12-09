import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import type { RowDataPacket } from "mysql2/promise";
import { setupTestDb, getTestPool, teardownTestDb } from "./setup";
import { buildApp } from "../src/app";
import { adminToken, ADMIN_COOKIE } from "../src/lib/auth";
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

const cookie = `${ADMIN_COOKIE}=${adminToken(env.adminSessionSecret)}`;

type ProductRow = RowDataPacket & { id: number; stock: number };

async function insertOrder(productId: number, qty: number, productName: string, unitPrice: number): Promise<number> {
  const subtotal = unitPrice * qty;
  const code = `ORD-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
  const [order] = await pool.query(
    "INSERT INTO orders (code, customer_name, customer_email, customer_phone, shipping_address, subtotal, shipping_fee, total, status) VALUES (?, 'Budi', 'budi@x.co', '08123', 'Jl Test 1', ?, ?, ?, 'pending')",
    [code, subtotal, env.shippingFlatFee, subtotal + env.shippingFlatFee]
  );
  const orderId = (order as { insertId: number }).insertId;
  await pool.query(
    "INSERT INTO order_items (order_id, product_id, product_name, unit_price, qty, line_total) VALUES (?, ?, ?, ?, ?, ?)",
    [orderId, productId, productName, unitPrice, qty, subtotal]
  );
  return orderId;
}

describe("admin orders (auth guard)", () => {
  test("all admin order endpoints require cookie", async () => {
    const app = buildApp({ pool, env });
    const checks = [
      app.request("/api/admin/orders"),
      app.request("/api/admin/orders/1"),
      app.request("/api/admin/orders/1/approve", { method: "POST" }),
      app.request("/api/admin/orders/1/cancel", { method: "POST" }),
    ];
    for (const p of checks) {
      const res = await p;
      expect(res.status).toBe(401);
    }
  });
});

describe("POST /api/admin/orders/:id/approve", () => {
  test("approve pending -> paid, paidAt set, stock decremented", async () => {
    const app = buildApp({ pool, env });
    const [products] = await pool.query<ProductRow[]>("SELECT id, stock FROM products LIMIT 1");
    const p = products[0]!;
    const orderId = await insertOrder(p.id, 2, "Kaos Test", 85000);

    const res = await app.request(`/api/admin/orders/${orderId}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("paid");

    const [[order]] = await pool.query<(RowDataPacket & { status: string; paid_at: Date | null })[]>(
      "SELECT status, paid_at FROM orders WHERE id = ?",
      [orderId]
    );
    expect(order!.status).toBe("paid");
    expect(order!.paid_at).not.toBeNull();

    const [[after]] = await pool.query<(RowDataPacket & { stock: number })[]>(
      "SELECT stock FROM products WHERE id = ?",
      [p.id]
    );
    expect(after!.stock).toBe(p.stock - 2);
  });

  test("second approve -> 409 INVALID_STATE, stock unchanged", async () => {
    const app = buildApp({ pool, env });
    const [products] = await pool.query<ProductRow[]>("SELECT id, stock FROM products LIMIT 1");
    const p = products[0]!;
    const orderId = await insertOrder(p.id, 1, "Kaos Test", 85000);
    await app.request(`/api/admin/orders/${orderId}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    const [[before]] = await pool.query<(RowDataPacket & { stock: number })[]>(
      "SELECT stock FROM products WHERE id = ?",
      [p.id]
    );

    const res2 = await app.request(`/api/admin/orders/${orderId}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res2.status).toBe(409);
    const body = (await res2.json()) as { error: string };
    expect(body.error).toBe("INVALID_STATE");

    const [[after]] = await pool.query<(RowDataPacket & { stock: number })[]>(
      "SELECT stock FROM products WHERE id = ?",
      [p.id]
    );
    expect(after!.stock).toBe(before!.stock);
  });

  test("approve when stock insufficient -> 409 OUT_OF_STOCK, stays pending", async () => {
    const app = buildApp({ pool, env });
    const [products] = await pool.query<ProductRow[]>("SELECT id, stock FROM products LIMIT 1");
    const p = products[0]!;
    const orderId = await insertOrder(p.id, p.stock + 5, "Kaos Test", 85000);

    const res = await app.request(`/api/admin/orders/${orderId}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("OUT_OF_STOCK");

    const [[order]] = await pool.query<(RowDataPacket & { status: string })[]>(
      "SELECT status FROM orders WHERE id = ?",
      [orderId]
    );
    expect(order!.status).toBe("pending");
  });

  test("unknown order id -> 404", async () => {
    const app = buildApp({ pool, env });
    const res = await app.request("/api/admin/orders/99999/approve", {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /api/admin/orders/:id/cancel", () => {
  test("cancel pending -> cancelled", async () => {
    const app = buildApp({ pool, env });
    const [products] = await pool.query<ProductRow[]>("SELECT id, stock FROM products LIMIT 1");
    const orderId = await insertOrder(products[0]!.id, 1, "Kaos Test", 85000);
    const res = await app.request(`/api/admin/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("cancelled");
  });

  test("cancel paid -> 409 INVALID_STATE", async () => {
    const app = buildApp({ pool, env });
    const [products] = await pool.query<ProductRow[]>("SELECT id, stock FROM products LIMIT 1");
    const orderId = await insertOrder(products[0]!.id, 1, "Kaos Test", 85000);
    await app.request(`/api/admin/orders/${orderId}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    const res = await app.request(`/api/admin/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(409);
  });
});

describe("GET /api/admin/orders", () => {
  test("list includes email/phone, filter by status", async () => {
    const app = buildApp({ pool, env });
    const [products] = await pool.query<ProductRow[]>("SELECT id, stock FROM products LIMIT 1");
    await insertOrder(products[0]!.id, 1, "Kaos Test", 85000);

    const res = await app.request("/api/admin/orders?status=pending", {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: { customerEmail: string; customerPhone: string; status: string }[];
    };
    expect(body.items.length).toBeGreaterThan(0);
    for (const o of body.items) {
      expect(o.status).toBe("pending");
      expect(typeof o.customerEmail).toBe("string");
      expect(typeof o.customerPhone).toBe("string");
    }
  });

  test("list and detail return ISO string createdAt and paidAt (null when pending, ISO when paid)", async () => {
    const app = buildApp({ pool, env });
    const [products] = await pool.query<ProductRow[]>("SELECT id, stock FROM products LIMIT 1");
    const orderId = await insertOrder(products[0]!.id, 1, "Kaos Test", 85000);

    const pendingDetailRes = await app.request(`/api/admin/orders/${orderId}`, {
      headers: { cookie },
    });
    expect(pendingDetailRes.status).toBe(200);
    const pendingDetail = (await pendingDetailRes.json()) as {
      createdAt: string;
      paidAt: string | null;
    };
    expect(new Date(pendingDetail.createdAt).toISOString()).toBe(pendingDetail.createdAt);
    expect(pendingDetail.paidAt).toBeNull();

    const approveRes = await app.request(`/api/admin/orders/${orderId}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    expect(approveRes.status).toBe(200);

    const paidDetailRes = await app.request(`/api/admin/orders/${orderId}`, {
      headers: { cookie },
    });
    expect(paidDetailRes.status).toBe(200);
    const paidDetail = (await paidDetailRes.json()) as {
      createdAt: string;
      paidAt: string | null;
    };
    expect(new Date(paidDetail.createdAt).toISOString()).toBe(paidDetail.createdAt);
    expect(typeof paidDetail.paidAt).toBe("string");
    expect(new Date(paidDetail.paidAt!).toISOString()).toBe(paidDetail.paidAt!);

    const paidListRes = await app.request("/api/admin/orders?status=paid", {
      headers: { cookie },
    });
    expect(paidListRes.status).toBe(200);
    const paidList = (await paidListRes.json()) as {
      items: { id: number; createdAt: string; paidAt: string | null }[];
    };
    const listed = paidList.items.find((o) => o.id === orderId);
    expect(listed).toBeDefined();
    expect(new Date(listed!.createdAt).toISOString()).toBe(listed!.createdAt);
    expect(typeof listed!.paidAt).toBe("string");
    expect(new Date(listed!.paidAt!).toISOString()).toBe(listed!.paidAt!);
  });
});

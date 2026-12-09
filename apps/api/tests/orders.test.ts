import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { createPool } from "mysql2/promise";
import { setupTestDb, getTestPool, teardownTestDb, resetToSeed } from "./setup";
import { buildApp } from "../src/app";
import { adminToken, ADMIN_COOKIE } from "../src/lib/auth";
import { memberToken, MEMBER_COOKIE } from "../src/lib/member-session";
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

type ProductRow = RowDataPacket & { id: number; name: string; price: number; stock: number; is_active: number };

async function getProducts(): Promise<ProductRow[]> {
  const [rows] = await pool.query<ProductRow[]>(
    "SELECT id, name, price, stock, is_active FROM products ORDER BY id"
  );
  return rows;
}

const validCustomer = {
  customerName: "Budi Santoso",
  customerEmail: "budi@example.com",
  customerPhone: "081234567890",
  shippingAddress: "Jl. Melati No. 10, Bandung, Jawa Barat",
};

describe("POST /api/orders", () => {
  test("valid order -> 201, server-computed totals, item snapshots", async () => {
    const app = buildApp({ pool, env });
    const products = await getProducts();
    const a = products[0]!;
    const b = products[2]!;

    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [
          { productId: a.id, qty: 2 },
          { productId: b.id, qty: 1 },
        ],
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { code: string };
    expect(body.code).toMatch(/^ORD-[A-Z0-9]{8}$/);

    // lookup
    const lookup = await app.request(`/api/orders/${body.code}`);
    expect(lookup.status).toBe(200);
    const order = (await lookup.json()) as {
      code: string;
      status: string;
      subtotal: number;
      shippingFee: number;
      total: number;
      items: { productName: string; unitPrice: number; qty: number; lineTotal: number }[];
      payment: { bankName: string; accountNumber: string; accountHolder: string };
      customerEmail?: string;
      customerPhone?: string;
    };
    const expectedSubtotal = a.price * 2 + b.price * 1;
    expect(order.subtotal).toBe(expectedSubtotal);
    expect(order.shippingFee).toBe(env.shippingFlatFee);
    expect(order.total).toBe(expectedSubtotal + env.shippingFlatFee);
    expect(order.status).toBe("pending");
    expect(order.items).toEqual([
      { productName: a.name, unitPrice: a.price, qty: 2, lineTotal: a.price * 2 },
      { productName: b.name, unitPrice: b.price, qty: 1, lineTotal: b.price * 1 },
    ]);
    expect(order.payment).toEqual({
      bankName: env.bankName,
      accountNumber: env.bankAccountNumber,
      accountHolder: env.bankAccountHolder,
    });
    // data sensitif tidak bocor di endpoint publik
    expect(order.customerEmail).toBeUndefined();
    expect(order.customerPhone).toBeUndefined();

    // guest order -> member_id null di DB
    const [guestRows] = await pool.query<(RowDataPacket & { member_id: number | null })[]>(
      "SELECT member_id FROM orders WHERE code = ?",
      [body.code]
    );
    expect(guestRows[0]!.member_id).toBeNull();
  });

  test("invalid member cookie -> order saved as guest (memberId null)", async () => {
    const app = buildApp({ pool, env });
    const products = await getProducts();
    const res = await app.request("/api/orders", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `${MEMBER_COOKIE}=token-tidak-valid`,
      },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: products[0]!.id, qty: 1 }],
      }),
    });
    expect(res.status).toBe(201);
    const { code } = (await res.json()) as { code: string };
    const [rows] = await pool.query<(RowDataPacket & { member_id: number | null })[]>(
      "SELECT member_id FROM orders WHERE code = ?",
      [code]
    );
    expect(rows[0]!.member_id).toBeNull();
  });

  test("member session links order to member", async () => {
    const demoId = await resetToSeed();
    const app = buildApp({ pool, env });
    const products = await getProducts();
    const res = await app.request("/api/orders", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `${MEMBER_COOKIE}=${memberToken(env.adminSessionSecret, demoId)}`,
      },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: products[0]!.id, qty: 1 }],
      }),
    });
    expect(res.status).toBe(201);
    const [rows] = await pool.query<(RowDataPacket & { member_id: number | null })[]>(
      "SELECT member_id FROM orders ORDER BY id DESC LIMIT 1"
    );
    expect(rows[0]!.member_id).toBe(demoId);
  });

  test("unknown product -> 400 PRODUCT_UNAVAILABLE", async () => {
    const app = buildApp({ pool, env });
    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: 9999, qty: 1 }],
      }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("PRODUCT_UNAVAILABLE");
  });

  test("inactive product -> 400 PRODUCT_UNAVAILABLE", async () => {
    const app = buildApp({ pool, env });
    const products = await getProducts();
    const p = products[0]!;
    await pool.query("UPDATE products SET is_active = 0 WHERE id = ?", [p.id]);
    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: p.id, qty: 1 }],
      }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("PRODUCT_UNAVAILABLE");
    await pool.query("UPDATE products SET is_active = 1 WHERE id = ?", [p.id]);
  });

  test("qty exceeds stock -> 409 OUT_OF_STOCK with available list", async () => {
    const app = buildApp({ pool, env });
    const products = await getProducts();
    const p = products[0]!;
    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: p.id, qty: p.stock + 10 }],
      }),
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; items: { productId: number; available: number }[] };
    expect(body.error).toBe("OUT_OF_STOCK");
    expect(body.items).toEqual([{ productId: p.id, available: p.stock }]);
  });

  test("invalid body -> 400 VALIDATION (price fields stripped)", async () => {
    const app = buildApp({ pool, env });
    const products = await getProducts();
    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        customerName: "",
        items: [{ productId: products[0]!.id, qty: 1, unitPrice: 1 }],
      }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("VALIDATION");
  });

  test("unknown code -> 404", async () => {
    const app = buildApp({ pool, env });
    const res = await app.request("/api/orders/ORD-UNKNOWNX");
    expect(res.status).toBe(404);
  });

  test("order code collision (ER_DUP_ENTRY) triggers retry and succeeds", async () => {
    await resetToSeed();
    const products = await getProducts();
    const existingCode = "ORD-DUPTEST1";
    const retryCode = "ORD-RETRY999";

    await pool.query(
      "INSERT INTO orders (code, customer_name, customer_email, customer_phone, shipping_address, subtotal, shipping_fee, total, status) VALUES (?, 'Existing', 'ex@example.com', '08123456', 'Jl. Eksisting No. 1, Bandung', 85000, 15000, 100000, 'pending')",
      [existingCode]
    );

    let calls = 0;
    const app = buildApp({
      pool,
      env,
      generateOrderCode: () => {
        calls++;
        return calls === 1 ? existingCode : retryCode;
      },
    });

    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: products[0]!.id, qty: 1 }],
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe(retryCode);
    expect(calls).toBe(2);

    const [saved] = await pool.query<(RowDataPacket & { code: string })[]>(
      "SELECT code FROM orders WHERE code = ?",
      [retryCode]
    );
    expect(saved).toHaveLength(1);
  });

  test("order code collision on all 3 attempts -> 500", async () => {
    await resetToSeed();
    const products = await getProducts();
    const existingCode = "ORD-DUPTEST3";

    await pool.query(
      "INSERT INTO orders (code, customer_name, customer_email, customer_phone, shipping_address, subtotal, shipping_fee, total, status) VALUES (?, 'Existing', 'ex@example.com', '08123456', 'Jl. Eksisting No. 3, Bandung', 85000, 15000, 100000, 'pending')",
      [existingCode]
    );

    let calls = 0;
    const app = buildApp({
      pool,
      env,
      generateOrderCode: () => {
        calls++;
        return existingCode;
      },
    });

    const res = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: products[0]!.id, qty: 1 }],
      }),
    });
    expect(res.status).toBe(500);
    expect(calls).toBe(3);
  });

  test("edge validation: qty 99 accepted, qty 100 and non-positive productId -> VALIDATION", async () => {
    await resetToSeed();
    const app = buildApp({ pool, env });
    const products = await getProducts();
    const p = products[0]!;

    await pool.query("UPDATE products SET stock = 120 WHERE id = ?", [p.id]);

    const ok99 = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: p.id, qty: 99 }],
      }),
    });
    expect(ok99.status).toBe(201);

    const err100 = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: p.id, qty: 100 }],
      }),
    });
    expect(err100.status).toBe(400);
    expect(((await err100.json()) as { error: string }).error).toBe("VALIDATION");

    for (const badId of [0, -1, 1.5]) {
      const badRes = await app.request("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...validCustomer,
          items: [{ productId: badId, qty: 1 }],
        }),
      });
      expect(badRes.status).toBe(400);
      expect(((await badRes.json()) as { error: string }).error).toBe("VALIDATION");
    }

    await resetToSeed();
  });

  test("GET /api/orders/:code returns ISO string createdAt and paidAt (null -> ISO after approve)", async () => {
    await resetToSeed();
    const app = buildApp({ pool, env });
    const products = await getProducts();

    const createRes = await app.request("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...validCustomer,
        items: [{ productId: products[0]!.id, qty: 1 }],
      }),
    });
    expect(createRes.status).toBe(201);
    const { code } = (await createRes.json()) as { code: string };

    const pendingRes = await app.request(`/api/orders/${code}`);
    expect(pendingRes.status).toBe(200);
    const pendingOrder = (await pendingRes.json()) as { createdAt: string; paidAt: string | null };
    expect(typeof pendingOrder.createdAt).toBe("string");
    expect(new Date(pendingOrder.createdAt).toISOString()).toBe(pendingOrder.createdAt);
    expect(pendingOrder.paidAt).toBeNull();

    const [[row]] = await pool.query<(RowDataPacket & { id: number })[]>(
      "SELECT id FROM orders WHERE code = ?",
      [code]
    );
    const approveRes = await app.request(`/api/admin/orders/${row!.id}/approve`, {
      method: "POST",
      headers: { cookie: `${ADMIN_COOKIE}=${adminToken(env.adminSessionSecret)}` },
    });
    expect(approveRes.status).toBe(200);

    const paidRes = await app.request(`/api/orders/${code}`);
    expect(paidRes.status).toBe(200);
    const paidOrder = (await paidRes.json()) as { createdAt: string; paidAt: string | null };
    expect(new Date(paidOrder.createdAt).toISOString()).toBe(paidOrder.createdAt);
    expect(typeof paidOrder.paidAt).toBe("string");
    expect(new Date(paidOrder.paidAt!).toISOString()).toBe(paidOrder.paidAt!);
  });
});

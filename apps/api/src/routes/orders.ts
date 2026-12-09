import { Hono } from "hono";
import { z } from "zod";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "../db/schema";
import type { AppDeps } from "./products";
import { generateOrderCode } from "../lib/order-code";
import { memberIdFromCookie } from "../lib/member-session";
import { createOrderSchema } from "shared";

type OrderItem = { productName: string; unitPrice: number; qty: number; lineTotal: number };

function isDupEntryError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const err = e as { code?: unknown; errno?: unknown; cause?: unknown };
  if (err.code === "ER_DUP_ENTRY" || err.errno === 1062) return true;
  if (String(e).includes("ER_DUP_ENTRY")) return true;
  return isDupEntryError(err.cause);
}

export type OrderDeps = AppDeps & { generateOrderCode?: () => string };

export function orderRoutes(deps: OrderDeps): Hono {
  const db = drizzle(deps.pool, { schema, mode: "default" });
  const nextOrderCode = deps.generateOrderCode ?? generateOrderCode;

  const routes = new Hono();

  routes.post("/orders", async (c) => {
    const parsed = createOrderSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "VALIDATION" }, 400);
    }
    const input = parsed.data;

    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const found = await db
      .select()
      .from(schema.products)
      .where(inArray(schema.products.id, productIds));

    const byId = new Map(found.map((p) => [p.id, p]));
    const missing: { productId: number; available: number }[] = [];
    const lineItems: OrderItem[] = [];
    let subtotal = 0;

    for (const item of input.items) {
      const product = byId.get(item.productId);
      if (!product || !product.isActive) {
        return c.json({ error: "PRODUCT_UNAVAILABLE" }, 400);
      }
      if (item.qty > product.stock) {
        missing.push({ productId: product.id, available: product.stock });
        continue;
      }
      const lineTotal = product.price * item.qty;
      lineItems.push({
        productName: product.name,
        unitPrice: product.price,
        qty: item.qty,
        lineTotal,
      });
      subtotal += lineTotal;
    }

    if (missing.length > 0) {
      return c.json({ error: "OUT_OF_STOCK", items: missing }, 409);
    }

    const shippingFee = deps.env.shippingFlatFee;
    const memberId = memberIdFromCookie(c, deps.env);

    // insert dengan retry kode unik
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const [result] = await db
          .insert(schema.orders)
          .values({
            code: nextOrderCode(),
            memberId: memberId ?? null,
            customerName: input.customerName,
            customerEmail: input.customerEmail,
            customerPhone: input.customerPhone,
            shippingAddress: input.shippingAddress,
            subtotal,
            shippingFee,
            total: subtotal + shippingFee,
            status: "pending",
          });
        const orderId = result.insertId;
        await db.insert(schema.orderItems).values(
          lineItems.map((li) => ({
            orderId,
            productId: null,
            ...li,
          }))
        );
        // ambil kembali kode yang benar-benar tersimpan (retry bisa ganti kode)
        const [row] = await db
          .select({ code: schema.orders.code })
          .from(schema.orders)
          .where(eq(schema.orders.id, orderId))
          .limit(1);
        return c.json({ code: row?.code }, 201);
      } catch (e) {
        if (isDupEntryError(e) && attempt < 2) continue; // kode tabrakan, coba lagi
        throw e;
      }
    }
    return c.json({ error: "INTERNAL" }, 500);
  });

  routes.get("/orders/:code", async (c) => {
    const code = c.req.param("code");
    const [order] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.code, code))
      .limit(1);
    if (!order) {
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    const items = await db
      .select()
      .from(schema.orderItems)
      .where(eq(schema.orderItems.orderId, order.id));
    return c.json({
      code: order.code,
      status: order.status,
      customerName: order.customerName,
      shippingAddress: order.shippingAddress,
      subtotal: order.subtotal,
      shippingFee: order.shippingFee,
      total: order.total,
      items: items.map((i) => ({
        productName: i.productName,
        unitPrice: i.unitPrice,
        qty: i.qty,
        lineTotal: i.lineTotal,
      })),
      createdAt: order.createdAt.toISOString(),
      paidAt: order.paidAt ? order.paidAt.toISOString() : null,
      payment: {
        bankName: deps.env.bankName,
        accountNumber: deps.env.bankAccountNumber,
        accountHolder: deps.env.bankAccountHolder,
      },
    });
  });

  return routes;
}

import { Hono } from "hono";
import { drizzle } from "drizzle-orm/mysql2";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import type { AppDeps } from "./products";
import { adminProductInputSchema } from "shared";
import { createS3Presigner, type UploadPresigner } from "../lib/s3";

export type AdminProductDeps = AppDeps & { uploads?: UploadPresigner };

export function adminProductRoutes(deps: AdminProductDeps): Hono {
  const db = drizzle(deps.pool, { schema, mode: "default" });

  const routes = new Hono();

  routes.get("/admin/products", async (c) => {
    const rows = await db.select().from(schema.products);
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        price: r.price,
        stock: r.stock,
        imageUrl: r.imageUrl,
        isActive: r.isActive,
      })),
    });
  });

  routes.post("/admin/products", async (c) => {
    const parsed = adminProductInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "VALIDATION" }, 400);
    const [result] = await db.insert(schema.products).values(parsed.data);
    return c.json({ id: result.insertId }, 201);
  });

  routes.patch("/admin/products/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const partial = adminProductInputSchema.partial().safeParse(body);
    if (!partial.success) return c.json({ error: "VALIDATION" }, 400);

    const [existing] = await db
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(eq(schema.products.id, id))
      .limit(1);
    if (!existing) return c.json({ error: "NOT_FOUND" }, 404);

    const patch: Partial<typeof schema.products.$inferInsert> = {};
    const d = partial.data;
    if (d.name !== undefined) patch.name = d.name;
    if (d.description !== undefined) patch.description = d.description;
    if (d.price !== undefined) patch.price = d.price;
    if (d.stock !== undefined) patch.stock = d.stock;
    if (d.imageUrl !== undefined) patch.imageUrl = d.imageUrl;
    if (d.isActive !== undefined) patch.isActive = d.isActive;

    await db.update(schema.products).set(patch).where(eq(schema.products.id, id));
    return c.json({ ok: true });
  });

  routes.post("/admin/uploads/presign", async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { filename?: string; contentType?: string }
      | null;
    if (!body?.filename || !body.contentType) {
      return c.json({ error: "VALIDATION" }, 400);
    }
    try {
      const uploads = deps.uploads ?? createS3Presigner(deps.env);
      const presigned = await uploads.createPresignedUpload({
        filename: body.filename,
        contentType: body.contentType,
      });
      return c.json(presigned);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === "INVALID_CONTENT_TYPE") {
        return c.json({ error: "INVALID_CONTENT_TYPE" }, 400);
      }
      throw e;
    }
  });

  return routes;
}

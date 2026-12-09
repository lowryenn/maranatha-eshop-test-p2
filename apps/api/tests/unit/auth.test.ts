import { describe, test, expect } from "bun:test";
import { Hono } from "hono";
import {
  ADMIN_COOKIE,
  adminToken,
  adminPasswordMatches,
  requireAdmin,
  setAdminCookie,
  clearAdminCookie,
} from "../../src/lib/auth";
import type { Env } from "../../src/env";

const baseEnv: Env = {
  adminPassword: "secret-password",
  adminSessionSecret: "secret-a",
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

describe("auth", () => {
  test("adminToken stabil untuk secret yang sama dan berbeda untuk secret berbeda", () => {
    const t1 = adminToken("secret-sama");
    const t2 = adminToken("secret-sama");
    const t3 = adminToken("secret-beda");

    expect(t1).toBe(t2);
    expect(t1.length).toBeGreaterThan(0);
    expect(t1).not.toBe(t3);
  });

  test("adminPasswordMatches memverifikasi password benar dan salah", () => {
    expect(adminPasswordMatches("rahasia123", "rahasia123")).toBe(true);
    expect(adminPasswordMatches("rahasia124", "rahasia123")).toBe(false);
  });

  test("adminPasswordMatches aman terhadap perbedaan panjang string", () => {
    expect(adminPasswordMatches("", "rahasia")).toBe(false);
    expect(adminPasswordMatches("rah", "rahasia")).toBe(false);
    expect(adminPasswordMatches("rahasia-lebih-panjang", "rahasia")).toBe(false);
    expect(adminPasswordMatches("", "")).toBe(true);
  });

  test("requireAdmin, setAdminCookie, dan clearAdminCookie bekerja di Hono", async () => {
    const app = new Hono();
    app.post("/login", (c) => {
      setAdminCookie(c, baseEnv);
      return c.json({ ok: true });
    });
    app.post("/logout", (c) => {
      clearAdminCookie(c);
      return c.json({ ok: true });
    });
    app.get("/protected", requireAdmin(baseEnv), (c) => c.json({ ok: true }));

    const unauth = await app.request("/protected");
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toEqual({ error: "UNAUTHORIZED" });

    const loginRes = await app.request("/login", { method: "POST" });
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${ADMIN_COOKIE}=${adminToken(baseEnv.adminSessionSecret)}`);
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie).toContain("SameSite=Lax");

    const authed = await app.request("/protected", {
      headers: { cookie: `${ADMIN_COOKIE}=${adminToken(baseEnv.adminSessionSecret)}` },
    });
    expect(authed.status).toBe(200);

    const wrongSecret = await app.request("/protected", {
      headers: { cookie: `${ADMIN_COOKIE}=${adminToken("other-secret")}` },
    });
    expect(wrongSecret.status).toBe(401);

    const logoutRes = await app.request("/logout", { method: "POST" });
    const clearCookie = logoutRes.headers.get("set-cookie") ?? "";
    expect(clearCookie).toContain(`${ADMIN_COOKIE}=;`);
    expect(clearCookie.toLowerCase()).toContain("max-age=0");
  });
});

import { describe, test, expect } from "bun:test";
import { Hono } from "hono";
import {
  MEMBER_COOKIE,
  memberToken,
  memberIdFromCookie,
  setMemberCookie,
  clearMemberCookie,
} from "../../src/lib/member-session";
import type { Env } from "../../src/env";

const env: Env = {
  adminPassword: "secret-password",
  adminSessionSecret: "member-session-secret",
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

describe("member-session", () => {
  test("memberToken konsisten untuk secret & id yang sama, berbeda jika berbeda", () => {
    expect(memberToken("sec", 1)).toBe(memberToken("sec", 1));
    expect(memberToken("sec", 1)).not.toBe(memberToken("sec", 2));
    expect(memberToken("sec-a", 1)).not.toBe(memberToken("sec-b", 1));
  });

  test("memberIdFromCookie mengembalikan id benar untuk cookie valid dan null jika tidak valid", async () => {
    const app = new Hono();
    app.get("/me", (c) => c.json({ id: memberIdFromCookie(c, env) }));
    app.post("/set/:id", (c) => {
      setMemberCookie(c, env, Number(c.req.param("id")));
      return c.json({ ok: true });
    });
    app.post("/clear", (c) => {
      clearMemberCookie(c);
      return c.json({ ok: true });
    });

    // Tanpa cookie -> null
    const noCookie = await (await app.request("/me")).json() as { id: number | null };
    expect(noCookie.id).toBeNull();

    // Cookie valid untuk id 1 dan 42
    for (const id of [1, 42]) {
      const token = memberToken(env.adminSessionSecret, id);
      const res = await app.request("/me", {
        headers: { cookie: `${MEMBER_COOKIE}=${token}` },
      });
      expect(await res.json()).toEqual({ id });
    }

    // Cookie dengan nilai acak / salah -> null
    const invalidRes = await app.request("/me", {
      headers: { cookie: `${MEMBER_COOKIE}=invalid-token` },
    });
    expect(await invalidRes.json()).toEqual({ id: null });

    // Cookie ditandatangani secret berbeda -> null
    const wrongSecretToken = memberToken("wrong-secret", 1);
    const wrongSecretRes = await app.request("/me", {
      headers: { cookie: `${MEMBER_COOKIE}=${wrongSecretToken}` },
    });
    expect(await wrongSecretRes.json()).toEqual({ id: null });

    // Id di luar batas 1..10000 -> null
    const outOfRangeToken = memberToken(env.adminSessionSecret, 10001);
    const outOfRangeRes = await app.request("/me", {
      headers: { cookie: `${MEMBER_COOKIE}=${outOfRangeToken}` },
    });
    expect(await outOfRangeRes.json()).toEqual({ id: null });

    // setMemberCookie & clearMemberCookie
    const setRes = await app.request("/set/7", { method: "POST" });
    const setHeader = setRes.headers.get("set-cookie") ?? "";
    expect(setHeader).toContain(`${MEMBER_COOKIE}=${memberToken(env.adminSessionSecret, 7)}`);
    expect(setHeader.toLowerCase()).toContain("httponly");

    const clearRes = await app.request("/clear", { method: "POST" });
    const clearHeader = clearRes.headers.get("set-cookie") ?? "";
    expect(clearHeader).toContain(`${MEMBER_COOKIE}=;`);
    expect(clearHeader.toLowerCase()).toContain("max-age=0");
  });
});

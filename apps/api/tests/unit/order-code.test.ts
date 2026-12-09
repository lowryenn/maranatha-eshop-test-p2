import { describe, test, expect } from "bun:test";
import { generateOrderCode } from "../../src/lib/order-code";

const ALLOWED_REGEX = /^ORD-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
const FORBIDDEN_CHARS = /[IO01]/;

describe("order-code", () => {
  test("menghasilkan format ORD- + 8 karakter tanpa I, O, 0, 1", () => {
    const samples = Array.from({ length: 500 }, () => generateOrderCode());

    for (const code of samples) {
      expect(code).toHaveLength(12);
      expect(code).toMatch(ALLOWED_REGEX);
      expect(code.slice(4)).not.toMatch(FORBIDDEN_CHARS);
    }
  });

  test("menghasilkan kode yang bervariasi antar pemanggilan", () => {
    const samples = new Set(Array.from({ length: 100 }, () => generateOrderCode()));
    expect(samples.size).toBeGreaterThan(90);
  });
});

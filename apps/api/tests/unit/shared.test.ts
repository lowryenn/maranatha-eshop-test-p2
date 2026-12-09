import { describe, test, expect } from "bun:test";
import { createOrderSchema, adminProductInputSchema } from "shared";

const validOrderInput = {
  customerName: "Budi Santoso",
  customerEmail: "budi@example.com",
  customerPhone: "08123456789",
  shippingAddress: "Jl. Surya Sumantri No. 65, Bandung",
  items: [{ productId: 1, qty: 2 }],
};

describe("shared schemas", () => {
  test("createOrderSchema menerima payload valid", () => {
    const res = createOrderSchema.safeParse(validOrderInput);
    expect(res.success).toBe(true);
  });

  test("createOrderSchema menolak email invalid", () => {
    for (const email of ["bukan-email", "budi@", "@example.com", ""]) {
      const res = createOrderSchema.safeParse({ ...validOrderInput, customerEmail: email });
      expect(res.success).toBe(false);
    }
  });

  test("createOrderSchema menolak qty > 99, qty < 1, dan non-integer", () => {
    expect(
      createOrderSchema.safeParse({
        ...validOrderInput,
        items: [{ productId: 1, qty: 99 }],
      }).success
    ).toBe(true);

    for (const qty of [0, -1, 100, 1.5]) {
      const res = createOrderSchema.safeParse({
        ...validOrderInput,
        items: [{ productId: 1, qty }],
      });
      expect(res.success).toBe(false);
    }
  });

  test("createOrderSchema menolak shippingAddress kurang dari 10 karakter", () => {
    expect(
      createOrderSchema.safeParse({
        ...validOrderInput,
        shippingAddress: "1234567890",
      }).success
    ).toBe(true);

    expect(
      createOrderSchema.safeParse({
        ...validOrderInput,
        shippingAddress: "123456789",
      }).success
    ).toBe(false);
  });

  test("createOrderSchema men-strip field harga yang dikirim client", () => {
    const res = createOrderSchema.safeParse({
      ...validOrderInput,
      subtotal: 1,
      shippingFee: 0,
      total: 1,
      items: [{ productId: 1, qty: 2, unitPrice: 1, lineTotal: 2 }],
    });

    expect(res.success).toBe(true);
    if (res.success) {
      expect("subtotal" in res.data).toBe(false);
      expect("shippingFee" in res.data).toBe(false);
      expect("total" in res.data).toBe(false);
      expect("unitPrice" in res.data.items[0]!).toBe(false);
      expect("lineTotal" in res.data.items[0]!).toBe(false);
      expect(res.data).toEqual(validOrderInput);
    }
  });

  test("createOrderSchema menolak items kosong, items > 50, dan productId non-positif", () => {
    expect(createOrderSchema.safeParse({ ...validOrderInput, items: [] }).success).toBe(false);
    expect(
      createOrderSchema.safeParse({
        ...validOrderInput,
        items: Array.from({ length: 51 }, (_, i) => ({ productId: i + 1, qty: 1 })),
      }).success
    ).toBe(false);
    expect(
      createOrderSchema.safeParse({
        ...validOrderInput,
        items: [{ productId: 0, qty: 1 }],
      }).success
    ).toBe(false);
  });

  test("adminProductInputSchema memvalidasi produk dan default isActive true", () => {
    const res = adminProductInputSchema.safeParse({
      name: "Kaos Maranatha",
      description: "Bahan katun",
      price: 75000,
      stock: 10,
      imageUrl: "https://example.com/kaos.png",
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.isActive).toBe(true);
    }

    expect(
      adminProductInputSchema.safeParse({
        name: "Kaos",
        description: "",
        price: -1,
        stock: 0,
        imageUrl: "not-a-url",
      }).success
    ).toBe(false);
  });
});

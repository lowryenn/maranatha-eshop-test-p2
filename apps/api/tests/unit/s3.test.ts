import { describe, test, expect } from "bun:test";
import { createS3Presigner } from "../../src/lib/s3";
import type { Env } from "../../src/env";

const minioEnv: Env = {
  adminPassword: "secret",
  adminSessionSecret: "secret",
  shippingFlatFee: 15000,
  bankName: "BCA",
  bankAccountNumber: "1234567890",
  bankAccountHolder: "PT Test",
  s3Bucket: "maranatha",
  s3Region: "us-east-1",
  s3Endpoint: "http://localhost:9000",
  s3PublicBaseUrl: "http://localhost:9000/maranatha",
  awsAccessKeyId: "minioadmin",
  awsSecretAccessKey: "minioadmin",
};

describe("s3 presigner", () => {
  test("menolak content-type bukan gambar dengan INVALID_CONTENT_TYPE", async () => {
    const presigner = createS3Presigner(minioEnv);

    for (const contentType of ["text/html", "application/pdf", "image/gif", "image/svg+xml"]) {
      await expect(
        presigner.createPresignedUpload({ filename: "file.txt", contentType })
      ).rejects.toThrow("INVALID_CONTENT_TYPE");
    }
  });

  test("menerima jpeg, png, webp dengan key products/<uuid>-<nama> dan limit 5MB", async () => {
    const presigner = createS3Presigner(minioEnv);

    for (const [filename, contentType] of [
      ["produk.jpg", "image/jpeg"],
      ["kaos.png", "image/png"],
      ["banner.webp", "image/webp"],
    ] as const) {
      const result = await presigner.createPresignedUpload({ filename, contentType });
      const keyPattern = new RegExp(
        `^products/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-${filename}$`
      );

      expect(result.fields.key).toMatch(keyPattern);
      expect(result.publicUrl).toBe(`${minioEnv.s3PublicBaseUrl}/${result.fields.key}`);
      expect(result.uploadUrl).toBe("http://localhost:9000/maranatha");
      expect(result.fields["Content-Type"]).toBe(contentType);

      const policyJson = Buffer.from(result.fields.Policy ?? "", "base64").toString("utf8");
      expect(policyJson).toContain('"content-length-range",1,5242880');
      expect(policyJson).toContain(contentType);
    }
  });

  test("menggunakan virtual-hosted URL saat s3Endpoint tidak diset", async () => {
    const { s3Endpoint: _omit, ...awsEnv } = minioEnv;
    const presigner = createS3Presigner(awsEnv);

    const result = await presigner.createPresignedUpload({
      filename: "foto.png",
      contentType: "image/png",
    });

    expect(result.uploadUrl).toBe("https://maranatha.s3.us-east-1.amazonaws.com/");
    expect(result.fields.key).toMatch(/^products\/[0-9a-f-]{36}-foto\.png$/);
  });
});

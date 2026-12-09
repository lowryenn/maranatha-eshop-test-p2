import { describe, test, expect, afterEach } from "bun:test";
import { envFromProcess } from "../../src/env";

const REQUIRED_KEYS = [
  "ADMIN_PASSWORD",
  "ADMIN_SESSION_SECRET",
  "BANK_NAME",
  "BANK_ACCOUNT_NUMBER",
  "BANK_ACCOUNT_HOLDER",
  "S3_BUCKET",
  "S3_PUBLIC_BASE_URL",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
] as const;

const VALID_ENV: Record<string, string> = {
  ADMIN_PASSWORD: "admin-pass",
  ADMIN_SESSION_SECRET: "session-secret",
  BANK_NAME: "BCA",
  BANK_ACCOUNT_NUMBER: "1234567890",
  BANK_ACCOUNT_HOLDER: "PT Maranatha",
  S3_BUCKET: "maranatha-bucket",
  S3_PUBLIC_BASE_URL: "http://localhost:9000/maranatha-bucket",
  S3_ACCESS_KEY_ID: "access-key",
  S3_SECRET_ACCESS_KEY: "secret-key",
};

const originalEnv = { ...process.env };

function setTestProcessEnv(overrides: Record<string, string | undefined>) {
  for (const key of [
    ...REQUIRED_KEYS,
    "SHIPPING_FLAT_FEE",
    "S3_REGION",
    "S3_ENDPOINT",
  ]) {
    delete process.env[key];
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined) process.env[k] = v;
  }
}

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe("envFromProcess", () => {
  test("mengembalikan objek Env valid dengan nilai default opsional", () => {
    setTestProcessEnv(VALID_ENV);

    const env = envFromProcess();
    expect(env).toEqual({
      adminPassword: "admin-pass",
      adminSessionSecret: "session-secret",
      shippingFlatFee: 0,
      bankName: "BCA",
      bankAccountNumber: "1234567890",
      bankAccountHolder: "PT Maranatha",
      s3Bucket: "maranatha-bucket",
      s3Region: "us-east-1",
      s3Endpoint: undefined,
      s3PublicBaseUrl: "http://localhost:9000/maranatha-bucket",
      awsAccessKeyId: "access-key",
      awsSecretAccessKey: "secret-key",
    });
  });

  test("membaca SHIPPING_FLAT_FEE, S3_REGION, dan S3_ENDPOINT jika diset", () => {
    setTestProcessEnv({
      ...VALID_ENV,
      SHIPPING_FLAT_FEE: "15000",
      S3_REGION: "ap-southeast-1",
      S3_ENDPOINT: "http://localhost:9000",
    });

    const env = envFromProcess();
    expect(env.shippingFlatFee).toBe(15000);
    expect(env.s3Region).toBe("ap-southeast-1");
    expect(env.s3Endpoint).toBe("http://localhost:9000");
  });

  test("melempar error 'env <KEY> is required' jika ada variabel wajib yang hilang", () => {
    for (const missingKey of REQUIRED_KEYS) {
      const partial = { ...VALID_ENV };
      delete partial[missingKey];
      setTestProcessEnv(partial);

      expect(() => envFromProcess()).toThrow(`env ${missingKey} is required`);
    }
  });
});

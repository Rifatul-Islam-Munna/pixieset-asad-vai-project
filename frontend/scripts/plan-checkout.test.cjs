const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const customer = {
  customerType: "individual", invoiceEmail: "invoices@example.com",
  name: "Plan Buyer", email: "buyer@example.com", phone: "+880 1700 123456",
  address: { country: "Bangladesh", street: "12 Main Road", apartment: "", city: "Dhaka", state: "", postalCode: "1207" },
};
const businessCustomer = {
  ...customer, customerType: "business",
  business: { companyName: "ABC Photography IKE", vatNumber: "EL123456789", taxOffice: "Thessaloniki", businessActivity: "Photography Services" },
};

function fixture(options = {}) {
  const calls = [];
  class BackendRequestError extends Error {}
  const module = { exports: {} };
  const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../actions/billing.ts"), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const imports = {
    "next/headers": {
      cookies: async () => ({ get: () => ({ value: "owner-token" }) }),
      headers: async () => new Headers({ host: "photos.example.test", "x-forwarded-proto": "https" }),
    },
    "next/navigation": { redirect: () => { throw new Error("Redirected to login"); } },
    "@/lib/api-base-url": { apiBaseUrl: () => "https://backend.example.test" },
    "@/lib/backend-request": {
      BackendRequestError,
      fetchBackendJson: async (url, init) => {
        calls.push({ url, init });
        if (options.fail) throw new Error("Enter a valid phone number");
        return { data: { checkoutUrl: "https://payment.example.test/checkout" } };
      },
    },
  };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, process: { env: {} },
    require: (name) => { assert.ok(imports[name], `Unexpected runtime import: ${name}`); return imports[name]; },
  });
  return { api: module.exports, calls };
}

for (const product of ["client-gallery", "studio-manager"]) {
  for (const interval of ["month", "year"]) {
    for (const provider of ["stripe", "paypal"]) {
      for (const billingCustomer of [customer, businessCustomer]) {
        test(`${product} ${interval} ${provider} ${billingCustomer.customerType} forwards billing details with owner auth and correct return URLs`, async () => {
          const { api, calls } = fixture();
          const result = await api.checkoutPlan("plan-id", interval, provider, product, billingCustomer);
          assert.equal(result.checkoutUrl, "https://payment.example.test/checkout");
          assert.equal(calls.length, 1);
          const { url, init } = calls[0];
          const body = JSON.parse(init.body);
          const destination = product === "studio-manager" ? "/dashboard/studio-management/subscription" : "/dashboard/client-gallery/storage";
          assert.equal(url, "https://backend.example.test/billing/plans/plan-id/checkout");
          assert.equal(init.method, "POST");
          assert.equal(init.headers.access_token, "owner-token");
          assert.equal(init.cache, "no-store");
          assert.deepEqual(body.customer, billingCustomer);
          assert.equal(body.billingInterval, interval);
          assert.equal(body.paymentProvider, provider);
          assert.equal(body.cancelUrl, `https://photos.example.test${destination}?plan=cancel`);
          assert.equal(body.successUrl, `https://photos.example.test${destination}?plan=success&${provider === "paypal" ? "provider=paypal" : "session_id={CHECKOUT_SESSION_ID}"}`);
        });
      }
    }
  }
}

test("backend checkout validation errors reach the form without automatically retrying payment creation", async () => {
  const { api, calls } = fixture({ fail: true });
  await assert.rejects(api.checkoutPlan("plan-id", "month", "stripe", "client-gallery", customer), /valid phone number/);
  assert.equal(calls.length, 1);
});

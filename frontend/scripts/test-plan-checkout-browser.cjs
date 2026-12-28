// Run with Puppeteer available, or set CHECKOUT_BROWSER_MODULE to its installed path.
// Starts Next.js in development mode with an isolated, in-memory API. No live payments or database writes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

function browserModule() {
  if (process.env.CHECKOUT_BROWSER_MODULE) return require(process.env.CHECKOUT_BROWSER_MODULE);
  try { return require("puppeteer"); } catch { /* A temporary npm exec dependency may be on PATH. */ }
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    const candidate = path.resolve(directory, "..", "puppeteer");
    if (fs.existsSync(path.join(candidate, "package.json"))) return require(candidate);
  }
  throw new Error("Puppeteer unavailable. Set CHECKOUT_BROWSER_MODULE to an existing Puppeteer installation.");
}

const root = path.resolve(__dirname, "..");
const galleryId = "507f1f77bcf86cd799439011";
const studioId = "507f1f77bcf86cd799439012";
const monthlyId = "507f1f77bcf86cd799439014";
const inactiveId = "507f1f77bcf86cd799439013";
const freeId = "507f1f77bcf86cd799439015";
const user = { _id: "test-owner", name: "Checkout Buyer", email: "buyer@example.test", phoneNumber: "+8801700123456", role: "user", planName: "Free", storageLimitGb: 1 };
const plan = (id, name, productType, extra = {}) => ({ _id: id, name, productType, active: true, priceMonthly: 12, priceYearly: 120, yearlyEnabled: true, storageGb: 100, monthlyEmails: 100, ...extra });
const plans = [
  plan(galleryId, "Grow", "client-gallery"),
  plan(studioId, "Studio Pro", "studio-manager"),
  plan(monthlyId, "Monthly Only", "client-gallery", { yearlyEnabled: false, priceYearly: 0 }),
  plan(inactiveId, "Inactive", "client-gallery", { active: false }),
  plan(freeId, "Free", "client-gallery", { yearlyEnabled: false, priceMonthly: 0, priceYearly: 0 }),
];
const fixture = { offer: null, methods: { stripe: true, paypal: true }, mode: "success", plansError: false, calls: [], confirmations: [], adminPurchases: [], historyRequests: [] };
let apiOrigin;
let appOrigin;
let next;
let browser;
let nextLog = "";
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, apiOrigin);
    const json = (data, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    if (url.pathname === "/home-cms" || url.pathname.startsWith("/home-cms/")) return json({ data: {} });
    if (url.pathname === "/billing/public/plans") return fixture.plansError ? json({ message: "Plans temporarily unavailable" }, 503) : json({ data: plans });
    if (url.pathname === "/billing/public/payment-methods") return json({ data: fixture.methods });
    if (url.pathname === "/billing/studio-offer") return json({ data: fixture.offer });
    if (url.pathname === "/billing/public/free-plan") return json({ data: null });
    if (url.pathname === "/billing/plans") return json({ data: plans.filter((p) => p.active) });
    if (url.pathname === "/user/get-my-profile") return json({ data: user });
    if (url.pathname === "/browser-state") return json({ data: { authenticated: true, account: user._id, entries: [], saved: true } });
    if (url.pathname === "/billing/capabilities") return json({ data: {} });
    if (url.pathname === "/billing/purchases") return json({ data: [] });
    if (url.pathname === "/admin/purchase-history") {
      fixture.historyRequests.push(Object.fromEntries(url.searchParams));
      const search = (url.searchParams.get("search") || "").toLowerCase();
      const items = fixture.adminPurchases.filter((item) => (!search || JSON.stringify(item.details).toLowerCase().includes(search)) && url.searchParams.get("type") !== "store");
      return json({ data: { items, page: 1, limit: 25, total: items.length, totalPages: 1, stats: { totalRecords: fixture.adminPurchases.length, totalPlanPurchases: fixture.adminPurchases.length, totalStoreOrders: 0, totalPaidRevenue: 120, paidPlanRevenue: 120, paidStoreRevenue: 0 } } });
    }
    if (url.pathname === "/billing/studio-subscription") return json({ data: {
      planId: studioId, planName: "Studio Pro", expiresAt: null, previousExpiresAt: null, activatedAt: null, billingInterval: "month", status: "active", limits: {}, usage: {}, gallery: { planName: "Free", expiresAt: null, planId: null },
    } });
    if (/^\/billing\/(checkout-session\/|paypal\/orders\/)/.test(url.pathname)) {
      fixture.confirmations.push(url.pathname);
      return json({ data: plans[0] });
    }
    if (/^\/billing\/plans\/[^/]+\/checkout$/.test(url.pathname) && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      fixture.calls.push({ path: url.pathname, token: req.headers.access_token, body });
      if (req.headers.access_token !== "checkout-test-token") return json({ message: "Please log in." }, 401);
      if (fixture.mode === "validation") return json({ message: "Enter a valid phone number" }, 400);
      if (fixture.mode === "gateway") { res.writeHead(502, { "Content-Type": "text/html" }); res.end("<h1>Unavailable</h1>"); return; }
      if (fixture.mode === "missing") return json({ data: {} });
      if (fixture.mode === "slow") await delay(1000);
      return json({ data: { checkoutUrl: `${apiOrigin}/payment/${body.paymentProvider}?attempt=${fixture.calls.length - 1}` } });
    }
    if (url.pathname.startsWith("/payment/")) {
      const { body } = fixture.calls[Number(url.searchParams.get("attempt"))];
      const success = body.successUrl.replace("{CHECKOUT_SESSION_ID}", "fixture-session") + (body.paymentProvider === "paypal" ? "&token=fixture-order" : "");
      const escape = (value) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<h1>Isolated ${body.paymentProvider} payment fixture</h1><a id="success" href="${escape(success)}">Complete test payment</a><a id="cancel" href="${escape(body.cancelUrl)}">Cancel test payment</a>`);
      return;
    }
    return json({ data: [] });
  } catch (error) { res.writeHead(500); res.end(error.message); }
});

async function listen(server) { await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); }); return server.address().port; }
async function availablePort() { const probe = http.createServer(); const port = await listen(probe); await new Promise((resolve) => probe.close(resolve)); return port; }
async function waitForServer() {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (next.exitCode !== null) throw new Error(`Next dev exited (${next.exitCode}).\n${nextLog.slice(-7000)}`);
    try { const response = await fetch(`${appOrigin}/icon.svg`, { signal: AbortSignal.timeout(2000) }); if (response.ok) return; } catch { /* Startup is still in progress. */ }
    await delay(500);
  }
  throw new Error(`Next dev did not start.\n${nextLog.slice(-7000)}`);
}

(async () => {
  const puppeteer = browserModule();
  apiOrigin = `http://127.0.0.1:${await listen(server)}`;
  const port = await availablePort();
  appOrigin = `http://127.0.0.1:${port}`;
  next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root, windowsHide: true, env: { ...process.env, BASE_URL: apiOrigin, NEXT_PUBLIC_BASE_URL: apiOrigin, ROOT_DOMAIN: "checkout.invalid", NEXT_PUBLIC_ROOT_DOMAIN: "checkout.invalid", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => { nextLog = (nextLog + chunk).slice(-20000); });
  await waitForServer();
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await puppeteer.launch({ headless: true, ...(process.env.PUPPETEER_EXECUTABLE_PATH ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH } : fs.existsSync(chrome) ? { executablePath: chrome } : {}) });
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.setViewport({ width: 1440, height: 1000 });
  const runtimeErrors = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && /hydration|hydrated|maximum update depth|invalid hook/i.test(message.text())) runtimeErrors.push(message.text()); });
  await page.setCookie(
    { name: "access_token", value: "checkout-test-token", url: appOrigin, httpOnly: true },
    { name: "user", value: encodeURIComponent(JSON.stringify(user)), url: appOrigin, httpOnly: true },
  );
  let passed = 0;
  let failed = 0;
  const check = async (name, action) => {
    if (process.env.CHECKOUT_TEST_FILTER && !new RegExp(process.env.CHECKOUT_TEST_FILTER,"i").test(name)) return;
    fixture.offer = null; fixture.methods = { stripe: true, paypal: true }; fixture.mode = "success"; fixture.plansError = false;
    try { await action(); passed++; console.log(`PASS ${name}`); }
    catch (error) { failed++; console.error(`FAIL ${name}: ${error.stack}\nCurrent URL: ${page.url()}`); }
  };
  const visit = async (pathname) => {
    const response = await page.goto(appOrigin + pathname, { waitUntil: "domcontentloaded" });
    assert.equal(response.status(), 200, `Unexpected route response: ${response.status()}\n${nextLog.slice(-5000)}`);
    await page.waitForSelector("h1");
    if (await page.$("form[aria-busy]")) await page.waitForFunction(() => document.querySelector("form")?.getAttribute("aria-busy") !== "true");
    await page.evaluate(() => [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Reject optional")?.click());
  };
  const checkout = (id = galleryId, interval = "month", provider = "stripe", source = "plans") => `/plans/checkout/${id}?billingInterval=${interval}&paymentProvider=${provider}&source=${source}`;
  const fill = async () => {
    await page.waitForSelector('input[name="name"]');
    await page.waitForFunction(() => !document.querySelector('button[type="submit"]').disabled);
    await page.evaluate(() => {
      const values = { name: "  Checkout Buyer  ", email: "buyer@example.test", phone: "+8801700123456", street: " 12 Main Road ", apartment: " Suite 2 ", city: " Dhaka ", state: " Dhaka ", postalCode: " 1207 " };
      for (const [name, value] of Object.entries(values)) document.querySelector(`input[name="${name}"]`).value = value;
    });
    await page.click("#checkout-country");
    await page.type('input[aria-label="Search countries"]', "Bangladesh");
    await page.click('[cmdk-item][data-value="Bangladesh"]');
  };
  const submit = async () => { await fill(); await page.click('button[type="submit"]'); };
  const waitForPayment = () => page.waitForFunction((origin) => window.location.origin === origin && window.location.pathname.startsWith("/payment/"), {}, apiOrigin);

  await check("dedicated Studio pricing shows only Studio plans and preserves checkout navigation", async () => {
    await visit("/pricing/studio-manager?interval=year&provider=paypal");
    assert.match(await page.$eval("main h1", el=>el.textContent), /Studio Manager pricing/i);
    assert.equal(await page.$('[role="tablist"][aria-label="Products"]'),null);
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll("main article h2")].every(el=>el.textContent==="Studio Pro")));
    await page.waitForFunction(()=>[...document.querySelectorAll("main article")].some(el=>el.offsetParent!==null&&!el.querySelector("button").disabled));
    assert.equal(await page.$eval('select[aria-label="Payment method"]',el=>el.value),"paypal");
    await page.evaluate(()=>[...document.querySelectorAll("main article")].find(el=>el.offsetParent!==null).querySelector("button").click());
    await page.waitForSelector('form input[name="name"]');
    assert.equal(new URL(page.url()).searchParams.get("source"),"studio-pricing");
    assert.equal(new URL(page.url()).searchParams.get("billingInterval"),"year");
    await page.click('main a[href^="/pricing/studio-manager?"]');
    await page.waitForFunction(()=>location.pathname==="/pricing/studio-manager");
    await page.waitForFunction(()=>document.querySelector('select[aria-label="Payment method"]')?.value==="paypal");
    assert.equal(new URL(page.url()).searchParams.get("interval"),"year");
  });
  await check("dedicated Studio pricing honors Gallery offers in the checkout summary", async () => {
    fixture.offer={galleryPlanId:galleryId,galleryPlanName:"Grow",studioPlanId:studioId,studioPlanName:"Studio Pro",discountPercent:88,expiresAt:null};
    await visit("/pricing/studio-manager");
    assert.match(await page.$eval("main",el=>el.textContent),/88% off/);
    await page.waitForFunction(()=>[...document.querySelectorAll("main article")].some(el=>el.offsetParent!==null&&!el.querySelector("button").disabled));
    await page.evaluate(()=>[...document.querySelectorAll("main article")].find(el=>el.offsetParent!==null).querySelector("button").click());
    await page.waitForSelector('section[aria-label="Order summary"]');
    assert.match(await page.$eval('section[aria-label="Order summary"]',el=>el.textContent),/1\.44/);
  });
  await check("dedicated Studio pricing displays full inclusion without a paid checkout",async()=>{
    fixture.offer={galleryPlanId:galleryId,galleryPlanName:"Grow",studioPlanId:studioId,studioPlanName:"Studio Pro",discountPercent:100,expiresAt:null};
    await visit("/pricing/studio-manager");
    assert.match(await page.$eval("main",el=>el.textContent),/included free/i);
    const label=await page.evaluate(()=>[...document.querySelectorAll("main article")].find(el=>el.offsetParent!==null).querySelector("button").textContent);
    assert.match(label,/Open Studio Manager/);
  });
  await check("dedicated Studio pricing fits mobile without page overflow",async()=>{
    await page.setViewport({width:390,height:844});
    try {
      await visit("/pricing/studio-manager");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
      assert.ok(await page.evaluate(()=>[...document.querySelectorAll("article")].some(el=>el.offsetParent!==null)));
    } finally { await page.setViewport({width:1440,height:1000}); }
  });
  await check("required and optional fields are visibly separated for both customer types", async () => {
    await visit(checkout());
    for (const type of ["individual", "business"]) {
      await page.click(`input[name="customerType"][value="${type}"]`);
      const groups = await page.evaluate(() => Object.fromEntries(["required", "optional"].map((kind) => {
        const section = document.querySelector(`[data-checkout-section="${kind}"]`);
        return [kind, [...section.querySelectorAll("input, select")].filter((input) => !input.matches(":disabled")).map((input) => ({ name: input.name, required: input.required }))];
      })));
      assert.ok(groups.required.length >= 6);
      assert.ok(groups.required.every((input) => input.required), JSON.stringify(groups));
      assert.ok(groups.optional.every((input) => !input.required), JSON.stringify(groups));
      assert.equal(groups.required.some((input) => input.name === "companyName"), type === "business");
      assert.equal(groups.optional.some((input) => input.name === "taxOffice"), type === "business");
    }
  });

  await check("server-rendered form cannot expose billing fields through a native GET submission", async () => {
    const noJavaScript = await browser.newPage();
    try {
      await noJavaScript.setJavaScriptEnabled(false);
      await noJavaScript.goto(appOrigin + checkout(), { waitUntil: "domcontentloaded", timeout: 120000 });
      assert.equal(await noJavaScript.$eval("form", (form) => form.method), "post");
      assert.equal(await noJavaScript.$eval('button[type="submit"]', (button) => button.disabled), true);
      assert.equal(await noJavaScript.$eval("fieldset", (fieldset) => fieldset.disabled), true);
      assert.match(await noJavaScript.$eval("noscript", (node) => node.textContent), /Enable JavaScript/);
    } finally { await noJavaScript.close(); }
  });

  await check("pricing button opens a full page with correct plan, reload and back navigation", async () => {
    await visit("/pricing?product=studio-manager&interval=year&provider=paypal");
    await page.waitForFunction(() => [...document.querySelectorAll("article")].some((article) => article.offsetParent !== null && article.querySelector("h2")?.textContent === "Studio Pro" && !article.querySelector("button").disabled));
    await page.evaluate(() => [...document.querySelectorAll("article")].find((article) => article.offsetParent !== null && article.querySelector("h2")?.textContent === "Studio Pro").querySelector("button").click());
    await page.waitForSelector('form input[name="name"]');
    const url = new URL(page.url());
    assert.equal(url.pathname, `/plans/checkout/${studioId}`);
    assert.equal(url.searchParams.get("billingInterval"), "year");
    assert.equal(url.searchParams.get("paymentProvider"), "paypal");
    assert.equal(await page.$('[role="dialog"]'), null);
    assert.equal(await page.$eval('input[name="email"]', (input) => input.value), user.email);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector('form input[name="name"]');
    await page.click('main a[href^="/pricing?"]');
    await page.waitForFunction(() => location.pathname === "/pricing" && document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.includes("Studio Manager"));
    await page.waitForFunction(() => document.querySelector('select[aria-label="Payment method"]')?.value === "paypal");
    assert.equal(new URL(page.url()).searchParams.get("interval"), "year");
  });

  for (const [product, id] of [["client-gallery", galleryId], ["studio-manager", studioId]]) {
    for (const interval of ["month", "year"]) {
      for (const provider of ["stripe", "paypal"]) {
        await check(`${product} ${interval} ${provider}: submit exact customer details and payment return URLs`, async () => {
          await visit(checkout(id, interval, provider));
          assert.match(await page.$eval('section[aria-label="Order summary"]', (section) => section.textContent), interval === "year" ? /120\.00/ : /12\.00/);
          const before = fixture.calls.length;
          await submit(); await waitForPayment();
          assert.equal(fixture.calls.length, before + 1);
          const call = fixture.calls.at(-1);
          assert.equal(call.path, `/billing/plans/${id}/checkout`);
          assert.equal(call.token, "checkout-test-token");
          assert.equal(call.body.billingInterval, interval);
          assert.equal(call.body.paymentProvider, provider);
          assert.deepEqual(call.body.customer, { customerType: "individual", invoiceEmail: "buyer@example.test", name: "Checkout Buyer", email: "buyer@example.test", phone: "+8801700123456", address: { country: "Bangladesh", street: "12 Main Road", apartment: "Suite 2", city: "Dhaka", state: "Dhaka", postalCode: "1207" } });
          const destination = product === "studio-manager" ? "/dashboard/studio-management/subscription" : "/dashboard/client-gallery/storage";
          assert.equal(call.body.cancelUrl, `${appOrigin}${destination}?plan=cancel`);
          assert.equal(call.body.successUrl, `${appOrigin}${destination}?plan=success&${provider === "paypal" ? "provider=paypal" : "session_id={CHECKOUT_SESSION_ID}"}`);
        });
      }
    }
  }

  await check("business checkout requires company and VAT details and sends invoice fields", async () => {
    await visit(checkout(studioId, "year", "paypal"));
    await fill();
    await page.click('input[name="customerType"][value="business"]');
    const before = fixture.calls.length;
    await page.click('button[type="submit"]');
    assert.equal(await page.$eval("form", (form) => form.checkValidity()), false);
    assert.equal(fixture.calls.length, before);
    await page.evaluate(() => {
      const values = { companyName: " ABC Photography IKE ", vatNumber: "EL123456789", taxOffice: " Thessaloniki ", businessActivity: " Photography Services ", invoiceEmail: "invoices@example.test" };
      for (const [name, value] of Object.entries(values)) document.querySelector(`input[name="${name}"]`).value = value;
    });
    await page.click('button[type="submit"]'); await waitForPayment();
    assert.equal(fixture.calls.at(-1).body.customer.customerType, "business");
    assert.equal(fixture.calls.at(-1).body.customer.invoiceEmail, "invoices@example.test");
    assert.deepEqual(fixture.calls.at(-1).body.customer.business, { companyName: "ABC Photography IKE", vatNumber: "EL123456789", taxOffice: "Thessaloniki", businessActivity: "Photography Services" });
  });

  await check("switching back to Individual excludes business fields and their validation", async () => {
    await visit(checkout()); await fill();
    await page.click('input[name="customerType"][value="business"]');
    await page.$eval('input[name="vatNumber"]', (input) => { input.value = "invalid"; });
    await page.click('input[name="customerType"][value="individual"]');
    await page.click('button[type="submit"]'); await waitForPayment();
    assert.equal(fixture.calls.at(-1).body.customer.customerType, "individual");
    assert.equal(fixture.calls.at(-1).body.customer.business, undefined);
  });

  for (const [customerType, provider] of [["individual", "stripe"], ["business", "paypal"]]) {
    await check(`${customerType} submitted billing fields all appear in admin purchase details`, async () => {
      await visit(checkout(studioId, "year", provider)); await fill();
      if (customerType === "business") {
        await page.click('input[name="customerType"][value="business"]');
        await page.evaluate(() => {
          const values = { companyName: "ABC Photography IKE", vatNumber: "EL123456789", taxOffice: "Thessaloniki", businessActivity: "Photography Services", invoiceEmail: "invoices@example.test" };
          for (const [name, value] of Object.entries(values)) document.querySelector(`input[name="${name}"]`).value = value;
        });
      } else {
        await page.evaluate(() => { for (const name of ["apartment", "state", "postalCode", "invoiceEmail"]) document.querySelector(`input[name="${name}"]`).value = ""; });
      }
      if (process.env.CHECKOUT_SCREENSHOT_DIR && customerType === "business") {
        fs.mkdirSync(process.env.CHECKOUT_SCREENSHOT_DIR, { recursive: true });
        await page.setViewport({ width: 390, height: 900 });
        await page.screenshot({ path: path.join(process.env.CHECKOUT_SCREENSHOT_DIR, "business-checkout.png"), fullPage: true });
        await page.setViewport({ width: 1440, height: 1000 });
      }
      await page.click('button[type="submit"]'); await waitForPayment();
      const saved = fixture.calls.at(-1).body.customer;
      fixture.adminPurchases = [{
        id: `purchase-${customerType}`, recordType: "plan", userId: "test-owner", createdAt: "2026-12-27T12:00:00Z", amount: 120,
        currency: "EUR", status: "paid", paymentStatus: "paid", paymentProvider: provider, source: "checkout",
        user: { ...user, name: "Changed account name", email: "changed@example.test" },
        details: { planName: "Studio Pro", productType: "studio-manager", billingInterval: "year", billingCustomer: saved },
      }];
      await page.setCookie({ name: "user", value: encodeURIComponent(JSON.stringify({ ...user, role: "admin" })), url: appOrigin, httpOnly: true });
      try {
        await visit("/admin/purchase-history");
        await page.select('select[aria-label="Purchase type"]', "plans");
        const requestsBefore = fixture.historyRequests.length;
        await page.click('button[type="submit"]');
        const deadline = Date.now() + 30000;
        while (fixture.historyRequests.length <= requestsBefore && Date.now() < deadline) await delay(25);
        await page.waitForFunction(() => !document.querySelector('button[type="submit"]')?.disabled);
        assert.equal(fixture.historyRequests.at(-1).type, "plans");
        assert.ok(fixture.historyRequests.length > requestsBefore);
        const row = await page.waitForSelector("tbody tr");
        assert.match(await row.evaluate((node) => node.textContent), /Checkout Buyer/);
        if (customerType === "business") assert.match(await row.evaluate((node) => node.textContent), /ABC Photography IKE/);
        await row.$eval("button", (button) => button.click());
        await page.waitForSelector('[aria-label="Saved billing details"]');
        const shown = await page.$eval('[aria-label="Saved billing details"]', (node) => Object.fromEntries([...node.querySelectorAll("dl > div")].map((line) => [line.querySelector("dt").textContent, line.querySelector("dd").textContent])));
        const expected = {
          [customerType === "business" ? "Contact person" : "Full name"]: saved.name,
          "Contact email": saved.email, "Phone number": saved.phone, "Invoice email": saved.invoiceEmail,
          Country: saved.address.country, "Street and number": saved.address.street, "Apartment / suite": saved.address.apartment || "Not provided",
          City: saved.address.city, "State / region": saved.address.state || "Not provided", "Postal code": saved.address.postalCode || "Not provided",
          ...(customerType === "business" ? { "Company / business name": saved.business.companyName, "VAT / tax number (ΑΦΜ)": saved.business.vatNumber, "Tax office (ΔΟΥ)": saved.business.taxOffice, "Business activity": saved.business.businessActivity } : {}),
        };
        assert.deepEqual(shown, expected);
        assert.match(await page.$eval('[aria-label="Saved billing details"]', (node) => node.textContent), new RegExp(customerType === "business" ? "Business" : "Individual"));
        if (process.env.CHECKOUT_SCREENSHOT_DIR && customerType === "business") await page.screenshot({ path: path.join(process.env.CHECKOUT_SCREENSHOT_DIR, "admin-billing-details.png"), fullPage: true });
      } finally {
        await page.setCookie({ name: "user", value: encodeURIComponent(JSON.stringify(user)), url: appOrigin, httpOnly: true });
      }
    });
  }

  await check("invalid invoice email blocks checkout without making optional email mandatory", async () => {
    await visit(checkout()); await fill();
    const before = fixture.calls.length;
    await page.$eval('input[name="invoiceEmail"]', (input) => { input.value = "bad-email"; });
    await page.click('button[type="submit"]');
    assert.equal(await page.$eval('input[name="invoiceEmail"]', (input) => input.validity.typeMismatch), true);
    assert.equal(fixture.calls.length, before);
    await page.$eval('input[name="invoiceEmail"]', (input) => { input.value = ""; });
    await page.click('button[type="submit"]'); await waitForPayment();
    assert.equal(fixture.calls.at(-1).body.customer.invoiceEmail, "buyer@example.test");
  });

  await check("invalid VAT blocks business checkout, while formatted tax numbers are accepted", async () => {
    await visit(checkout()); await fill();
    await page.click('input[name="customerType"][value="business"]');
    await page.$eval('input[name="companyName"]', (input) => { input.value = "Photo Studio"; });
    await page.$eval('input[name="vatNumber"]', (input) => { input.value = "not-a-number"; });
    const before = fixture.calls.length;
    await page.click('button[type="submit"]');
    assert.equal(await page.$eval('input[name="vatNumber"]', (input) => input.validity.patternMismatch), true);
    assert.equal(fixture.calls.length, before);
    await page.$eval('input[name="vatNumber"]', (input) => { input.value = "12-3456789"; });
    await page.click('button[type="submit"]'); await waitForPayment();
    assert.equal(fixture.calls.at(-1).body.customer.business.vatNumber, "12-3456789");
  });

  await check("required fields and invalid email block payment creation", async () => {
    await visit(checkout());
    const before = fixture.calls.length;
    await page.$eval('input[name="name"]', (input) => { input.value = ""; });
    await page.click('button[type="submit"]');
    assert.equal(await page.$eval("form", (form) => form.checkValidity()), false);
    await fill(); await page.$eval('input[name="email"]', (input) => { input.value = "bad-email"; });
    await page.click('button[type="submit"]');
    assert.equal(await page.$eval("form", (form) => form.checkValidity()), false);
    assert.equal(fixture.calls.length, before);
  });
  await check("optional address fields may be left empty", async () => {
    await visit(checkout()); await fill();
    await page.evaluate(() => { for (const name of ["apartment", "state", "postalCode"]) document.querySelector(`input[name="${name}"]`).value = ""; });
    await page.click('button[type="submit"]'); await waitForPayment();
    assert.deepEqual(fixture.calls.at(-1).body.customer.address, { country: "Bangladesh", street: "12 Main Road", apartment: "", city: "Dhaka", state: "", postalCode: "" });
  });
  for (const [mode, message] of [["validation", "Enter a valid phone number"], ["gateway", "Service temporarily unavailable"], ["missing", "Checkout URL missing."]]) {
    await check(`${mode} payment failure preserves input and permits retry`, async () => {
      fixture.mode = mode;
      await visit(checkout());
      const before = fixture.calls.length;
      await submit();
      await page.waitForSelector('[role="alert"]');
      assert.ok((await page.$eval('[role="alert"]', (node) => node.textContent)).includes(message));
      assert.equal(fixture.calls.length, before + 1, "Payment creation must not automatically retry");
      assert.equal(await page.$eval('input[name="street"]', (input) => input.value.trim()), "12 Main Road");
      fixture.mode = "success";
      await page.click('button[type="submit"]'); await waitForPayment();
      assert.equal(fixture.calls.length, before + 2);
    });
  }
  await check("pending payment disables fields and prevents duplicate submission", async () => {
    fixture.mode = "slow";
    await visit(checkout());
    const before = fixture.calls.length;
    await submit();
    await page.waitForSelector("form > fieldset[disabled]");
    assert.equal(await page.$eval('button[type="submit"]', (button) => button.disabled), true);
    await page.$eval("form", (form) => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await waitForPayment();
    assert.equal(fixture.calls.length, before + 1);
  });
  for (const [id, interval] of [["missing", "month"], [inactiveId, "month"], [freeId, "month"], [monthlyId, "year"]]) {
    await check(`unavailable selection ${id}/${interval} cannot submit payment`, async () => {
      const before = fixture.calls.length;
      await visit(checkout(id, interval));
      assert.equal(await page.$eval("h1", (h1) => h1.textContent), "Plan unavailable");
      assert.equal(await page.$("form"), null);
      assert.equal(fixture.calls.length, before);
    });
  }
  await check("plans API outage shows recoverable unavailable page", async () => {
    fixture.plansError = true;
    await visit(checkout());
    assert.match(await page.$eval("main", (main) => main.textContent), /Plans could not be loaded/);
    assert.equal(await page.$("form"), null);
  });
  for (const [requested, enabled] of [["stripe", "paypal"], ["paypal", "stripe"]]) {
    await check(`disabled ${requested} falls back to enabled ${enabled}`, async () => {
      fixture.methods = { stripe: enabled === "stripe", paypal: enabled === "paypal" };
      await visit(checkout(galleryId, "month", requested));
      assert.match(await page.$eval('button[type="submit"]', (button) => button.textContent), new RegExp(enabled, "i"));
      await submit(); await waitForPayment();
      assert.equal(fixture.calls.at(-1).body.paymentProvider, enabled);
    });
  }
  await check("no payment methods disables checkout", async () => {
    fixture.methods = { stripe: false, paypal: false };
    await visit(checkout());
    assert.equal(await page.$eval('button[type="submit"]', (button) => button.disabled), true);
    assert.match(await page.$eval('[role="alert"]', (alert) => alert.textContent), /No paid checkout provider/);
  });
  await check("dashboard buy button navigates to the same checkout page", async () => {
    await visit("/dashboard/client-gallery/storage");
    await page.waitForFunction(() => [...document.querySelectorAll("article")].some((article) => article.querySelector("h2")?.textContent === "Grow" && !article.querySelector("button")?.disabled));
    await page.evaluate(() => [...document.querySelectorAll("article")].find((article) => article.querySelector("h2")?.textContent === "Grow").querySelector("button").click());
    await page.waitForSelector('form input[name="name"]');
    assert.equal(new URL(page.url()).searchParams.get("source"), "storage");
    assert.equal(await page.$eval("main a", (link) => link.getAttribute("href")), "/dashboard/client-gallery/storage");
  });
  for (const [id, provider, confirmation] of [[galleryId, "stripe", "/billing/checkout-session/fixture-session"], [studioId, "paypal", "/billing/paypal/orders/fixture-order/capture"]]) {
    await check(`${provider} success return confirms payment in the correct dashboard`, async () => {
      await visit(checkout(id, "month", provider));
      await submit(); await waitForPayment();
      const before = fixture.confirmations.length;
      await page.click("#success");
      await page.waitForFunction(() => location.pathname.includes("/dashboard/"));
      const deadline = Date.now() + 60000;
      while (fixture.confirmations.length === before && Date.now() < deadline) await delay(100);
      assert.ok(fixture.confirmations.slice(before).includes(confirmation));
    });
  }
  await check("cancel return does not confirm or activate payment", async () => {
    await visit(checkout()); await submit(); await waitForPayment();
    const before = fixture.confirmations.length;
    await page.click("#cancel");
    await page.waitForFunction(() => location.pathname === "/dashboard/client-gallery/storage");
    await page.waitForFunction(() => [...document.querySelectorAll("h1")].some((h1) => h1.textContent.includes("Storage")));
    assert.equal(fixture.confirmations.length, before);
  });
  for (const width of [320, 390, 768, 1440]) {
    await check(`checkout layout fits ${width}px viewport`, async () => {
      await page.setViewport({ width, height: 900 });
      await visit(checkout());
      const dimensions = await page.evaluate(() => ({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, inputs: [...document.querySelectorAll("form input")].map((input) => ({ left: input.getBoundingClientRect().left, right: input.getBoundingClientRect().right })) }));
      assert.ok(dimensions.scrollWidth <= dimensions.width, JSON.stringify(dimensions));
      assert.ok(dimensions.inputs.every((input) => input.left >= 0 && input.right <= dimensions.width), JSON.stringify(dimensions));
    });
  }
  await check("expired login redirects to login without creating a payment", async () => {
    await page.deleteCookie({ name: "access_token", url: appOrigin });
    try {
      await visit(checkout());
      const before = fixture.calls.length;
      await submit();
      await page.waitForFunction(() => location.pathname === "/login");
      assert.equal(fixture.calls.length, before + 1);
      assert.notEqual(fixture.calls.at(-1).token, "checkout-test-token");
    } finally { await page.setCookie({ name: "access_token", value: "checkout-test-token", url: appOrigin, httpOnly: true }); }
  });
  await check("no uncaught browser errors or hydration failures", async () => { assert.deepEqual(runtimeErrors, []); });
  console.log(`Browser checkout tests: ${passed} passed, ${failed} failed. Payment provider and database are fixtures.`);
  if (failed) { console.error(nextLog.slice(-5000)); process.exitCode = 1; }
})().catch((error) => { console.error(error.stack); console.error(nextLog.slice(-7000)); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (next && next.exitCode === null) {
    if (process.platform === "win32") { try { execFileSync("taskkill", ["/pid", String(next.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }); } catch { /* Already stopped. */ } }
    else next.kill("SIGTERM");
  }
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

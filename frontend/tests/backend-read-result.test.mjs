import { test } from "node:test";
import assert from "node:assert/strict";
import { unwrapBackendRead } from "../lib/backend-read-result.ts";

test("successful API read preserves its original payload", () => {
  assert.deepEqual(unwrapBackendRead({ ok: true, data: { data: [1, 2] } }), { data: [1, 2] });
});

test("temporary outage becomes a caller-side Error with the HTTP status", () => {
  assert.throws(() => unwrapBackendRead({ ok: false, error: { statusCode: 502, message: "Service temporarily unavailable. Please try again." } }),
    error => error.name === "BackendReadError" && error.statusCode === 502 && /temporarily unavailable/.test(error.message));
});

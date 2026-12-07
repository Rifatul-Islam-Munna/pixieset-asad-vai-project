const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isDashboardReadPath } = require('../lib/dashboard-read-path.ts');
test('allows only known owner-dashboard read endpoints', () => {
  const id = 'a'.repeat(24);
  for (const path of ['/collections', '/collections/dashboard-notifications', '/collections/' + id + '?compact=1', '/collections/' + id + '/images/direct-upload/status', '/store/orders?collectionId=' + id, '/settings/email-template', '/homepages/me']) assert.equal(isDashboardReadPath(path), true, path);
  for (const path of ['https://evil.test', '//evil.test', '/admin/users', '/collections/../admin', '/collections/%2e%2e/admin', '/collections/' + id + '/original-download', '/user/password', '/collections#anything', '/collections\\evil.test']) assert.equal(isDashboardReadPath(path), false, path);
});

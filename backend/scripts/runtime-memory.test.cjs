const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../ecosystem.config.cjs'), 'utf8');
const mb = 1024 * 1024;
function config(containerMb, env = {}, hostMb = 32768) {
  const module = { exports: {} };
  runInNewContext(source, {
    module,
    require: (name) => {
      assert.equal(name, 'node:os');
      return { totalmem: () => hostMb * mb };
    },
    process: { constrainedMemory: () => containerMb * mb, env },
  });
  return module.exports.apps[0];
}

test('container limits govern heap and RSS instead of host RAM', () => {
  for (const limit of [512, 1024, 2048, 4096, 8192]) {
    const app = config(limit);
    const heap = Number(app.node_args.split('=')[1]);
    const restart = Number(app.max_memory_restart.slice(0, -1));
    assert.ok(heap <= limit * 0.6);
    assert.ok(restart > heap);
    assert.ok(restart <= limit * 0.85);
    assert.equal(app.instances, 1);
    assert.ok(Array.from(app.stop_exit_codes).includes(78));
  }
  assert.equal(Number(config(4096).node_args.split('=')[1]), 1024);
});

test('unlimited containers use host RAM with a bounded default heap', () => {
  assert.equal(config(0).node_args, '--max-old-space-size=1024');
  assert.equal(config(0).max_memory_restart, '1664M');
  assert.equal(config(8192, {}, 1024).node_args, '--max-old-space-size=614');
});

test('explicit heap is respected within the container budget', () => {
  const env = { BACKEND_MAX_OLD_SPACE_SIZE_MB: '2048', BACKEND_MAX_MEMORY_RESTART: '3000M' };
  assert.equal(config(4096, env).node_args, '--max-old-space-size=2048');
  assert.equal(config(4096, env).max_memory_restart, '3000M');
  assert.equal(config(1024, env).node_args, '--max-old-space-size=614');
  for (const invalid of ['', 'garbage', 'Infinity', '-1', '0', '1.5']) {
    assert.equal(config(4096, { BACKEND_MAX_OLD_SPACE_SIZE_MB: invalid }).node_args, '--max-old-space-size=1024');
  }
});

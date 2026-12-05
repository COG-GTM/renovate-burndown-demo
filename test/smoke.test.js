const assert = require('assert');
const http = require('http');
const { createApp, OrderSchema, totalQty, signToken, hasPatchedRuntime, assertPatchedRuntime } = require('../src/server');
const jwt = require('jsonwebtoken');
const _ = require('lodash');
const minimist = require('minimist');

function request(server, method, path, body) {
  return new Promise((resolve, reject) => {
    const data = typeof body === 'string' ? body : body ? JSON.stringify(body) : null;
    const req = http.request(
      { port: server.address().port, method, path, headers: { 'content-type': 'application/json' } },
      (res) => {
        let buf = '';
        res.on('data', (c) => (buf += c));
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(buf) }));
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  const order = { orderId: 'o-1', items: [{ sku: 'A', qty: 2 }, { sku: 'B', qty: 3 }] };
  assert.strictEqual(OrderSchema.safeParse(order).success, true);
  assert.strictEqual(OrderSchema.safeParse({ orderId: '', items: [] }).success, false);
  assert.strictEqual(totalQty(order), 5);

  assert.strictEqual(hasPatchedRuntime(), true);
  assert.strictEqual(hasPatchedRuntime('16.20.2'), false);
  assert.strictEqual(hasPatchedRuntime('24.14.0'), false);
  assert.strictEqual(hasPatchedRuntime('24.14.1'), true);
  assert.strictEqual(hasPatchedRuntime('25.9.0'), false);
  assert.strictEqual(hasPatchedRuntime('24.14.2-pre'), true);
  assert.strictEqual(hasPatchedRuntime('26.0.0'), false);
  assert.throws(() => assertPatchedRuntime('24.14.0'), /CVE-2026-21710/);
  assert.doesNotThrow(() => assertPatchedRuntime());

  const token = signToken({ sub: 'u1' }, 'secret');
  assert.strictEqual(jwt.verify(token, 'secret', { algorithms: ['HS256'] }).sub, 'u1');

  assert.deepStrictEqual(_.pick({ a: 1, b: 2 }, ['a']), { a: 1 });
  assert.strictEqual(minimist(['--port', '8080']).port, 8080);

  const server = createApp().listen(0);
  try {
    const h = await request(server, 'GET', '/health');
    assert.strictEqual(h.status, 200);
    const ok = await request(server, 'POST', '/orders', order);
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.body.totalQty, 5);
    const bad = await request(server, 'POST', '/orders', { orderId: 'x', items: [] });
    assert.strictEqual(bad.status, 400);
    const malformed = await request(server, 'POST', '/orders', '{"orderId": "secret@example.com",');
    assert.strictEqual(malformed.status, 400);
    assert.deepStrictEqual(malformed.body, { error: 'invalid JSON body' });
  } finally {
    server.close();
  }
  console.log('smoke tests passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

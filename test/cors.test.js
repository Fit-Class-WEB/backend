const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

test('the hosted FitClass API accepts registration from its Vercel frontend', async t => {
  process.env.RENDER_EXTERNAL_HOSTNAME = 'fitclassbackend.onrender.com';
  process.env.FRONTEND_URL = 'http://localhost:5173';
  const app = require('../server');
  const server = app.listen(0);
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const url = `http://127.0.0.1:${server.address().port}/api/auth/register`;
  const hostedOrigin = 'https://frontend-ecru-nine-50.vercel.app';
  const localOrigin = 'http://localhost:5173';
  for (const [origin, expected] of [[hostedOrigin, hostedOrigin], [localOrigin, localOrigin], ['https://example.test', null]]) {
    const response = await fetch(url, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), expected);
  }
});

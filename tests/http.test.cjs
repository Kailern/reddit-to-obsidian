const assert = require('node:assert');
const http = require('node:http');
const { requestBinary, requestText } = require('../dist/tests.cjs');

async function main() {
  const cookies = [];
  let crossHostRequests = 0;
  let mediaRequests = 0;
  const server = http.createServer((req, res) => {
    cookies.push({ url: req.url, cookie: req.headers.cookie || null, userAgent: req.headers['user-agent'] || null });
    if (req.url === '/start') {
      res.writeHead(302, { Location: '/final' });
      res.end();
      return;
    }
    if (req.url === '/final') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      return;
    }
    if (req.url === '/cross') {
      const address = server.address();
      res.writeHead(302, { Location: `http://localhost:${address.port}/leak` });
      res.end();
      return;
    }
    if (req.url === '/leak') {
      crossHostRequests += 1;
      res.writeHead(200);
      res.end('ne doit pas être appelé');
      return;
    }
    if (req.url === '/status') {
      res.writeHead(403, { 'Content-Type': 'text/html' });
      res.end('<title>Blocked</title>');
      return;
    }
    if (req.url === '/image') {
      mediaRequests += 1;
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(Buffer.from([137, 80, 78, 71]));
      return;
    }
    if (req.url === '/media-start') {
      const address = server.address();
      res.writeHead(302, { Location: `http://localhost:${address.port}/image` });
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  try {
    const redirected = await requestText(`${base}/start`, {
      cookie: 'reddit_session=dummy',
      timeoutMs: 2000,
    });
    assert.strictEqual(redirected.status, 200);
    assert.strictEqual(redirected.body, '{"ok":true}');
    assert.strictEqual(redirected.url, `${base}/final`);
    assert.strictEqual(redirected.redirectUrl, null);
    assert.strictEqual(redirected.redirects, 1);
    assert.strictEqual(cookies.length, 2);
    assert.ok(cookies.every((entry) => entry.cookie === 'reddit_session=dummy'));
    assert.ok(cookies.every((entry) => entry.userAgent.includes('reddit-to-obsidian')));

    const cross = await requestText(`${base}/cross`, {
      cookie: 'reddit_session=dummy',
      timeoutMs: 2000,
    });
    assert.strictEqual(cross.status, 302);
    assert.ok(cross.redirectUrl.startsWith('http://localhost:'));
    assert.strictEqual(crossHostRequests, 0, 'le cookie ne doit pas être envoyé vers une autre origine');

    const forbidden = await requestText(`${base}/status`, { timeoutMs: 2000 });
    assert.strictEqual(forbidden.status, 403);
    assert.strictEqual(forbidden.body, '<title>Blocked</title>');

    const binary = await requestBinary(`${base}/image`, {
      timeoutMs: 2000,
      allowedHosts: ['127.0.0.1'],
    });
    assert.ok(Buffer.isBuffer(binary.body));
    assert.deepStrictEqual([...binary.body], [137, 80, 78, 71]);

    const media = await requestBinary(`${base}/media-start`, {
      timeoutMs: 2000,
      allowCrossOriginRedirects: true,
      allowedHosts: ['127.0.0.1', 'localhost'],
    });
    assert.strictEqual(media.status, 200);
    assert.deepStrictEqual([...media.body], [137, 80, 78, 71]);
    assert.strictEqual(media.redirects, 1);

    const beforeBlockedMedia = mediaRequests;
    const blockedMedia = await requestBinary(`${base}/media-start`, {
      timeoutMs: 2000,
      allowCrossOriginRedirects: true,
      allowedHosts: ['127.0.0.1'],
    });
    assert.ok(blockedMedia.redirectUrl.startsWith('http://localhost:'));
    assert.strictEqual(mediaRequests, beforeBlockedMedia, 'un hôte média non autorisé ne doit pas être appelé');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('Tests HTTP local : OK');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

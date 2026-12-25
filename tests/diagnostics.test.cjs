const assert = require('node:assert');
const { assertSameUser, validateJsonResponse } = require('../dist/tests.cjs');

function response(overrides = {}) {
  return {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: '{}',
    url: 'https://old.reddit.com/api/me.json',
    redirectUrl: null,
    redirects: 0,
    ...overrides,
  };
}

assert.doesNotThrow(() => validateJsonResponse(response(), 'Validation du compte'));

assert.throws(
  () => validateJsonResponse(response({
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: '<html><title>Bienvenue sur Reddit</title></html>',
  }), 'Validation du compte'),
  (error) => {
    assert.match(error.message, /Validation du compte/);
    assert.match(error.message, /Content-Type text\/html/);
    assert.match(error.message, /Bienvenue sur Reddit/);
    assert.match(error.message, /accueil ou de login/);
    return true;
  },
);

assert.throws(
  () => validateJsonResponse(response({
    status: 302,
    redirectUrl: 'https://www.reddit.com/login/?dest=https%3A%2F%2Fold.reddit.com%2Fuser%2Ftest%2Fsaved',
  }), 'Accès à la liste saved'),
  /Accès à la liste saved.*redirige vers https:\/\/www\.reddit\.com\/login/,
);

assert.throws(
  () => validateJsonResponse(response({
    status: 403,
    headers: { 'content-type': 'text/html' },
    body: '<title>Blocked</title>',
  }), 'Accès à la liste saved'),
  /Accès à la liste saved.*HTTP 403.*filtre la requête/,
);

assert.throws(
  () => validateJsonResponse(response({ status: 429 }), 'Validation du compte'),
  /Validation du compte.*HTTP 429.*limite le taux/,
);

assert.doesNotThrow(() => assertSameUser('TestUser', 'testuser'));
assert.throws(() => assertSameUser('other', 'testuser'), /u\/testuser.*u\/other/);

console.log('Tests diagnostic Reddit : OK');

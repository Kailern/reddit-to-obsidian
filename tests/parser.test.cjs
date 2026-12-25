const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {
  parseSavedPage,
  decodeEntities,
  htmlToMarkdown,
  sanitizeFileName,
  sanitizeFolderName,
  absolutize,
  extractCookieValue,
  buildRedditCookieHeader,
} = require('../dist/tests.cjs');

const html = fs.readFileSync(path.join(__dirname, 'fixture-saved.html'), 'utf8');
const page = parseSavedPage(html, 'https://old.reddit.com');

// --- parseSavedPage ---
assert.strictEqual(page.posts.length, 2, 'deux posts link attendus (le commentaire est ignoré)');

const [p1, p2] = page.posts;
assert.strictEqual(p1.id, 'abc123');
assert.strictEqual(p1.title, 'Mon super post & astuce');
assert.strictEqual(p1.subreddit, 'ObsidianMD');
assert.strictEqual(p1.author, 'alice');
assert.strictEqual(p1.score, 42);
assert.strictEqual(p1.numComments, 12);
assert.strictEqual(p1.createdIso, '2024-05-01T10:00:00+00:00');
assert.strictEqual(p1.permalink, 'https://old.reddit.com/r/ObsidianMD/comments/abc123/mon_super_post/');
assert.strictEqual(p1.over18, false);
assert.ok(p1.selftext.includes('Texte du post avec [un lien](https://example.com) & des entités.'), 'selftext converti en markdown: ' + p1.selftext);
assert.ok(p1.selftext.includes('- Item un'), 'liste convertie: ' + p1.selftext);
assert.ok(p1.selftext.includes('- Item deux'));

assert.strictEqual(p2.id, 'def456');
assert.strictEqual(p2.title, 'Un article intéressant');
assert.strictEqual(p2.subreddit, 'python');
assert.strictEqual(p2.score, 1234, 'score avec séparateur de milliers');
assert.strictEqual(p2.numComments, 45);
assert.strictEqual(p2.contentUrl, 'https://example.com/article');
assert.strictEqual(p2.permalink, 'https://old.reddit.com/r/python/comments/def456/un_article/');
assert.strictEqual(p2.selftext, '', 'post lien sans selftext');

assert.strictEqual(page.nextPath, '/user/testuser/saved?count=25&after=t3_def456', 'entité &amp; décodée dans next');

// Page sans bouton next
const lastPage = parseSavedPage('<div class="thing id-t3_x1 link" data-fullname="t3_x1" data-subreddit="test" data-author="a"><p class="title"><a class="title" href="/r/test/comments/x1/t/">T</a></p><ul class="flat-list buttons"><li class="first"><a class="comments" href="/r/test/comments/x1/t/">comment</a></li></ul></div>', 'https://old.reddit.com');
assert.strictEqual(lastPage.nextPath, null);
assert.strictEqual(lastPage.posts.length, 1);
assert.strictEqual(lastPage.posts[0].numComments, null, '"comment" sans nombre -> null');
assert.strictEqual(lastPage.posts[0].permalink, 'https://old.reddit.com/r/test/comments/x1/t/');

// --- utils ---
assert.strictEqual(decodeEntities('&amp;&lt;&gt;&quot;&#39;&#x27;&nbsp;'), '&<>"\'\' ');
assert.strictEqual(decodeEntities('&#233;'), 'é');
assert.strictEqual(htmlToMarkdown('<p>Bonjour<br>monde</p>'), 'Bonjour\nmonde');
assert.strictEqual(htmlToMarkdown('<a href="https://x.com">X</a>'), '[X](https://x.com)');
assert.strictEqual(sanitizeFileName('a/b:c*d?e"f<g>h|i#j'), 'a b c d e f g h i j');
assert.strictEqual(sanitizeFileName('   '), 'sans-titre');
assert.strictEqual(sanitizeFolderName('r/ObsidianMD'), 'r-ObsidianMD');
assert.strictEqual(absolutize('/r/test/comments/x1/', 'https://old.reddit.com'), 'https://old.reddit.com/r/test/comments/x1/');
assert.strictEqual(absolutize('https://example.com/a', 'https://old.reddit.com'), 'https://example.com/a');
assert.strictEqual(extractCookieValue('reddit_session=abc; token=def', 'reddit_session'), 'abc');
assert.strictEqual(extractCookieValue('token=def; reddit_session=abc', 'reddit_session'), 'abc');
assert.strictEqual(buildRedditCookieHeader('abc'), 'reddit_session=abc');
assert.strictEqual(buildRedditCookieHeader('reddit_session=abc; token=def'), 'reddit_session=abc');
assert.strictEqual(buildRedditCookieHeader('abc=='), 'reddit_session=abc==');
assert.throws(() => buildRedditCookieHeader(''), /reddit_session/);
assert.throws(() => buildRedditCookieHeader('abc; token=def'), /une seule valeur/);
assert.throws(() => buildRedditCookieHeader('token=def'), /pas un autre cookie/);

console.log('Tous les tests passent.');

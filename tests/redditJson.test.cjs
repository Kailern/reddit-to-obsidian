const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parseIdentity, parseSavedListing } = require('../dist/tests.cjs');

const identity = parseIdentity(fs.readFileSync(path.join(__dirname, 'fixture-me.json'), 'utf8'));
assert.strictEqual(identity.username, 'testuser');
assert.strictEqual(identity.modhash, 'dummy-modhash');
assert.throws(() => parseIdentity('{"data":{"name":"testuser","modhash":""}}'), /non authentifiée/);
assert.throws(() => parseIdentity('<title>Bienvenue sur Reddit</title>'), /JSON valide/);

const listing = parseSavedListing(fs.readFileSync(path.join(__dirname, 'fixture-saved.json'), 'utf8'));
assert.strictEqual(listing.posts.length, 2, 'les commentaires saved sont ignorés');
assert.strictEqual(listing.after, 't3_def456');

const [first, second] = listing.posts;
assert.strictEqual(first.id, 'abc123');
assert.strictEqual(first.title, 'Mon super post & astuce');
assert.strictEqual(first.subreddit, 'ObsidianMD');
assert.strictEqual(first.author, 'alice');
assert.strictEqual(first.score, 42);
assert.strictEqual(first.numComments, 12);
assert.strictEqual(first.createdIso, '2024-05-01T10:00:00.000Z');
assert.strictEqual(first.permalink, 'https://old.reddit.com/r/ObsidianMD/comments/abc123/mon_super_post/');
assert.strictEqual(first.selftext, 'Texte du post avec **Markdown** et [un lien](https://example.com).');
assert.strictEqual(first.over18, false);

assert.strictEqual(second.id, 'def456');
assert.strictEqual(second.contentUrl, 'https://example.com/article');
assert.strictEqual(second.permalink, 'https://old.reddit.com/r/python/comments/def456/un_article/');
assert.strictEqual(second.score, 1234);
assert.strictEqual(second.numComments, 45);
assert.strictEqual(second.over18, true);

const empty = parseSavedListing('{"kind":"Listing","data":{"children":[],"after":null}}');
assert.strictEqual(empty.posts.length, 0);
assert.strictEqual(empty.after, null);
assert.throws(() => parseSavedListing('{"data":{}}'), /children absent/);

console.log('Tests JSON Reddit : OK');

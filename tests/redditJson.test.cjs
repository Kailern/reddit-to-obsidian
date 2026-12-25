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

const gallery = parseSavedListing(fs.readFileSync(path.join(__dirname, 'fixture-gallery.json'), 'utf8'));
assert.strictEqual(gallery.posts.length, 1);
const galleryPost = gallery.posts[0];
assert.strictEqual(galleryPost.isSelf, false);
assert.strictEqual(galleryPost.media.length, 2);
assert.strictEqual(galleryPost.media[0].id, 'img1');
assert.strictEqual(galleryPost.media[0].kind, 'image');
assert.strictEqual(galleryPost.media[0].caption, 'Première image');
assert.ok(galleryPost.media[0].url.includes('&format=pjpg'));
assert.ok(!galleryPost.media[0].url.includes('&amp;'));
assert.strictEqual(galleryPost.media[1].id, 'gif1');
assert.strictEqual(galleryPost.media[1].kind, 'gif');
assert.strictEqual(galleryPost.media[1].url, 'https://preview.redd.it/gif1.gif?s=def');

const directImage = parseSavedListing(JSON.stringify({
  data: {
    after: null,
    children: [{
      kind: 't3',
      data: {
        id: 'image1',
        name: 't3_image1',
        title: 'Direct image',
        post_hint: 'image',
        url: 'https://i.redd.it/direct.png',
        permalink: '/r/pics/comments/image1/direct/',
      },
    }],
  },
}));
assert.strictEqual(directImage.posts[0].media.length, 1);
assert.strictEqual(directImage.posts[0].media[0].url, 'https://i.redd.it/direct.png');
assert.strictEqual(directImage.posts[0].media[0].mimeType, 'image/png');

const htmlText = parseSavedListing(JSON.stringify({
  data: {
    after: null,
    children: [{
      kind: 't3',
      data: {
        id: 'text1',
        name: 't3_text1',
        title: 'HTML text',
        selftext: '',
        selftext_html: '&lt;p&gt;Hello &lt;strong&gt;world&lt;/strong&gt;&lt;/p&gt;',
        permalink: '/r/test/comments/text1/html/',
      },
    }],
  },
}));
assert.strictEqual(htmlText.posts[0].selftext, 'Hello world');

console.log('Tests JSON Reddit : OK');

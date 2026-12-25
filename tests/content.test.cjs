const assert = require('node:assert');
const {
  appendMissingContent,
  contentBlocks,
  mediaEmbed,
  mediaExtension,
  noteFileName,
  hasLegacyPostIdSuffix,
} = require('../dist/tests.cjs');

const permalink = 'https://old.reddit.com/r/comics/comments/gallery1/something_is_wrong_oc/';
const post = {
  id: 'gallery1',
  title: 'Something is wrong OC',
  subreddit: 'comics',
  author: 'artist',
  score: 10,
  numComments: 2,
  createdIso: null,
  permalink,
  contentUrl: 'https://www.reddit.com/gallery/gallery1',
  selftext: '',
  over18: false,
  media: [
    {
      id: 'img1',
      url: 'https://preview.redd.it/img1.jpg?s=abc',
      mimeType: 'image/jpeg',
      kind: 'image',
      caption: 'Première image',
      localPath: 'assets/gallery1/img1.jpg',
    },
  ],
};

const blocks = contentBlocks(post, true);
assert.deepStrictEqual(blocks, ['![](assets/gallery1/img1.jpg)', '*Première image*']);
assert.strictEqual(mediaEmbed({ ...post.media[0], localPath: undefined }), '![](https://preview.redd.it/img1.jpg?s=abc)');
assert.strictEqual(
  mediaEmbed({ id: 'v', url: 'https://v.redd.it/video.mp4', mimeType: 'video/mp4', kind: 'video' }),
  '[Vidéo](https://v.redd.it/video.mp4)',
);
assert.strictEqual(
  mediaEmbed({ id: 'v', url: 'https://v.redd.it/video.mp4', mimeType: 'video/mp4', kind: 'video', localPath: 'assets/p/v.mp4' }),
  '![](assets/p/v.mp4)',
);

const original = `---\nreddit_id: "gallery1"\n---\n\n---\n[Voir sur Reddit](${permalink})\n`;
const updated = appendMissingContent(original, post, true);
assert.ok(updated.includes('![](assets/gallery1/img1.jpg)'));
assert.ok(updated.includes('*Première image*'));
assert.ok(updated.indexOf('![](assets/gallery1/img1.jpg)') < updated.indexOf('[Voir sur Reddit]'));
assert.strictEqual(appendMissingContent(updated, post, true), null, 'aucun doublon au ré-import');
assert.strictEqual(appendMissingContent('note modifiée sans marqueur', post, true), null);

const textPost = { ...post, selftext: 'Texte **important**', media: [], contentUrl: permalink };
assert.deepStrictEqual(contentBlocks(textPost, true), ['Texte **important**']);
const withText = appendMissingContent(original, textPost, true);
assert.ok(withText.includes('Texte **important**'));
assert.strictEqual(appendMissingContent(withText, textPost, true), null);

const linkPost = { ...post, media: [] };
assert.deepStrictEqual(contentBlocks(linkPost, true), ['[Contenu du post](https://www.reddit.com/gallery/gallery1)']);
assert.deepStrictEqual(contentBlocks(post, false), ['[Contenu du post](https://www.reddit.com/gallery/gallery1)']);

assert.strictEqual(mediaExtension(post.media[0]), 'jpg');
assert.strictEqual(mediaExtension({ id: 'p', url: 'https://i.redd.it/image.png', mimeType: '', kind: 'image' }), 'png');
assert.strictEqual(mediaExtension({ id: 'v', url: 'https://v.redd.it/video', mimeType: '', kind: 'video' }), 'mp4');

assert.strictEqual(noteFileName('Something is wrong OC'), 'Something is wrong OC.md');
assert.strictEqual(noteFileName('Something is wrong OC', 1), 'Something is wrong OC - 2.md');
assert.strictEqual(noteFileName('Something is wrong OC', 2), 'Something is wrong OC - 3.md');
assert.strictEqual(noteFileName('Titre: avec / caractères ?'), 'Titre avec caractères.md');
assert.strictEqual(hasLegacyPostIdSuffix('Something is wrong OC - 1dxih11.md', '1dxih11'), true);
assert.strictEqual(hasLegacyPostIdSuffix('Something is wrong OC.md', '1dxih11'), false);
assert.strictEqual(hasLegacyPostIdSuffix('Something is wrong OC - 2.md', '1dxih11'), false);

console.log('Tests contenu et médias : OK');

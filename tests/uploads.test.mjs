import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/upload.js';
import { onRequestGet } from '../functions/uploads/[[path]].js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=', 'base64');
function bucket() {
  const objects = new Map();
  return {
    objects,
    async put(key, body, metadata) {
      objects.set(key, { body: await new Response(body).arrayBuffer(), ...metadata });
    },
    async get(key, options) {
      const object = objects.get(key);
      if (!object) return null;
      const body = options?.range ? new Blob([object.body]).slice(0, options.range.length) : object.body;
      return { ...object, body, arrayBuffer: () => new Response(body).arrayBuffer() };
    },
  };
}
function upload(UPLOADS, bytes, name, type, prefix = 'headshots') {
  const data = new FormData();
  data.set('file', new File([bytes], name, { type }));
  data.set('prefix', prefix);
  return onRequestPost({ env: { UPLOADS }, request: new Request('https://example.org/api/upload', { method: 'POST', body: data }) });
}

test('rejects active content and images with forged MIME types before storing', async () => {
  for (const [name, type] of [['a.svg', 'image/svg+xml'], ['a.png', 'image/png'], ['a.pdf', 'application/pdf']]) {
    const store = bucket();
    const response = await upload(store, '<html><script>alert(1)</script>', name, type);
    assert.equal(response.status, 415);
    assert.equal(store.objects.size, 0);
  }
});
test('rejects unsafe prefixes', async () => {
  const response = await upload(bucket(), png, 'a.png', 'image/png', '../admin');
  assert.equal(response.status, 400);
});
test('validates bytes instead of trusting MIME metadata and generates distinct keys', async () => {
  const store = bucket();
  const first = await upload(store, png, 'a.png', 'text/html');
  const second = await upload(store, png, 'a.png', 'text/html');
  assert.equal(first.status, 201);
  const a = await first.json();
  const b = await second.json();
  assert.notEqual(a.key, b.key);
  const response = await onRequestGet({ env: { UPLOADS: store }, params: { path: a.key.split('/') } });
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('content-disposition'), 'inline');
});
test('forces legacy arbitrary content to download with a sandbox', async () => {
  const store = bucket();
  store.objects.set('old/a.html', { body: '<script>alert(1)</script>', httpMetadata: { contentType: 'text/html' } });
  const response = await onRequestGet({ env: { UPLOADS: store }, params: { path: ['old', 'a.html'] } });
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  assert.match(response.headers.get('content-disposition'), /^attachment/);
  assert.match(response.headers.get('content-security-policy'), /sandbox/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
});
test('rejects oversized payloads even without content-length', async () => {
  const store = bucket();
  const response = await upload(store, new Uint8Array(27 * 1024 * 1024), 'huge.png', 'image/png');
  assert.equal(response.status, 413);
  assert.equal(store.objects.size, 0);
});
test('valid PDF uploads are served as attachments', async () => {
  const store = bucket();
  const response = await upload(store, '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'slides.pdf', 'application/pdf', 'slides');
  assert.equal(response.status, 201);
  const { key } = await response.json();
  const served = await onRequestGet({ env: { UPLOADS: store }, params: { path: key.split('/') } });
  assert.equal(served.headers.get('content-type'), 'application/pdf');
  assert.match(served.headers.get('content-disposition'), /^attachment/);
});

test('legacy raster images stay inline after signature verification', async () => {
  const store = bucket();
  store.objects.set('old/a.png', { body: png, httpMetadata: { contentType: 'text/html' } });
  const response = await onRequestGet({ env: { UPLOADS: store }, params: { path: ['old', 'a.png'] } });
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('content-disposition'), 'inline');
});

test('rejects files over the file limit even below the request limit', async () => {
  const store = bucket();
  const response = await upload(store, new Uint8Array(25 * 1024 * 1024 + 1), 'huge.png', 'image/png');
  assert.equal(response.status, 413);
  assert.equal(store.objects.size, 0);
});

test('malformed multipart upload fails without storing content', async () => {
  const store = bucket();
  const response = await onRequestPost({ env: { UPLOADS: store }, request: new Request('https://example.org/api/upload', { method: 'POST', body: 'bad multipart', headers: { 'content-type': 'multipart/form-data' } }) });
  assert.equal(response.status, 400);
  assert.equal(store.objects.size, 0);
});

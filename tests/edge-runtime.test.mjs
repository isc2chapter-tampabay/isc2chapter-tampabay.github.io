import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import * as miniflare from 'miniflare';

const root = fileURLToPath(new URL('../', import.meta.url));
const staleHtml = `<!doctype html><html><body>
  <header><a data-content-event="visible">Visible meeting banner</a><a data-content-event="hidden">WITHDRAWN_BANNER</a></header>
  <article data-content-event="visible">PUBLIC_EVENT
    <section data-content-presentation="shown">PUBLIC_SPEAKER</section>
    <section data-content-presentation="own-hidden">HIDDEN_NESTED_SPEAKER</section>
  </article>
  <article data-content-event="hidden">HIDDEN_EVENT<section data-content-presentation="hidden-parent">HIDDEN_PARENT_SPEAKER</section></article>
  <article data-content-event="deleted">DELETED_EVENT</article>
  <article data-content-presentation="standalone">PUBLIC_STANDALONE</article>
  <article data-content-presentation="draft-standalone">HIDDEN_STANDALONE</article>
  <article data-content-presentation="deleted">DELETED_PRESENTATION</article>
  <article data-content-update="shown">PUBLIC_UPDATE</article>
  <article data-content-update="hidden-parent">HIDDEN_PARENT_UPDATE</article>
  <article data-content-update="unpublished">UNPUBLISHED_UPDATE</article>
  <article data-content-update="expired">EXPIRED_UPDATE</article>
  <article data-content-update="deleted">DELETED_UPDATE</article>
</body></html>`;

async function runtime(t) {
  const output = await build({
    stdin: {
      contents: `import { onRequest } from './functions/_middleware.js';
        export default { async fetch(request, env) {
          const path = new URL(request.url).pathname;
          return onRequest({ request, env: path === '/broken/' ? {} : env, data: {}, next: async (forwarded) => {
            if (path === '/api/events') return Response.json({ unchanged: true, id: 'hidden' });
            if (forwarded.headers.has('if-none-match') || forwarded.headers.has('if-modified-since')) return new Response(null, { status: 304, headers: { 'content-type': 'text/html' } });
            return new Response(${JSON.stringify(staleHtml)}, { headers: { 'content-type': 'text/html; charset=utf-8', etag: 'stale-build' } });
          } });
        } };`,
      resolveDir: root,
      sourcefile: 'edge-runtime-fixture.js',
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
  });
  const options = { modules: true, script: output.outputFiles[0].text, compatibilityDate: '2024-09-23', d1Databases: ['DB'] };
  const mf = new miniflare.Miniflare(miniflare.convertV4MiniflareOptions ? miniflare.convertV4MiniflareOptions(options) : options);
  t.after(() => mf.dispose());
  const DB = await mf.getD1Database('DB');
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  await DB.exec(schema.replace(/^--.*$/gm, '').replace(/\n/g, ' '));
  await DB.exec(`INSERT INTO events(id,title,date,start_time,end_time,location,type,hidden) VALUES ('visible','Visible','2099-01-01','TBA','TBA','TBA','chapter',0), ('hidden','Hidden','2099-01-01','TBA','TBA','TBA','chapter',1);`);
  await DB.exec(`INSERT INTO presentations(id,title,date,event,event_id,hidden) VALUES ('shown','Shown','2099-01-01','Visible','visible',0), ('own-hidden','Own hidden','2099-01-01','Visible','visible',1), ('hidden-parent','Parent hidden','2099-01-01','Hidden','hidden',0), ('standalone','Standalone','2099-01-01','Standalone',NULL,0), ('draft-standalone','Draft','2099-01-01','Standalone',NULL,1);`);
  await DB.exec(`INSERT INTO updates(id,title,date,event_id,published,expires_at) VALUES ('shown','Shown','2099-01-01','visible',1,NULL), ('hidden-parent','Hidden','2099-01-01','hidden',1,NULL), ('unpublished','Draft','2099-01-01',NULL,0,NULL), ('expired','Expired','2000-01-01',NULL,1,'2000-01-01');`);
  return { mf, DB };
}

test('edge HTMLRewriter removes withdrawn content from stale HTML and reacts immediately to database changes', async (t) => {
  const { mf, DB } = await runtime(t);
  const response = await mf.dispatchFetch('https://example.org/resources/');
  assert.equal(response.status, 200);
  const html = await response.text();
  for (const visible of ['Visible meeting banner', 'PUBLIC_EVENT', 'PUBLIC_SPEAKER', 'PUBLIC_STANDALONE', 'PUBLIC_UPDATE']) assert.ok(html.includes(visible), visible);
  for (const hidden of ['WITHDRAWN_BANNER', 'HIDDEN_', 'DELETED_', 'UNPUBLISHED_UPDATE', 'EXPIRED_UPDATE']) assert.ok(!html.includes(hidden), hidden);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.has('etag'), false);

  await DB.prepare("UPDATE events SET hidden=1 WHERE id='visible'").run();
  await DB.prepare("UPDATE presentations SET hidden=1 WHERE id='standalone'").run();
  const withdrawn = await (await mf.dispatchFetch('https://example.org/resources/')).text();
  for (const hidden of ['Visible meeting banner', 'PUBLIC_EVENT', 'PUBLIC_SPEAKER', 'PUBLIC_STANDALONE', 'PUBLIC_UPDATE']) assert.ok(!withdrawn.includes(hidden), hidden);

  await DB.prepare("UPDATE events SET hidden=0 WHERE id='visible'").run();
  await DB.prepare("DELETE FROM presentations WHERE id='shown'").run();
  const restored = await (await mf.dispatchFetch('https://example.org/resources/')).text();
  assert.ok(restored.includes('PUBLIC_EVENT'));
  assert.ok(!restored.includes('PUBLIC_SPEAKER'));
});

test('edge middleware guards HEAD and conditional requests, fails closed, and leaves API data untouched', async (t) => {
  const { mf } = await runtime(t);
  for (const method of ['GET', 'HEAD']) {
    const response = await mf.dispatchFetch('https://example.org/', { method, headers: { 'if-none-match': 'stale-build', 'if-modified-since': 'yesterday' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    if (method === 'HEAD') assert.equal(await response.text(), '');
    else assert.ok(!(await response.text()).includes('HIDDEN_'));
    const broken = await mf.dispatchFetch('https://example.org/broken/', { method });
    assert.equal(broken.status, 503);
    assert.equal(broken.headers.get('cache-control'), 'private, no-store');
    assert.ok(!(await broken.text()).includes('PUBLIC_EVENT'));
  }
  const api = await mf.dispatchFetch('https://example.org/api/events');
  assert.deepEqual(await api.json(), { unchanged: true, id: 'hidden' });
  const denied = await mf.dispatchFetch('https://example.org/AdMiN/');
  assert.equal(denied.status, 503);
  assert.equal(denied.headers.get('cache-control'), 'private, no-store');
});

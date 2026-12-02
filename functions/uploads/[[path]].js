import { imageFormat, UPLOAD_TYPES } from '../_lib/uploads.js';

// Serve uploads publicly, but never execute uploaded documents in this origin.
export async function onRequestGet(context) {
  const { UPLOADS } = context.env;
  if (!UPLOADS) return new Response('R2 not configured', { status: 503 });
  const key = context.params.path.join('/');
  const object = await UPLOADS.get(key);
  if (!object) return new Response('Not found', { status: 404 });

  let format = object.customMetadata?.validationVersion === '1' ? object.customMetadata.validatedFormat : null;
  if (!Object.hasOwn(UPLOAD_TYPES, format)) format = null;
  if (!format) {
    // Legacy raster images remain usable without trusting their old MIME metadata.
    const prefix = await UPLOADS.get(key, { range: { offset: 0, length: 32 } });
    if (prefix && (!prefix.etag || !object.etag || prefix.etag === object.etag)) {
      format = imageFormat(new Uint8Array(await prefix.arrayBuffer()));
    }
  }
  const inline = format && format !== 'pdf';
  return new Response(object.body, {
    headers: {
      'Content-Type': UPLOAD_TYPES[format] || 'application/octet-stream',
      'Content-Disposition': inline ? 'inline' : 'attachment',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}

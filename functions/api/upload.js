import { boundedFormData, MAX_FILE_BYTES, UPLOAD_TYPES, uploadFormat } from '../_lib/uploads.js';

export async function onRequestPost(context) {
  const { UPLOADS } = context.env;
  if (!UPLOADS) {
    return Response.json({ error: 'R2 not configured' }, { status: 503 });
  }

  let formData;
  try {
    formData = await boundedFormData(context.request);
  } catch (error) {
    return Response.json({ error: error instanceof RangeError ? error.message : 'Invalid upload form.' }, { status: error instanceof RangeError ? 413 : 400 });
  }
  const file = formData.get('file');
  const prefix = formData.get('prefix') || 'uploads';
  if (!file || typeof file.arrayBuffer !== 'function' || !file.name) {
    return Response.json({ error: 'No file provided' }, { status: 400 });
  }
  if (typeof prefix !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(prefix)) {
    return Response.json({ error: 'Invalid upload folder.' }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return Response.json({ error: 'Files must be 25 MB or smaller.' }, { status: 413 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = uploadFormat(bytes);
  if (!format) {
    return Response.json({ error: 'Upload a PNG, JPEG, GIF, WebP, or PDF file. Export other slides as PDF or use a link.' }, { status: 415 });
  }
  const basename = file.name.replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 80) || 'file';
  const key = `${prefix}/${crypto.randomUUID()}-${basename}.${format}`;
  await UPLOADS.put(key, bytes, {
    httpMetadata: { contentType: UPLOAD_TYPES[format] },
    customMetadata: { validatedFormat: format, validationVersion: '1' },
  });
  return Response.json({ key, url: `/uploads/${key}` }, { status: 201 });
}

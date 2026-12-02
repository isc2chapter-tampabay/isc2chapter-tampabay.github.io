export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_PAYLOAD_BYTES = MAX_FILE_BYTES + 1024 * 1024;

export const UPLOAD_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

// Determine a canonical media type from bytes, never a submitted MIME type.
export function imageFormat(bytes) {
  const starts = (signature) => signature.every((byte, i) => bytes[i] === byte);
  const text = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (bytes.length >= 24 && starts([137, 80, 78, 71, 13, 10, 26, 10]) && text(12, 4) === 'IHDR') return 'png';
  if (bytes.length >= 4 && starts([255, 216, 255]) && bytes[3] !== 0 && bytes[3] !== 255) return 'jpg';
  if (bytes.length >= 13 && ['GIF87a', 'GIF89a'].includes(text(0, 6))) return 'gif';
  if (bytes.length >= 16 && text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(text(12, 4))) return 'webp';
  return null;
}

export function uploadFormat(bytes) {
  const image = imageFormat(bytes);
  if (image) return image;
  const text = new TextDecoder('ascii');
  if (/^%PDF-\d\.\d[\r\n]/.test(text.decode(bytes.subarray(0, 9))) && /%%EOF\s*$/.test(text.decode(bytes.subarray(-1024)))) return 'pdf';
  return null;
}

export async function boundedFormData(request) {
  if (Number(request.headers.get('content-length')) > MAX_PAYLOAD_BYTES) {
    throw new RangeError('Upload request is too large.');
  }
  if (!request.body) throw new TypeError('No upload body.');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PAYLOAD_BYTES) {
        await reader.cancel();
        throw new RangeError('Upload request is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Response(new Blob(chunks), { headers: { 'Content-Type': request.headers.get('content-type') || '' } }).formData();
}

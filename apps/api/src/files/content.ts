import { PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { Request } from 'express';

/**
 * How many times too large a file can be and still get a proper answer. Most programs only listen
 * after they have sent everything, so the rest is read and thrown away.
 */
const PATIENCE = 25;

/** Reads the body of a request that is a file. */
export async function readContent(request: Request, maxBytes: number): Promise<Buffer> {
  const tooLarge = () =>
    new PayloadTooLargeException(`Files can have up to ${maxBytes / 1_000_000} MB`);
  // JSON was already read, as for every other route.
  if (request.readableEnded) {
    throw new UnsupportedMediaTypeException('Send files as "application/octet-stream"');
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request
      .on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size <= maxBytes) chunks.push(chunk);
        else if (size > maxBytes * PATIENCE) reject(tooLarge());
      })
      .on('end', () => (size > maxBytes ? reject(tooLarge()) : resolve(Buffer.concat(chunks))))
      .on('error', reject);
  });
}

/** Looks at the content, because the name of a file can say anything. */
export function typeOf(content: Buffer): string {
  const starts = (text: string, at = 0) =>
    content.subarray(at, at + text.length).toString('latin1') === text;
  if (starts('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (starts('\xff\xd8\xff')) return 'image/jpeg';
  if (starts('GIF87a') || starts('GIF89a')) return 'image/gif';
  if (starts('RIFF') && starts('WEBP', 8)) return 'image/webp';
  if (starts('ftypavif', 4)) return 'image/avif';
  if (starts('%PDF-')) return 'application/pdf';
  return 'application/octet-stream';
}

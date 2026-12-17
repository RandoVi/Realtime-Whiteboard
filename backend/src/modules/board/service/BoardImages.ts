import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function imageMime(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from([255,216,255]))) return 'image/jpeg';
  if (bytes.subarray(0, 6).toString() === 'GIF87a' || bytes.subarray(0, 6).toString() === 'GIF89a') return 'image/gif';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

@Injectable()
export class BoardImages {
  private config() {
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    const key = process.env.CLOUDINARY_API_KEY;
    const secret = process.env.CLOUDINARY_API_SECRET;
    if (!cloud || !key || !secret || !/^[a-zA-Z0-9_-]+$/.test(cloud)) {
      throw new Error('Cloudinary is not configured');
    }
    return { cloud, key, secret };
  }

  async upload(boardId: string, data: unknown) {
    if (typeof data !== 'string' || data.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error('Invalid image data');
    const bytes = Buffer.from(data, 'base64');
    const mime = imageMime(bytes);
    if (!mime || bytes.length < 16 || bytes.length > MAX_IMAGE_BYTES) {
      throw new Error('Choose a PNG, JPEG, GIF, or WebP image up to 5 MB');
    }
    const { cloud, key, secret } = this.config();
    const publicId = `whiteboard/${boardId}/${randomUUID()}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHash('sha1').update(`public_id=${publicId}&timestamp=${timestamp}${secret}`).digest('hex');
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(bytes)], { type: mime }), 'image');
    form.set('public_id', publicId);
    form.set('timestamp', String(timestamp));
    form.set('api_key', key);
    form.set('signature', signature);
    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(30000),
    });
    const result = await response.json() as { public_id?: string; secure_url?: string; width?: number; height?: number; error?: { message?: string } };
    if (!response.ok || result.public_id !== publicId || !result.secure_url || !result.width || !result.height) {
      throw new Error(result.error?.message || 'Cloudinary upload failed');
    }
    return { publicId, url: result.secure_url, width: result.width, height: result.height };
  }

  async deleteBoardImages(boardId: string): Promise<void> {
    const { cloud, key, secret } = this.config();
    const url = `https://api.cloudinary.com/v1_1/${cloud}/resources/image/upload`;
    let cursor: string | undefined;
    do {
      const body = new URLSearchParams({ prefix: `whiteboard/${boardId}/` });
      if (cursor) body.set('next_cursor', cursor);
      const response = await fetch(url, {
        method: 'DELETE',
        headers: { authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded' },
        body, signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`Cloudinary cleanup failed (${response.status})`);
      const result = await response.json() as { partial?: boolean; next_cursor?: string };
      if (result.partial && !result.next_cursor) throw new Error('Cloudinary cleanup was incomplete');
      cursor = result.partial ? result.next_cursor : undefined;
    } while (cursor);
  }

  async deleteImage(publicId: string): Promise<void> {
    const { cloud, key, secret } = this.config();
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHash('sha1').update(`public_id=${publicId}&timestamp=${timestamp}${secret}`).digest('hex');
    const body = new URLSearchParams({ public_id: publicId, timestamp: String(timestamp),
      api_key: key, signature });
    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/destroy`, {
      method: 'POST', body, signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Cloudinary image deletion failed (${response.status})`);
  }
}

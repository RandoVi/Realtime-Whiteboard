import { BadRequestException } from '@nestjs/common';
import type { BoardObjectDTO } from '../../../modules/board/dto/BoardObjectDTO';
import type { BoardObject } from '../../../modules/board/schemas/BoardObjectSchema';

export function validateImage(data: BoardObjectDTO): BoardObject {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  if (data.type !== 'image' || !cloud || !data.publicId ||
      !/^whiteboard\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(data.publicId) ||
      typeof data.url !== 'string' ||
      !data.url.startsWith(`https://res.cloudinary.com/${cloud}/image/upload/`) ||
      !data.url.includes(`/${data.publicId}.`) ||
      ![data.x, data.y, data.width, data.height, data.rotation].every(v => typeof v === 'number' && Number.isFinite(v)) ||
      data.width! <= 0 || data.height! <= 0 || data.width! > 10000 || data.height! > 10000) {
    throw new BadRequestException('Invalid board image');
  }
  return { id: data.id, type: 'image', x: data.x!, y: data.y!,
    width: data.width!, height: data.height!, rotation: data.rotation!,
    url: data.url, publicId: data.publicId };
}

export function validateImageUpdate(data: Partial<BoardObjectDTO>): void {
  if (Object.keys(data).some(key => !['id', 'x', 'y', 'width', 'height', 'rotation'].includes(key)) ||
      [data.x, data.y, data.width, data.height, data.rotation].some(v => v !== undefined &&
        (typeof v !== 'number' || !Number.isFinite(v))) ||
      (data.width !== undefined && (data.width <= 0 || data.width > 10000)) ||
      (data.height !== undefined && (data.height <= 0 || data.height > 10000))) {
    throw new BadRequestException('Invalid board image update');
  }
}

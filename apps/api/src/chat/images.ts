import sharp from 'sharp';
import { avatarBytes, chatImageBytes } from '@fuzl/planning';
import { ExtractionError } from '../extraction/errors.js';

export async function normalizeChatImage(value: string, avatar = false) {
  const limit = avatar ? avatarBytes : chatImageBytes;
  const input = Buffer.from(value, 'base64');
  if (input.length > limit) throw new ExtractionError(413, 'chat_image_size', avatar ? 'Choose a picture under 512 KiB.' : 'Choose images under 1 MiB each.');
  try {
    if (input.toString('base64') !== value) throw new Error('Invalid encoding');
    const decoder = sharp(input, { limitInputPixels:8_000_000, failOn:'warning', sequentialRead:true }).timeout({ seconds: 5 });
    const meta = await decoder.metadata();
    if (!['png','jpeg','webp'].includes(meta.format??'') || (meta.pages??1)!==1 ||
        !meta.width || !meta.height || meta.width>4096 || meta.height>4096) throw new Error('Unsupported dimensions or format');
    // Re-encoding decodes pixels and excludes EXIF/location data and extra frames.
    const normalized = await decoder.autoOrient().resize({
      width:avatar?256:1600,height:avatar?256:1600,fit:avatar?'cover':'inside',withoutEnlargement:!avatar,
    }).flatten({ background:'#1a1815' }).webp({ quality:82 }).toBuffer({ resolveWithObject:true });
    if(normalized.data.length>limit) throw new Error('Encoded image exceeds limit');
    return {data:normalized.data,width:normalized.info.width,height:normalized.info.height};
  }catch{
    throw new ExtractionError(415, 'chat_image_format', 'Use an intact PNG, JPEG or WebP within 4096 pixels per side. Resize large pictures and try again.');
  }finally{ input.fill(0); }
}

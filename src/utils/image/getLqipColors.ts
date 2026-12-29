import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { hashContent, readCache, writeCache } from '../cache/fileCache.ts';

const LQIP_CACHE_NAMESPACE = 'lqip-v1';

/** 提取图片颜色，返回 CSS 弥散渐变（多层径向渐变叠加） */
export async function getLqipGradient(fsPath: string): Promise<string> {
  try {
    const buffer = readFileSync(fsPath);
    const cacheKey = `${hashContent(buffer)}.txt`;
    const cached = readCache(LQIP_CACHE_NAMESPACE, cacheKey);
    if (cached) return cached;

    // 采样 3 个像素点
    const { data } = await sharp(buffer)
      .resize(3, 1, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const c = [];
    for (let i = 0; i < data.length; i += 3) {
      c.push(`rgb(${data[i]}, ${data[i + 1]}, ${data[i + 2]})`);
    }

    const meshGradient = `
      radial-gradient(at 0% 0%, ${c[0]} 0%, transparent 50%), 
      radial-gradient(at 100% 100%, ${c[1]} 0%, transparent 50%), 
      radial-gradient(at 50% 100%, ${c[2]} 0%, transparent 50%),
      ${c[0]}
    `.replace(/\s+/g, ' ');

    writeCache(LQIP_CACHE_NAMESPACE, cacheKey, meshGradient);
    return meshGradient;
  } catch (error) {
    console.error(`[LQIP Error]: ${fsPath}`, error);
    // 兜底渐变
    return 'linear-gradient(110deg, #e2e8f0, #f8fafc, #e2e8f0)';
  }
}

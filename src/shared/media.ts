import type { CueKind, ScenePreset } from './types';

export const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'svg']);
export const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv']);
export const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus']);
export const HTML_EXT = new Set(['html', 'htm']);

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function kindFromName(name: string): CueKind | null {
  const ext = extOf(name);
  if (IMAGE_EXT.has(ext)) return 'image';
  if (VIDEO_EXT.has(ext)) return 'video';
  if (AUDIO_EXT.has(ext)) return 'audio';
  if (HTML_EXT.has(ext)) return 'html';
  return null;
}

export function kindFromUrl(url: string): CueKind {
  const clean = url.split('?')[0].split('#')[0];
  const ext = extOf(clean);
  if (IMAGE_EXT.has(ext)) return 'image';
  if (VIDEO_EXT.has(ext)) return 'video';
  if (AUDIO_EXT.has(ext)) return 'audio';
  return 'web';
}

const NATURAL = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });
export function naturalCompare(a: string, b: string): number {
  return NATURAL.compare(a, b);
}

/** 去掉扩展名与常见的序号前缀，得到更适合上屏的标题 */
export function prettyTitle(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  return base.replace(/^\s*\d{1,3}[\s._\-、）)]+/, '').trim() || base;
}

export function uid(prefix = 'c'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function formatTime(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec < 0) return '00:00';
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n >= 100 ? n.toFixed(0) : n.toFixed(1)} ${units[i]}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const SCENE_PRESETS: { id: ScenePreset; label: string; hint: string }[] = [
  { id: 'aurora', label: '极光', hint: '流动光带 · 通用暖场' },
  { id: 'nebula', label: '星云', hint: '柔和云雾 · 抒情段落' },
  { id: 'starlight', label: '星野', hint: '深空星点 · 安静氛围' },
  { id: 'spotlight', label: '追光', hint: '顶部光束 · 主持串场' },
  { id: 'minimal', label: '极简', hint: '纯暗场 · 最省性能' },
  { id: 'sunny', label: '晴日山脉', hint: '特殊主题 · 日出 → 日落 → 夜色' },
];

export function sceneLabel(id?: ScenePreset): string {
  return SCENE_PRESETS.find((s) => s.id === id)?.label ?? '极光';
}

/** 读取文件元信息（尺寸/时长） */
export function probeMedia(file: File | Blob, kind: CueKind): Promise<{ width?: number; height?: number; duration?: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    let settled = false;
    const done = (v: { width?: number; height?: number; duration?: number }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done({}), 6000);
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => {
        clearTimeout(timer);
        done({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        clearTimeout(timer);
        done({});
      };
      img.src = url;
    } else if (kind === 'video') {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = () => {
        clearTimeout(timer);
        done({ width: v.videoWidth, height: v.videoHeight, duration: v.duration });
      };
      v.onerror = () => {
        clearTimeout(timer);
        done({});
      };
      v.src = url;
    } else if (kind === 'audio') {
      const a = document.createElement('audio');
      a.preload = 'metadata';
      a.onloadedmetadata = () => {
        clearTimeout(timer);
        done({ duration: a.duration });
      };
      a.onerror = () => {
        clearTimeout(timer);
        done({});
      };
      a.src = url;
    } else {
      clearTimeout(timer);
      done({});
    }
  });
}

/** 生成 480px 宽缩略图（图片取画面，视频取首帧） */
export async function makeThumb(file: File | Blob, kind: CueKind, maxW = 480): Promise<string | undefined> {
  try {
    if (kind === 'image') {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxW / bitmap.width);
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      return canvas.toDataURL('image/jpeg', 0.72);
    }
    if (kind === 'video') {
      return await videoFrameThumb(file, maxW);
    }
  } catch (err) {
    console.warn('[thumb] failed', err);
  }
  return undefined;
}

function videoFrameThumb(file: Blob, maxW: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    const done = (v?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load?.();
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done(undefined), 8000);
    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(1, (video.duration || 2) * 0.1);
      } catch {
        done(undefined);
      }
    };
    video.onseeked = () => {
      try {
        const scale = Math.min(1, maxW / (video.videoWidth || maxW));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((video.videoWidth || maxW) * scale));
        canvas.height = Math.max(1, Math.round((video.videoHeight || maxW * 0.56) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return done(undefined);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        done(undefined);
      }
    };
    video.onerror = () => done(undefined);
    video.src = url;
  });
}

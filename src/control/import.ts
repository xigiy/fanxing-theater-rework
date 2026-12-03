import type { AssetMeta, Cue, CueKind, CueOptions, ScenePreset, Show, Transition } from '../shared/types';
import { idb } from '../shared/idb';
import {
  kindFromName,
  makeThumb,
  naturalCompare,
  prettyTitle,
  probeMedia,
  uid,
} from '../shared/media';

export interface ImportedFile {
  path: string;
  file: File;
}

export interface ImportProgress {
  phase: 'scan' | 'cache' | 'thumb' | 'done';
  done: number;
  total: number;
  label: string;
}

export interface ImportResult {
  show: Show;
  folderName: string;
  warnings: string[];
  files: number;
  bytes: number;
  /** 「中场音乐」子文件夹中的音频数量（不进入节目单） */
  intermissions: number;
}

/** 中场音乐目录：任意层级的「中场音乐」子文件夹 */
function isIntermissionPath(path: string): boolean {
  return path.split('/').slice(0, -1).includes('中场音乐');
}

export interface PickedFolder {
  folderName: string;
  files: ImportedFile[];
}

const IGNORE = new Set(['thumbs.db', 'desktop.ini', '.ds_store']);
const SHOW_JSON = /(^|\/)show\.json$/i;

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

/** 选择文件夹：优先 File System Access API，回退 webkitdirectory */
export async function pickFolder(): Promise<PickedFolder | null> {
  if (window.showDirectoryPicker) {
    try {
      const dir = await window.showDirectoryPicker({ mode: 'read' });
      const files = await walkFsaDirectory(dir, '');
      return { folderName: dir.name, files };
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return null;
      console.warn('[import] showDirectoryPicker failed, fallback to input', err);
    }
  }
  return pickWithInput();
}

async function walkFsaDirectory(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  depth = 0,
): Promise<ImportedFile[]> {
  const out: ImportedFile[] = [];
  if (depth > 6) return out;
  for await (const handle of dir.values()) {
    if (handle.name.startsWith('.')) continue;
    if (handle.kind === 'file') {
      const fileHandle = handle as FileSystemFileHandle;
      const file = await fileHandle.getFile();
      out.push({ path: normalizePath(prefix + handle.name), file });
    } else if (handle.kind === 'directory') {
      const sub = await walkFsaDirectory(handle as FileSystemDirectoryHandle, `${prefix}${handle.name}/`, depth + 1);
      out.push(...sub);
    }
  }
  return out;
}

function pickWithInput(): Promise<PickedFolder | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.style.display = 'none';
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    (input as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
    let settled = false;
    const finish = (v: PickedFolder | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(v);
    };
    input.onchange = () => {
      const list = Array.from(input.files ?? []);
      if (!list.length) return finish(null);
      const files = list.map((f) => {
        const rel = normalizePath((f as File & { webkitRelativePath: string }).webkitRelativePath || f.name);
        const parts = rel.split('/');
        parts.shift(); // 去掉所选根目录名
        return { path: parts.join('/') || f.name, file: f };
      });
      const root = normalizePath((list[0] as File & { webkitRelativePath: string }).webkitRelativePath || '');
      const folderName = root.split('/')[0] || '导入的文件夹';
      finish({ folderName, files });
    };
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

/** 支持把文件夹直接拖进页面 */
export async function folderFromDrop(dt: DataTransfer): Promise<PickedFolder | null> {
  const items = Array.from(dt.items ?? []);
  const entries = items
    .map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
    .filter(Boolean) as FileSystemEntry[];
  if (!entries.length) {
    const files = Array.from(dt.files ?? []).filter((f) => f.size > 0);
    if (!files.length) return null;
    return {
      folderName: '拖入的素材',
      files: files.map((f) => ({ path: normalizePath(f.name), file: f })),
    };
  }
  const files: ImportedFile[] = [];
  let folderName = '拖入的素材';
  let rootSet = false;
  for (const entry of entries) {
    if (!rootSet) {
      folderName = entry.name;
      rootSet = true;
    }
    if (entry.isFile) {
      const file = await readEntryFile(entry as FileSystemFileEntry);
      if (file) files.push({ path: normalizePath(file.name), file });
    } else if (entry.isDirectory) {
      files.push(...(await readDirectoryEntry(entry as FileSystemDirectoryEntry, '')));
    }
  }
  return { folderName, files };
}

function readEntryFile(entry: FileSystemFileEntry): Promise<File | null> {
  return new Promise((resolve) => {
    entry.file(
      (file) => resolve(file),
      () => resolve(null),
    );
  });
}

async function readDirectoryEntry(entry: FileSystemDirectoryEntry, prefix: string): Promise<ImportedFile[]> {
  const out: ImportedFile[] = [];
  const reader = entry.createReader();
  const readBatch = (): Promise<FileSystemEntry[]> =>
    new Promise((resolve) => reader.readEntries((list) => resolve(list), () => resolve([])));
  let batch = await readBatch();
  while (batch.length) {
    for (const child of batch) {
      if (child.name.startsWith('.')) continue;
      if (child.isFile) {
        const file = await readEntryFile(child as FileSystemFileEntry);
        if (file) out.push({ path: normalizePath(prefix + child.name), file });
      } else if (child.isDirectory) {
        out.push(...(await readDirectoryEntry(child as FileSystemDirectoryEntry, `${prefix}${child.name}/`)));
      }
    }
    batch = await readBatch();
  }
  return out;
}

/** 已知根目录时，把绝对路径裁剪为相对路径 */
export function makeRelative(file: ImportedFile, folderName: string): string {
  let p = normalizePath(file.path);
  if (p.startsWith(`${folderName}/`)) p = p.slice(folderName.length + 1);
  return p;
}

function isCandidate(path: string): boolean {
  const name = path.split('/').pop() ?? path;
  if (IGNORE.has(name.toLowerCase())) return false;
  if (SHOW_JSON.test(path)) return true;
  return kindFromName(name) !== null;
}

interface ShowJsonCue {
  file?: string;
  url?: string;
  title?: string;
  note?: string;
  hotkey?: string;
  pinned?: boolean;
  kind?: CueKind;
  scene?: ScenePreset;
  text?: string;
  html?: string;
  fit?: 'contain' | 'cover';
  loop?: boolean;
  volume?: number;
  transition?: Transition;
  group?: string;
  intermission?: boolean;
}

interface ShowJson {
  title?: string;
  cues?: ShowJsonCue[];
}

export async function importFolder(
  picked: PickedFolder,
  onProgress: (p: ImportProgress) => void,
): Promise<ImportResult | null> {
  const warnings: string[] = [];
  const files = picked.files
    .map((f) => ({ ...f, path: makeRelative(f, picked.folderName) }))
    .filter((f) => f.path && isCandidate(f.path))
    .sort((a, b) => naturalCompare(a.path, b.path));

  if (!files.length) return null;

  // 解析 show.json（可选）
  let showJson: ShowJson | null = null;
  const manifest = files.find((f) => SHOW_JSON.test(f.path));
  if (manifest) {
    try {
      showJson = JSON.parse(await manifest.file.text()) as ShowJson;
    } catch (err) {
      warnings.push('show.json 解析失败，已按文件名自动生成节目单');
      console.warn(err);
    }
  }

  const mediaFiles = files.filter((f) => !SHOW_JSON.test(f.path));
  const total = mediaFiles.length;
  let done = 0;
  let bytes = 0;
  const assets: AssetMeta[] = [];
  const byPath = new Map(mediaFiles.map((f) => [f.path, f]));
  const byLower = new Map(mediaFiles.map((f) => [f.path.toLowerCase(), f]));

  onProgress({ phase: 'scan', done: 0, total, label: '准备缓存…' });

  // 并发受限地缓存 + 探测 + 缩略图
  const concurrency = 3;
  let cursor = 0;
  const worker = async () => {
    while (cursor < mediaFiles.length) {
      const i = cursor++;
      const entry = mediaFiles[i];
      const kind = kindFromName(entry.file.name);
      if (!kind) continue;
      const key = entry.path;
      try {
        await idb.putBlob(key, entry.file);
        const probe = await probeMedia(entry.file, kind);
        let thumb: string | undefined;
        if (kind === 'image' || kind === 'video') {
          onProgress({ phase: 'thumb', done, total, label: `生成缩略图 · ${entry.file.name}` });
          thumb = await makeThumb(entry.file, kind);
        }
        const meta: AssetMeta = {
          key,
          path: key,
          name: entry.file.name,
          kind,
          mime: entry.file.type || guessMime(entry.file.name),
          size: entry.file.size,
          mtime: entry.file.lastModified,
          ...probe,
          thumb,
        };
        await idb.putAsset(meta);
        assets.push(meta);
        bytes += entry.file.size;
      } catch (err) {
        warnings.push(`缓存失败：${key}`);
        console.warn(err);
      } finally {
        done++;
        onProgress({ phase: 'cache', done, total, label: `缓存 ${done}/${total} · ${entry.file.name}` });
        if (done % 4 === 0) await new Promise((r) => setTimeout(r, 0));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, mediaFiles.length) }, worker));

  // 生成 cue 列表（「中场音乐」子文件夹只作中场曲库，不进入节目单）
  let cues: Cue[];
  if (showJson?.cues?.length) {
    cues = [];
    for (const item of showJson.cues) {
      const cue = resolveManifestCue(item, byPath, byLower, picked.folderName, warnings);
      if (cue) cues.push(cue);
    }
    cues = cues.filter((c) => !c.assetKey || !isIntermissionPath(c.assetKey));
  } else {
    cues = mediaFiles
      .filter((f) => !isIntermissionPath(f.path))
      .map((f) => {
        const kind = kindFromName(f.file.name);
        if (!kind) return null;
        return autoCue(f, kind, picked.folderName);
      })
      .filter(Boolean) as Cue[];
  }
  const intermissions = mediaFiles.filter(
    (f) => isIntermissionPath(f.path) && kindFromName(f.file.name) === 'audio',
  ).length;

  // 清理不在本次导入中的旧缓存，避免无限膨胀
  try {
    const old = await idb.allAssets();
    const keep = new Set(assets.map((a) => a.key));
    for (const a of old) {
      if (!keep.has(a.key)) {
        await idb.delAsset(a.key);
        await idb.delBlob(a.key);
      }
    }
  } catch (err) {
    console.warn('[import] reconcile failed', err);
  }

  const show: Show = {
    id: uid('show'),
    title: showJson?.title?.trim() || picked.folderName,
    cues,
    updatedAt: Date.now(),
    source: picked.folderName,
  };

  onProgress({ phase: 'done', done: total, total, label: '完成' });
  return { show, folderName: picked.folderName, warnings, files: mediaFiles.length, bytes, intermissions };
}

function resolveManifestCue(
  item: ShowJsonCue,
  byPath: Map<string, ImportedFile>,
  byLower: Map<string, ImportedFile>,
  folderName: string,
  warnings: string[],
): Cue | null {
  const options: CueOptions = {
    fit: item.fit,
    loop: item.loop,
    volume: item.volume,
    transition: item.transition,
    scene: item.scene,
  };
  const base = {
    id: uid(),
    title: item.title?.trim() || '',
    note: item.note,
    hotkey: item.hotkey,
    pinned: item.pinned,
    group: item.group,
    options,
  };
  if (item.file) {
    const path = normalizePath(item.file);
    const entry = byPath.get(path) ?? byLower.get(path.toLowerCase());
    if (!entry) {
      warnings.push(`show.json 中找不到文件：${item.file}`);
      return null;
    }
    const kind = item.kind ?? kindFromName(entry.file.name) ?? 'image';
    return {
      ...base,
      kind,
      title: base.title || prettyTitle(entry.file.name),
      assetKey: path,
      group: base.group || groupOf(path, folderName),
    };
  }
  if (item.intermission) {
    return { ...base, kind: 'intermission', title: base.title || '中场休息' };
  }
  if (item.scene) {
    return { ...base, kind: 'scene', title: base.title || `场景 · ${item.scene}`, options: { ...options, scene: item.scene } };
  }
  if (item.html) {
    return { ...base, kind: 'html', title: base.title || 'HTML 页面', html: item.html };
  }
  if (item.text) {
    return { ...base, kind: 'text', title: base.title || item.text.slice(0, 16), text: item.text };
  }
  if (item.url) {
    return { ...base, kind: item.kind ?? 'web', title: base.title || item.url, url: item.url };
  }
  warnings.push('show.json 中存在空条目，已忽略');
  return null;
}

function autoCue(entry: ImportedFile, kind: CueKind, folderName: string): Cue {
  return {
    id: uid(),
    kind,
    title: prettyTitle(entry.file.name),
    assetKey: entry.path,
    group: groupOf(entry.path, folderName),
    options: { transition: 'fade', fit: 'contain' },
  };
}

function groupOf(path: string, folderName: string): string {
  const parts = path.split('/');
  if (parts.length > 1) return parts[0];
  return folderName || '未分组';
}

function guessMime(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'avif':
      return 'image/avif';
    case 'svg':
      return 'image/svg+xml';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'ogg':
      return 'audio/ogg';
    case 'html':
    case 'htm':
      return 'text/html';
    default:
      return 'application/octet-stream';
  }
}

/** 缓存容量提醒 */
export async function storageSummary(): Promise<{ usage: number; quota: number; persisted: boolean }> {
  const est = await idb.estimate();
  let persisted = false;
  try {
    persisted = (await navigator.storage?.persisted?.()) ?? false;
  } catch {
    persisted = false;
  }
  return { ...est, persisted };
}

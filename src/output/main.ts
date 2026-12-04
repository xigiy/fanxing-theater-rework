import { getBus } from '../shared/bus';
import { idb } from '../shared/idb';
import {
  DEFAULT_SETTINGS,
  type AssetMeta,
  type BusMessage,
  type Cue,
  type LiveState,
  type Settings,
  type ScenePreset,
  type SubtitleState,
} from '../shared/types';
import { clamp, formatTime, prettyTitle, sceneLabel } from '../shared/media';
import { createStage, resolveQuality, type Stage } from './stage/stage';

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

const dom = {
  root: $('#stage-root') as HTMLDivElement,
  canvas: $('#gl') as HTMLCanvasElement,
  fgCanvas: $('#gl-fg') as HTMLCanvasElement,
  media: $('#media') as HTMLDivElement,
  idle: $('#idle') as HTMLDivElement,
  idleTitle: $('#idle-title') as HTMLHeadingElement,
  idleTime: $('#idle-time') as HTMLSpanElement,
  idleDate: $('#idle-date') as HTMLSpanElement,
  subtitle: $('#subtitle') as HTMLDivElement,
  subtitleText: $('#subtitle-text') as HTMLSpanElement,
  interlude: $('#interlude') as HTMLDivElement,
  interludeTitle: $('#interlude-title') as HTMLHeadingElement,
  interludeNext: $('#interlude-next') as HTMLParagraphElement,
  interludeList: $('#interlude-list') as HTMLOListElement,
  intermission: $('#intermission') as HTMLDivElement,
  intermissionNext: $('#intermission-next') as HTMLParagraphElement,
  intermissionTrack: $('#intermission-track') as HTMLParagraphElement,
  sceneLabel: $('#scene-label') as HTMLDivElement,
  webhint: $('#webhint') as HTMLDivElement,
  blackout: $('#blackout') as HTMLDivElement,
  consoleFloat: $('#console-float') as HTMLDivElement,
  consoleHead: $('#cf-head') as HTMLDivElement,
  consoleFrame: $('#cf-frame') as HTMLIFrameElement,
  consoleReload: $('#cf-reload') as HTMLButtonElement,
  consoleClose: $('#cf-close') as HTMLButtonElement,
  consoleResize: $('#cf-resize') as HTMLDivElement,
  consoleToggle: $('#console-toggle') as HTMLButtonElement,
  gate: $('#gate') as HTMLDivElement,
  hint: $('#hint') as HTMLDivElement,
  boot: $('#boot') as HTMLDivElement,
};

const bus = getBus();

let settings: Settings = { ...DEFAULT_SETTINGS };
let stage: Stage | null = null;
let fgStage: Stage | null = null;
let live: LiveState = {
  cue: null,
  cueIndex: -1,
  total: 0,
  playing: false,
  volume: settings.volume,
  blackout: false,
  subtitle: { text: '', visible: false },
  showTitle: '',
  transition: 'fade',
};
let ambientPreset: ScenePreset = settings.stageScene;
let lastCueSig = 'none';
let mediaEl: HTMLMediaElement | null = null;
let currentLayer: HTMLElement | null = null;
let pendingPlay: (() => void) | null = null;
let statusError = '';
let showTitle = '';
const layerUrls = new WeakMap<HTMLElement, string[]>();
const layerMedia = new WeakMap<HTMLElement, HTMLMediaElement>();
let webHintTimer = 0;
let sceneLabelTimer = 0;

/* 悬浮控制台：在输出页面内浮一个内嵌控制页的 iframe */
const CONSOLE_KEY = 'stage-cue-console-float-v2';
let consoleGeo = { x: 22, y: 11, w: 56, h: 74 };
let consoleLoaded = false;
let pendingSeek = -1;
let interludeAudio: HTMLAudioElement | null = null;
let interludeToken = 0;
let intermissionBusy = false;

/* ---------------- 基础工具 ---------------- */

function cueSignature(cue: Cue | null): string {
  if (!cue) return 'none';
  return [
    cue.id,
    cue.kind,
    cue.assetKey ?? '',
    cue.url ?? '',
    JSON.stringify(cue.options ?? {}),
    cue.text?.length ?? 0,
    cue.html?.length ?? 0,
  ].join('|');
}

function trackUrl(layer: HTMLElement, url: string): void {
  const list = layerUrls.get(layer) ?? [];
  list.push(url);
  layerUrls.set(layer, list);
}

async function resolveSource(cue: Cue): Promise<{ src: string; revoke: boolean }> {
  if (cue.url) return { src: cue.url, revoke: false };
  if (!cue.assetKey) throw new Error('该环节没有可播放的内容');
  const blob = await idb.getBlob(cue.assetKey);
  if (!blob) throw new Error('本机缓存中找不到素材，请重新导入文件夹');
  return { src: URL.createObjectURL(blob), revoke: true };
}

function destroyLayer(el: HTMLElement): void {
  const media = layerMedia.get(el);
  if (media) {
    try {
      media.pause();
    } catch {
      /* ignore */
    }
    media.removeAttribute('src');
    try {
      media.load();
    } catch {
      /* ignore */
    }
    if (mediaEl === media) mediaEl = null;
  }
  for (const url of layerUrls.get(el) ?? []) URL.revokeObjectURL(url);
  el.remove();
  if (currentLayer === el) currentLayer = null;
}

function clearLayers(): void {
  dom.media.querySelectorAll<HTMLElement>('.layer').forEach((el) => destroyLayer(el));
  currentLayer = null;
  mediaEl = null;
}

function makeLayer(extra: string[] = []): HTMLElement {
  const el = document.createElement('div');
  el.className = ['layer', ...extra].filter(Boolean).join(' ');
  return el;
}

function activateLayer(layer: HTMLElement, transition: LiveState['transition']): void {
  dom.media.appendChild(layer);
  void layer.offsetWidth;
  const old = currentLayer;
  currentLayer = layer;
  if (transition === 'zoom') layer.classList.add('zoom');
  requestAnimationFrame(() => {
    layer.classList.add('in');
  });
  if (old && old !== layer) {
    old.classList.remove('in');
    old.classList.add('out');
    if (transition === 'cut') window.setTimeout(() => destroyLayer(old), 0);
    else window.setTimeout(() => destroyLayer(old), 640);
  }
}

function waitFor(el: HTMLElement, event: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      el.removeEventListener(event, onEvent);
      el.removeEventListener('error', onError);
      resolve(ok);
    };
    const onEvent = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    el.addEventListener(event, onEvent, { once: true });
    el.addEventListener('error', onError, { once: true });
  });
}

function showGate(): void {
  dom.gate.classList.add('show');
}

function hideGate(): void {
  dom.gate.classList.remove('show');
}

function tryPlay(el: HTMLMediaElement): void {
  try {
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        pendingPlay = () => {
          void el.play().catch(() => undefined);
        };
        showGate();
      });
    }
  } catch {
    showGate();
  }
}

function enableAudio(): void {
  hideGate();
  const retry = pendingPlay;
  pendingPlay = null;
  retry?.();
  void keepAwake();
}

function applyPlaying(playing: boolean): void {
  stage?.setIntensity(playing ? 1 : 0.42);
  fgStage?.setIntensity(playing ? 0.95 : 0.55);
  if (!mediaEl) return;
  if (playing) tryPlay(mediaEl);
  else mediaEl.pause();
}

function applyVolume(base: number): void {
  const cueVolume = live.cue?.options?.volume ?? 1;
  if (mediaEl) mediaEl.volume = clamp(base * cueVolume, 0, 1);
}

function applySubtitle(sub: SubtitleState): void {
  const text = (sub?.text ?? '').trim();
  dom.subtitleText.textContent = text;
  const show = !!text && !!sub?.visible && !live.blackout;
  dom.subtitle.classList.toggle('show', show);
}

/* ---------------- 过场屏与中场音乐 ---------------- */

function isIntermissionPath(path: string): boolean {
  return path.split('/').slice(0, -1).includes('中场音乐');
}

function stopInterlude(): void {
  dom.interlude.hidden = true;
}

function stopIntermission(): void {
  interludeToken++;
  intermissionBusy = false;
  dom.intermission.hidden = true;
  if (interludeAudio) {
    const audio = interludeAudio;
    interludeAudio = null;
    audio.pause();
    audio.removeAttribute('src');
    try {
      audio.load();
    } catch {
      /* ignore */
    }
  }
}

/** 过场屏：节目自然播完后自动出现，展示当前节目表 */
function showInterlude(): void {
  dom.interludeTitle.textContent = showTitle || live.showTitle || '节目单';
  dom.interludeNext.textContent = live.upNext ? `接下来 · ${live.upNext}` : '节目即将继续';
  const list = dom.interludeList;
  list.innerHTML = '';
  for (const [i, item] of (live.program ?? []).entries()) {
    const li = document.createElement('li');
    if (i < live.cueIndex) li.className = 'is-past';
    else if (i === live.cueIndex) li.className = 'is-current';
    else if (i === live.cueIndex + 1) li.className = 'is-next';
    const no = document.createElement('span');
    no.className = 'il-no';
    no.textContent = String(i + 1).padStart(2, '0');
    const name = document.createElement('span');
    name.className = 'il-name';
    name.textContent = item.title;
    li.append(no, name);
    if (item.group) {
      const group = document.createElement('span');
      group.className = 'il-group';
      group.textContent = item.group;
      li.appendChild(group);
    }
    list.appendChild(li);
  }
  dom.intermission.hidden = true;
  dom.interlude.hidden = false;
}

function showIntermission(): void {
  stopInterlude();
  dom.intermissionNext.textContent = live.upNext ? `即将开始 · ${live.upNext}` : '中场休息中';
  dom.intermissionTrack.textContent = '';
  dom.intermission.hidden = false;
}

function playRandomIntermission(assets: AssetMeta[], token: number): void {
  if (token !== interludeToken) return;
  const pick = assets[Math.floor(Math.random() * assets.length)];
  void idb.getBlob(pick.key).then((blob) => {
    if (!blob || token !== interludeToken) return;
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = clamp(live.volume * 0.85, 0, 1);
    interludeAudio = audio;
    dom.intermissionTrack.textContent = `♪ ${prettyTitle(pick.name)}`;
    audio.addEventListener('ended', () => {
      URL.revokeObjectURL(url);
      if (interludeAudio === audio) interludeAudio = null;
      if (token === interludeToken) playRandomIntermission(assets, token);
    });
    void audio.play().catch(() => showGate());
  });
}

/** 中场：手动开启，或上屏指定位置的「中场」环节；随机播放中场音乐直到下一节目 */
async function startIntermission(): Promise<void> {
  if (intermissionBusy) return;
  intermissionBusy = true;
  const token = ++interludeToken;
  showIntermission();
  try {
    const assets = (await idb.allAssets()).filter(
      (a) => a.kind === 'audio' && isIntermissionPath(a.path),
    );
    if (token !== interludeToken) return;
    if (!assets.length) {
      dom.intermissionTrack.textContent = '未找到「中场音乐」· 可在素材根目录放入该子文件夹';
      return;
    }
    playRandomIntermission(assets, token);
  } catch (err) {
    console.warn('[intermission]', err);
    dom.intermissionTrack.textContent = '中场音乐读取失败';
  }
}

function onCueEnded(): void {
  live = { ...live, playing: false };
  stage?.setIntensity(0.42);
  fgStage?.setIntensity(0.55);
  showInterlude();
}

function setBlackout(on: boolean): void {
  if (on) {
    stopInterlude();
    stopIntermission();
  }
  dom.blackout.classList.toggle('on', on);
  if (settings.pauseOnBlackout) {
    stage?.setPaused(on);
    fgStage?.setPaused(on);
  } else {
    stage?.setPaused(false);
    fgStage?.setPaused(false);
  }
  dom.idle.classList.toggle('hidden', on || !!live.cue);
  applySubtitle(live.subtitle);
}

function showWebHint(text: string): void {
  window.clearTimeout(webHintTimer);
  dom.webhint.textContent = text;
  dom.webhint.classList.add('show');
  webHintTimer = window.setTimeout(() => dom.webhint.classList.remove('show'), 6500);
}

/* ---------------- 悬浮控制台 ---------------- */

function loadConsoleGeo(): void {
  try {
    const raw = localStorage.getItem(CONSOLE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Partial<typeof consoleGeo>;
    if (typeof saved.x === 'number' && typeof saved.y === 'number') {
      consoleGeo = {
        x: clamp(saved.x, 0, 92),
        y: clamp(saved.y, 0, 92),
        w: clamp(saved.w ?? consoleGeo.w, 18, 100 - clamp(saved.x, 0, 92)),
        h: clamp(saved.h ?? consoleGeo.h, 18, 100 - clamp(saved.y, 0, 92)),
      };
    }
  } catch {
    /* ignore */
  }
}

function saveConsoleGeo(): void {
  try {
    localStorage.setItem(CONSOLE_KEY, JSON.stringify(consoleGeo));
  } catch {
    /* ignore */
  }
}

function applyConsoleGeo(): void {
  const { x, y, w, h } = consoleGeo;
  dom.consoleFloat.style.left = `${x}%`;
  dom.consoleFloat.style.top = `${y}%`;
  dom.consoleFloat.style.width = `${w}%`;
  dom.consoleFloat.style.height = `${h}%`;
}

function openConsole(): void {
  if (!consoleLoaded) {
    consoleLoaded = true;
    dom.consoleFrame.src = new URL('index.html?embed=1', location.href).href;
  }
  applyConsoleGeo();
  dom.consoleFloat.hidden = false;
  dom.consoleToggle.classList.add('on');
}

function closeConsole(): void {
  dom.consoleFloat.hidden = true;
  dom.consoleToggle.classList.remove('on');
}

function toggleConsole(): void {
  if (dom.consoleFloat.hidden) openConsole();
  else closeConsole();
}

function reloadConsole(): void {
  const src = dom.consoleFrame.src;
  dom.consoleFrame.src = 'about:blank';
  window.setTimeout(() => {
    dom.consoleFrame.src = src;
  }, 60);
}

function bindConsoleFloat(): void {
  dom.consoleToggle.addEventListener('click', () => toggleConsole());
  dom.consoleClose.addEventListener('click', () => closeConsole());
  dom.consoleReload.addEventListener('click', () => reloadConsole());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'c' && e.key !== 'C') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    toggleConsole();
  });

  const startDrag = (e: PointerEvent, mode: 'move' | 'resize') => {
    if (dom.consoleFloat.hidden) return;
    e.preventDefault();
    const start = { ...consoleGeo };
    const startX = e.clientX;
    const startY = e.clientY;
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const minW = (320 / vw) * 100;
    const minH = (240 / vh) * 100;
    const prevPE = dom.consoleFrame.style.pointerEvents;
    dom.consoleFrame.style.pointerEvents = 'none';
    dom.consoleFloat.classList.add(mode === 'move' ? 'dragging' : 'resizing');
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const dx = ((ev.clientX - startX) / vw) * 100;
      const dy = ((ev.clientY - startY) / vh) * 100;
      if (mode === 'move') {
        consoleGeo.x = clamp(start.x + dx, 0, 100 - start.w);
        consoleGeo.y = clamp(start.y + dy, 0, 100 - start.h);
      } else {
        consoleGeo.w = clamp(start.w + dx, minW, 100 - start.x);
        consoleGeo.h = clamp(start.h + dy, minH, 100 - start.y);
      }
      applyConsoleGeo();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dom.consoleFrame.style.pointerEvents = prevPE;
      dom.consoleFloat.classList.remove('dragging', 'resizing');
      saveConsoleGeo();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  dom.consoleHead.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    startDrag(e, 'move');
  });
  dom.consoleResize.addEventListener('pointerdown', (e) => startDrag(e, 'resize'));
}

function showSceneLabel(text: string): void {
  window.clearTimeout(sceneLabelTimer);
  dom.sceneLabel.textContent = text;
  dom.sceneLabel.classList.add('show');
  sceneLabelTimer = window.setTimeout(() => dom.sceneLabel.classList.remove('show'), 3200);
}

function failLayer(message: string): void {
  statusError = message;
  const layer = makeLayer(['error-layer']);
  const card = document.createElement('div');
  card.className = 'error-card';
  const tag = document.createElement('b');
  tag.textContent = 'MEDIA ERROR';
  const p = document.createElement('div');
  p.textContent = message;
  card.append(tag, p);
  layer.appendChild(card);
  activateLayer(layer, 'fade');
  mediaEl = null;
}

/* ---------------- 播放器卡片 ---------------- */

interface PlayerUi {
  card: HTMLDivElement;
  fill: HTMLElement;
  timeEl: HTMLElement;
  stateEl: HTMLElement;
}

function buildPlayerChrome(card: HTMLDivElement, badge: string, title: string): PlayerUi {
  const bar = document.createElement('div');
  bar.className = 'player-bar';

  const tag = document.createElement('span');
  tag.className = 'player-badge';
  tag.textContent = badge;

  const meta = document.createElement('div');
  meta.className = 'player-meta';
  const titleEl = document.createElement('b');
  titleEl.className = 'player-title';
  titleEl.textContent = title;
  const timeEl = document.createElement('span');
  timeEl.className = 'player-time';
  timeEl.textContent = '00:00 / 00:00';
  meta.append(titleEl, timeEl);

  const stateEl = document.createElement('span');
  stateEl.className = 'player-state';
  stateEl.textContent = '已暂停';

  bar.append(tag, meta, stateEl);

  const progress = document.createElement('div');
  progress.className = 'player-progress';
  const fill = document.createElement('i');
  progress.appendChild(fill);

  card.append(bar, progress);
  return { card, fill, timeEl, stateEl };
}

function applyPendingSeek(media: HTMLMediaElement): void {
  if (pendingSeek < 0) return;
  const target = pendingSeek;
  const apply = () => {
    const duration = Number.isFinite(media.duration) ? media.duration : 0;
    if (!duration) return;
    media.currentTime = clamp(target, 0, Math.max(0, duration - 0.05));
    pendingSeek = -1;
    sendStatus();
  };
  if (Number.isFinite(media.duration) && media.duration > 0) apply();
  else media.addEventListener('loadedmetadata', apply, { once: true });
}

function wirePlayer(ui: PlayerUi, media: HTMLMediaElement): void {
  const paint = () => {
    const duration = Number.isFinite(media.duration) ? media.duration : 0;
    const time = media.currentTime || 0;
    ui.fill.style.width = duration ? `${Math.min(100, (time / duration) * 100)}%` : '0%';
    ui.timeEl.textContent = `${formatTime(time)} / ${duration ? formatTime(duration) : '00:00'}`;
    const playing = !media.paused && !media.ended;
    ui.card.classList.toggle('playing', playing);
    ui.stateEl.textContent = media.ended ? '已结束' : playing ? '播放中' : '已暂停';
  };
  media.addEventListener('loadedmetadata', paint);
  media.addEventListener('durationchange', paint);
  media.addEventListener('timeupdate', paint);
  media.addEventListener('play', paint);
  media.addEventListener('pause', paint);
  media.addEventListener('ended', paint);
  paint();
}

/* ---------------- 3D 前景遮挡层 ---------------- */

async function applyForeground(): Promise<void> {
  const on = !!settings.foreground;
  dom.fgCanvas.hidden = !on;
  if (!on) {
    fgStage?.dispose();
    fgStage = null;
    return;
  }
  if (!fgStage) {
    const created = await createStage(dom.fgCanvas, {
      renderer: settings.renderer,
      quality: settings.quality,
      preset: ambientPreset,
      variant: 'foreground',
    });
    if (!settings.foreground) {
      created?.dispose();
      return;
    }
    fgStage = created;
  }
  fgStage?.setQuality(resolveQuality(settings.quality));
  fgStage?.setPreset(ambientPreset);
  fgStage?.setIntensity(live.playing ? 0.95 : 0.55);
  fgStage?.setPaused(live.blackout && settings.pauseOnBlackout);
}

/* ---------------- 渲染各类型环节 ---------------- */

async function renderCue(cue: Cue | null, transition: LiveState['transition']): Promise<void> {
  statusError = '';
  pendingSeek = -1;
  stopInterlude();
  stopIntermission();
  if (cue?.kind === 'intermission') {
    clearLayers();
    stage?.setPreset(ambientPreset);
    fgStage?.setPreset(ambientPreset);
    mediaEl = null;
    void startIntermission();
    return;
  }
  if (!cue) {
    clearLayers();
    stage?.setPreset(ambientPreset);
    fgStage?.setPreset(ambientPreset);
    return;
  }

  const sig = cueSignature(cue);
  try {
    if (cue.kind === 'scene') {
      clearLayers();
      ambientPreset = cue.options?.scene ?? settings.stageScene;
      stage?.setPreset(ambientPreset);
      fgStage?.setPreset(ambientPreset);
      stage?.pulse(1.1);
      showSceneLabel(`场景 · ${sceneLabel(ambientPreset)}`);
      return;
    }

    if (cue.kind === 'text') {
      const layer = makeLayer(['text-layer']);
      const card = document.createElement('div');
      card.className = 'text-card';
      card.textContent = cue.text ?? cue.title ?? '';
      const len = (cue.text ?? '').length;
      const size = len < 16 ? '7.2vw' : len < 40 ? '5.2vw' : len < 90 ? '3.8vw' : len < 200 ? '2.8vw' : '2.1vw';
      card.style.fontSize = `clamp(20px, ${size}, 96px)`;
      layer.appendChild(card);
      mediaEl = null;
      activateLayer(layer, transition);
      return;
    }

    if (cue.kind === 'image') {
      const { src, revoke } = await resolveSource(cue);
      if (sig !== lastCueSig) {
        if (revoke) URL.revokeObjectURL(src);
        return;
      }
      const layer = makeLayer();
      if (revoke) trackUrl(layer, src);
      const img = document.createElement('img');
      img.className = `media-img fit-${cue.options?.fit ?? 'contain'}`;
      img.src = src;
      img.decoding = 'async';
      layer.appendChild(img);
      mediaEl = null;
      const ok = await waitFor(img, 'load', 2000);
      if (sig !== lastCueSig) {
        destroyLayer(layer);
        return;
      }
      if (!ok) {
        destroyLayer(layer);
        failLayer('图片加载失败或格式不受支持');
        return;
      }
      activateLayer(layer, transition);
      return;
    }

    if (cue.kind === 'video') {
      const { src, revoke } = await resolveSource(cue);
      if (sig !== lastCueSig) {
        if (revoke) URL.revokeObjectURL(src);
        return;
      }
      const layer = makeLayer(['player-layer']);
      if (revoke) trackUrl(layer, src);
      const video = document.createElement('video');
      video.className = `player-video fit-${cue.options?.fit ?? 'contain'}`;
      video.src = src;
      video.loop = !!cue.options?.loop;
      video.playsInline = true;
      video.preload = 'auto';
      video.volume = clamp(live.volume * (cue.options?.volume ?? 1), 0, 1);

      const card = document.createElement('div');
      card.className = 'player-card video-player';
      const screen = document.createElement('div');
      screen.className = 'player-screen';
      screen.appendChild(video);
      card.appendChild(screen);
      const ui = buildPlayerChrome(card, 'VIDEO', cue.title);
      wirePlayer(ui, video);
      layer.appendChild(card);

      layerMedia.set(layer, video);
      mediaEl = video;
      applyPendingSeek(video);
      video.addEventListener('ended', onCueEnded);
      const canPlay = await waitFor(video, 'loadeddata', 3200);
      if (sig !== lastCueSig) {
        destroyLayer(layer);
        return;
      }
      if (!canPlay) {
        destroyLayer(layer);
        failLayer('视频加载失败，可能是编码不受支持或文件损坏');
        return;
      }
      activateLayer(layer, transition);
      if (live.playing) tryPlay(video);
      return;
    }

    if (cue.kind === 'audio') {
      const { src, revoke } = await resolveSource(cue);
      if (sig !== lastCueSig) {
        if (revoke) URL.revokeObjectURL(src);
        return;
      }
      const layer = makeLayer(['player-layer']);
      if (revoke) trackUrl(layer, src);
      const audio = document.createElement('audio');
      audio.src = src;
      audio.loop = !!cue.options?.loop;
      audio.volume = clamp(live.volume * (cue.options?.volume ?? 1), 0, 1);

      const card = document.createElement('div');
      card.className = 'player-card audio-player';
      const art = document.createElement('div');
      art.className = 'player-art';
      const disc = document.createElement('div');
      disc.className = 'player-disc';
      const note = document.createElement('span');
      note.textContent = '♪';
      disc.appendChild(note);
      const eq = document.createElement('div');
      eq.className = 'player-eq';
      for (let i = 0; i < 7; i++) eq.appendChild(document.createElement('i'));
      art.append(disc, eq);
      card.appendChild(art);
      const ui = buildPlayerChrome(card, 'AUDIO', cue.title);
      wirePlayer(ui, audio);
      layer.append(card, audio);

      layerMedia.set(layer, audio);
      mediaEl = audio;
      applyPendingSeek(audio);

      audio.addEventListener('ended', onCueEnded);

      activateLayer(layer, transition);
      if (live.playing) tryPlay(audio);
      return;
    }

    if (cue.kind === 'html' || cue.kind === 'web') {
      const layer = makeLayer();
      const iframe = document.createElement('iframe');
      iframe.className = 'media-frame';
      iframe.setAttribute('allow', 'autoplay; fullscreen; clipboard-write; encrypted-media');
      iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock');
      iframe.referrerPolicy = 'no-referrer';
      let note = '';
      if (cue.kind === 'html') {
        if (cue.html) {
          iframe.srcdoc = cue.html;
          note = 'HTML 环节 · 由内联代码渲染';
        } else if (cue.assetKey) {
          const blob = await idb.getBlob(cue.assetKey);
          if (!blob) throw new Error('本机缓存中找不到 HTML 文件');
          iframe.srcdoc = await blob.text();
          note = 'HTML 环节 · 单文件渲染（相对路径资源可能不可用）';
        } else if (cue.url) {
          iframe.src = cue.url;
          note = '网页环节 · 若空白，站点可能禁止嵌入';
        }
      } else {
        if (!cue.url) throw new Error('该外链环节没有地址');
        iframe.src = cue.url;
        note = '外链环节 · 若空白，站点可能禁止被嵌入';
      }
      if (sig !== lastCueSig) return;
      layer.appendChild(iframe);
      mediaEl = null;
      activateLayer(layer, transition);
      if (note) showWebHint(note);
      return;
    }
  } catch (err) {
    if (sig !== lastCueSig) return;
    console.warn('[output] render failed', err);
    failLayer(err instanceof Error ? err.message : '环节加载失败');
  }
}

/* ---------------- 状态应用 ---------------- */

function applyLive(next: LiveState): void {
  const prev = live;
  live = next;
  if (next.showTitle) {
    showTitle = next.showTitle;
    dom.idleTitle.textContent = showTitle;
    document.title = `${showTitle} · 大屏输出`;
  }

  const phase = next.total > 1 && next.cueIndex >= 0 ? next.cueIndex / (next.total - 1) : 0;
  stage?.setPhase(phase);
  fgStage?.setPhase(phase);

  const sig = cueSignature(next.cue);
  if (sig !== lastCueSig) {
    lastCueSig = sig;
    void renderCue(next.cue, next.transition ?? 'fade');
    if (next.cue && next.cue.kind !== 'scene') stage?.pulse(0.7);
  }

  dom.idle.classList.toggle('hidden', !!next.cue || next.blackout);

  if (next.playing !== prev.playing) applyPlaying(next.playing);
  applyVolume(next.volume);
  applySubtitle(next.subtitle);
  if (next.blackout !== prev.blackout) setBlackout(next.blackout);
}

function handleMessage(msg: BusMessage): void {
  switch (msg.t) {
    case 'settings': {
      const prevRenderer = settings.renderer;
      const prevForeground = settings.foreground;
      settings = { ...settings, ...msg.settings };
      stage?.setQuality(resolveQuality(settings.quality));
      fgStage?.setQuality(resolveQuality(settings.quality));
      if (!live.cue) {
        ambientPreset = settings.stageScene;
        stage?.setPreset(ambientPreset);
        fgStage?.setPreset(ambientPreset);
      }
      if (settings.foreground !== prevForeground) void applyForeground();
      if (msg.showTitle && !live.showTitle) {
        showTitle = msg.showTitle;
        dom.idleTitle.textContent = showTitle;
      }
      if (settings.renderer !== prevRenderer) void maybeRebuildStage();
      setBlackout(live.blackout);
      break;
    }
    case 'live':
      applyLive(msg.live);
      break;
    case 'intermission':
      if (msg.on) void startIntermission();
      else stopIntermission();
      break;
    case 'seek': {
      stopInterlude();
      const duration = mediaEl && Number.isFinite(mediaEl.duration) ? mediaEl.duration : 0;
      if (!mediaEl || !duration) {
        pendingSeek = msg.time;
        break;
      }
      mediaEl.currentTime = clamp(msg.time, 0, Math.max(0, duration - 0.05));
      sendStatus();
      break;
    }
    case 'transport': {
      if (msg.action === 'toggle') {
        live = { ...live, playing: !live.playing };
        if (live.playing) {
          stopInterlude();
          if (live.cue?.kind !== 'intermission') stopIntermission();
        }
        applyPlaying(live.playing);
      } else if (msg.action === 'play') {
        live = { ...live, playing: true };
        stopInterlude();
        if (live.cue?.kind !== 'intermission') stopIntermission();
        applyPlaying(true);
      } else if (msg.action === 'pause') {
        live = { ...live, playing: false };
        applyPlaying(false);
      } else if (msg.action === 'replay') {
        if (mediaEl) {
          stopInterlude();
          if (live.cue?.kind !== 'intermission') stopIntermission();
          try {
            mediaEl.currentTime = 0;
          } catch {
            /* ignore */
          }
          live = { ...live, playing: true };
          applyPlaying(true);
        }
      } else if (msg.action === 'seek') {
        if (mediaEl && typeof msg.value === 'number') {
          try {
            mediaEl.currentTime = clamp(msg.value, 0, mediaEl.duration || 0);
          } catch {
            /* ignore */
          }
        }
      }
      break;
    }
    case 'volume':
      live = { ...live, volume: msg.value };
      applyVolume(msg.value);
      break;
    case 'blackout':
      live = { ...live, blackout: msg.on };
      setBlackout(msg.on);
      break;
    case 'subtitle':
      live = { ...live, subtitle: { text: msg.text, visible: msg.visible } };
      applySubtitle(live.subtitle);
      break;
    case 'scene':
      ambientPreset = msg.preset;
      stage?.setPreset(msg.preset);
      fgStage?.setPreset(msg.preset);
      stage?.pulse(0.8);
      showSceneLabel(`场景 · ${sceneLabel(msg.preset)}`);
      break;
    case 'sync-request':
      bus.send({ t: 'output-hello', winId: bus.selfId });
      bus.send({ t: 'output-ready', winId: bus.selfId, renderer: stage?.kind ?? 'none' });
      break;
    case 'ping':
      bus.send({ t: 'pong', at: msg.at });
      break;
    default:
      break;
  }
}

/* ---------------- 舞台 / 时钟 / 状态 ---------------- */

async function maybeRebuildStage(): Promise<void> {
  if (!settings.renderer || settings.renderer === 'auto') return;
  if (stage?.kind === settings.renderer) return;
  stage?.dispose();
  stage = await createStage(dom.canvas, {
    renderer: settings.renderer,
    quality: settings.quality,
    preset: ambientPreset,
  });
  if (!stage) dom.root.classList.add('no-gl');
  else dom.root.classList.remove('no-gl');
  stage?.setQuality(resolveQuality(settings.quality));
  stage?.setPreset(ambientPreset);
  if (settings.foreground) {
    fgStage?.dispose();
    fgStage = null;
    void applyForeground();
  }
}

function tickClock(): void {
  const now = new Date();
  dom.idleTime.textContent = now.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  dom.idleDate.textContent = now.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
}

function sendStatus(): void {
  const duration = mediaEl && Number.isFinite(mediaEl.duration) ? mediaEl.duration : 0;
  const time = mediaEl ? mediaEl.currentTime : 0;
  bus.send({
    t: 'status',
    status: {
      playing: live.playing,
      time,
      duration,
      fps: stage?.fps() ?? 0,
      renderer: stage?.kind ?? 'none',
      error: statusError || undefined,
    },
  });
}

function startStatusLoop(): void {
  window.setInterval(sendStatus, 500);
}

async function keepAwake(): Promise<void> {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request: (type: string) => Promise<unknown> } }).wakeLock;
    await wl?.request('screen');
  } catch {
    /* 不支持则忽略 */
  }
}

function setupInput(): void {
  dom.gate.addEventListener('click', enableAudio);
  dom.gate.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      enableAudio();
    }
  });
  document.addEventListener(
    'pointerdown',
    () => {
      if (pendingPlay) enableAudio();
      void keepAwake();
    },
    { capture: true },
  );

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      /* ignore */
    }
  };
  document.addEventListener('dblclick', () => void toggleFullscreen());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      void toggleFullscreen();
    }
  });

  let cursorTimer = 0;
  const wakeCursor = () => {
    document.body.classList.remove('hide-cursor');
    window.clearTimeout(cursorTimer);
    cursorTimer = window.setTimeout(() => document.body.classList.add('hide-cursor'), 2600);
  };
  window.addEventListener('pointermove', wakeCursor);
  wakeCursor();

  window.setTimeout(() => dom.hint.classList.add('hide'), 7000);
}

async function boot(): Promise<void> {
  try {
    const stored = await idb.get<Settings>('settings');
    if (stored) settings = { ...DEFAULT_SETTINGS, ...stored };
  } catch {
    /* ignore */
  }
  ambientPreset = settings.stageScene;
  dom.idleTitle.textContent = '舞台准备就绪';
  tickClock();
  window.setInterval(tickClock, 10_000);
  setupInput();
  loadConsoleGeo();
  bindConsoleFloat();

  try {
    stage = await createStage(dom.canvas, {
      renderer: settings.renderer,
      quality: settings.quality,
      preset: ambientPreset,
    });
  } catch (err) {
    console.warn('[output] stage create failed', err);
  }
  if (!stage) dom.root.classList.add('no-gl');
  stage?.setQuality(resolveQuality(settings.quality));
  stage?.setPreset(ambientPreset);
  if (settings.foreground) void applyForeground();

  bus.on(handleMessage);
  bus.send({ t: 'output-hello', winId: bus.selfId });
  bus.send({ t: 'sync-request' });
  bus.send({ t: 'output-ready', winId: bus.selfId, renderer: stage?.kind ?? 'none' });
  startStatusLoop();

  window.setTimeout(() => dom.boot.classList.add('hide'), 350);
  window.addEventListener('resize', () => {
    stage?.resize();
    fgStage?.resize();
  });
}

void boot();

// 便于排查：大屏控制台可查看当前状态
(window as unknown as { __stage?: unknown }).__stage = { get live() { return live; }, get stage() { return stage; } };

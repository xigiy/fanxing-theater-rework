import type { Cue, Show } from '../shared/types';
import { idb } from '../shared/idb';
import { uid } from '../shared/media';

interface PosterConfig {
  bg1: string;
  bg2: string;
  glow1: string;
  glow2: string;
  accent: string;
  title: string;
  kicker: string;
  sub: string;
}

function drawPoster(cfg: PosterConfig, w = 1920, h = 1080): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, cfg.bg1);
  bg.addColorStop(1, cfg.bg2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const withAlpha = (hex: string, alpha: number) => {
    const m = hex.replace('#', '');
    const r = parseInt(m.slice(0, 2), 16);
    const g = parseInt(m.slice(2, 4), 16);
    const b = parseInt(m.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  ctx.globalCompositeOperation = 'screen';
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  glow(w * 0.22, h * 0.28, w * 0.55, cfg.glow1);
  glow(w * 0.82, h * 0.72, w * 0.5, cfg.glow2);
  glow(w * 0.55, h * 0.1, w * 0.36, 'rgba(255,255,255,0.10)');

  // 斜向光束
  for (let i = 0; i < 5; i++) {
    const x = w * (0.12 + i * 0.19);
    const grad = ctx.createLinearGradient(x, 0, x - w * 0.18, h);
    grad.addColorStop(0, withAlpha(cfg.accent, 0.16));
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + w * 0.06, 0);
    ctx.lineTo(x - w * 0.22, h);
    ctx.lineTo(x - w * 0.32, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  // 网格
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 96) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 96) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // 粒子
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 130; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = rand() * 2.2 + 0.4;
    ctx.globalAlpha = 0.15 + rand() * 0.55;
    ctx.fillStyle = rand() > 0.75 ? cfg.accent : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 暗角
  const vig = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, h * 0.95);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.66)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // 边框
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 40, w - 80, h - 80);

  // 角标
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 18px "SF Mono", "Cascadia Code", ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText('STAGE VISUAL / 梵星剧场', w - 84, 106);
  ctx.textAlign = 'left';
  ctx.fillText('LIVE · 2026', 84, 106);

  // 文案
  const left = 112;
  ctx.fillStyle = cfg.accent;
  ctx.font = '600 22px "SF Mono", "Cascadia Code", ui-monospace, monospace';
  ctx.letterSpacing = '10px';
  ctx.fillText(cfg.kicker, left, h - 330);
  ctx.letterSpacing = '0px';

  ctx.save();
  ctx.shadowColor = cfg.glow1;
  ctx.shadowBlur = 60;
  ctx.fillStyle = '#f5f7fa';
  ctx.font = '700 186px "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif';
  ctx.letterSpacing = '22px';
  ctx.fillText(cfg.title, left - 8, h - 150);
  ctx.restore();
  ctx.letterSpacing = '0px';

  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.font = '400 24px "PingFang SC", "Noto Sans SC", sans-serif';
  ctx.letterSpacing = '6px';
  ctx.fillText(cfg.sub, left, h - 96);
  ctx.letterSpacing = '0px';

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.moveTo(left, h - 72);
  ctx.lineTo(left + 220, h - 72);
  ctx.stroke();

  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/jpeg', quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas toBlob failed'))), type, quality);
  });
}

function thumbFromCanvas(canvas: HTMLCanvasElement): string {
  const maxW = 480;
  const scale = Math.min(1, maxW / canvas.width);
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * scale);
  c.height = Math.round(canvas.height * scale);
  c.getContext('2d')?.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.72);
}

function makeAmbientWav(seconds = 14, variant = 0): Blob {
  const sr = 44100;
  const n = Math.floor(sr * seconds);
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + n * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, n * 2, true);

  const sets = [
    [
      { f: 110.0, a: 0.26 },
      { f: 164.81, a: 0.16 },
      { f: 220.0, a: 0.17 },
      { f: 261.63, a: 0.12 },
      { f: 329.63, a: 0.10 },
      { f: 493.88, a: 0.05 },
    ],
    [
      { f: 146.83, a: 0.22 },
      { f: 196.0, a: 0.14 },
      { f: 293.66, a: 0.12 },
      { f: 369.99, a: 0.09 },
      { f: 440.0, a: 0.06 },
    ],
  ];
  const notes = sets[variant % sets.length];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const attack = Math.min(1, t / 2.2);
    const release = Math.min(1, (seconds - t) / 2.6);
    const env = Math.max(0, attack * release);
    const lfo = 0.78 + 0.22 * Math.sin(2 * Math.PI * 0.12 * t);
    let sample = 0;
    for (const note of notes) {
      sample += Math.sin(2 * Math.PI * note.f * t) * note.a;
      sample += Math.sin(2 * Math.PI * note.f * 1.003 * t + 0.4) * note.a * 0.35;
    }
    const v = sample * env * lfo * 0.55;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

const DEMO_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;overflow:hidden;background:#05070c;color:#fff;
    font-family:"PingFang SC","Noto Sans SC",sans-serif}
  .wrap{position:relative;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4vh}
  .bg{position:absolute;inset:0;background:
    radial-gradient(60% 60% at 50% 40%,rgba(50,230,180,.20),transparent 70%),
    radial-gradient(50% 50% at 80% 80%,rgba(255,170,60,.18),transparent 70%),#05070c}
  .ring{position:absolute;border:1px solid rgba(120,255,220,.35);border-radius:50%;
    width:48vw;height:48vw;animation:spin 26s linear infinite}
  .ring:nth-child(2){width:60vw;height:60vw;border-color:rgba(255,190,90,.28);animation-duration:40s;animation-direction:reverse}
  .ring:nth-child(3){width:36vw;height:36vw;border-style:dashed;animation-duration:18s}
  @keyframes spin{to{transform:rotate(360deg)}}
  .kicker{position:relative;font-size:1.1vw;letter-spacing:.5em;color:#6fe9c4;font-family:monospace}
  h1{position:relative;margin:0;font-size:7vw;letter-spacing:.12em;text-shadow:0 0 6vw rgba(80,255,210,.35)}
  p{position:relative;font-size:1.6vw;letter-spacing:.3em;color:rgba(255,255,255,.6);margin:0}
  .live{position:relative;display:flex;gap:.8vw;align-items:center;font-size:.9vw;letter-spacing:.3em;color:rgba(255,255,255,.45);font-family:monospace}
  .dot{width:.6vw;height:.6vw;border-radius:50%;background:#ff453a;box-shadow:0 0 1vw #ff453a;animation:pulse 1.6s infinite}
  @keyframes pulse{50%{opacity:.3;transform:scale(.7)}}
</style></head>
<body><div class="wrap">
  <div class="bg"></div><div class="ring"></div><div class="ring"></div><div class="ring"></div>
  <div class="kicker">INTERACTIVE SCREEN</div>
  <h1>现场互动</h1>
  <p>扫 码 上 墙 · 为 今 晚 喝 彩</p>
  <div class="live"><span class="dot"></span>LIVE · 弹幕通道已开启</div>
</div></body></html>`;

interface DemoAsset {
  key: string;
  name: string;
  blob: Blob;
  kind: 'image' | 'audio';
  width?: number;
  height?: number;
  duration?: number;
  thumb?: string;
}

export async function buildDemoShow(): Promise<Show> {
  await idb.clearAssets();

  const posters: { cfg: PosterConfig; key: string; name: string; title: string; group: string }[] = [
    {
      key: 'demo/main-01.jpg',
      name: '主视觉-星火.jpg',
      title: '主视觉 · 星火',
      group: '01 开场',
      cfg: {
        bg1: '#04131a',
        bg2: '#071018',
        glow1: 'rgba(50,240,190,0.38)',
        glow2: 'rgba(255,170,60,0.30)',
        accent: '#7dffd8',
        title: '星火',
        kicker: '2026 NEW YEAR GALA',
        sub: '新 年 晚 会 · 开 场 主 视 觉',
      },
    },
    {
      key: 'demo/main-02.jpg',
      name: '主视觉-礼赞.jpg',
      title: '主视觉 · 礼赞',
      group: '03 颁奖',
      cfg: {
        bg1: '#160b04',
        bg2: '#0b0705',
        glow1: 'rgba(255,180,60,0.42)',
        glow2: 'rgba(255,90,50,0.22)',
        accent: '#ffcf7a',
        title: '礼赞',
        kicker: 'ANNUAL AWARDS 2026',
        sub: '年 度 盛 典 · 颁 奖 环 节',
      },
    },
    {
      key: 'demo/main-03.jpg',
      name: '主视觉-谢幕.jpg',
      title: '主视觉 · 谢幕',
      group: '05 谢幕',
      cfg: {
        bg1: '#080d18',
        bg2: '#05070b',
        glow1: 'rgba(90,140,255,0.28)',
        glow2: 'rgba(120,255,220,0.22)',
        accent: '#a9c7ff',
        title: '谢幕',
        kicker: 'FINALE / THANK YOU',
        sub: '谢 幕 · 全 体 合 唱',
      },
    },
  ];

  const assets: DemoAsset[] = [];
  for (const p of posters) {
    const canvas = drawPoster(p.cfg);
    const blob = await canvasToBlob(canvas);
    assets.push({
      key: p.key,
      name: p.name,
      blob,
      kind: 'image',
      width: canvas.width,
      height: canvas.height,
      thumb: thumbFromCanvas(canvas),
    });
  }

  const wav = makeAmbientWav();
  assets.push({ key: 'demo/ambient.wav', name: '暖场音乐-星夜和弦.wav', blob: wav, kind: 'audio', duration: 14 });
  const midiA = makeAmbientWav(12, 1);
  assets.push({ key: 'demo/中场音乐/01-中场漫步.wav', name: '中场漫步.wav', blob: midiA, kind: 'audio', duration: 12 });
  const midiB = makeAmbientWav(16, 0);
  assets.push({ key: 'demo/中场音乐/02-中场微光.wav', name: '中场微光.wav', blob: midiB, kind: 'audio', duration: 16 });

  for (const a of assets) {
    await idb.putBlob(a.key, a.blob);
    await idb.putAsset({
      key: a.key,
      path: a.key,
      name: a.name,
      kind: a.kind,
      mime: a.blob.type,
      size: a.blob.size,
      mtime: Date.now(),
      width: a.width,
      height: a.height,
      duration: a.duration,
      thumb: a.thumb,
    });
  }

  const cue = (partial: Partial<Cue> & Pick<Cue, 'kind' | 'title' | 'group'>): Cue => ({
    id: uid(),
    options: { transition: 'fade', fit: 'contain' },
    ...partial,
  });

  const cues: Cue[] = [
    cue({ kind: 'scene', title: '开场 · 极光', group: '01 开场', note: '观众入场，3D 极光暖场', options: { scene: 'aurora' } }),
    cue({
      kind: 'image',
      title: '主视觉 · 星火',
      group: '01 开场',
      assetKey: 'demo/main-01.jpg',
      pinned: true,
      hotkey: '1',
      note: '大屏主视觉，开场上屏',
      options: { fit: 'contain', transition: 'fade' },
    }),
    cue({
      kind: 'text',
      title: '串场词 · 开场舞蹈',
      group: '02 节目',
      text: '请欣赏\n开场舞蹈《星火》',
      note: '主持人串场文字卡',
      options: { transition: 'fade' },
    }),
    cue({
      kind: 'html',
      title: '互动大屏 · 现场应援',
      group: '02 节目',
      html: DEMO_HTML,
      pinned: true,
      hotkey: '2',
      note: '内联 HTML 互动页示例',
      options: { transition: 'fade' },
    }),
    cue({
      kind: 'audio',
      title: '暖场音乐 · 星夜和弦',
      group: '02 节目',
      assetKey: 'demo/ambient.wav',
      pinned: true,
      hotkey: '3',
      note: '播完后自动显示过场屏（当前节目表）',
      options: { loop: false, volume: 0.8, transition: 'fade' },
    }),
    cue({
      kind: 'intermission',
      title: '中场休息 · 观众互动',
      group: '02 节目',
      note: '指定位置的中场：随机播放「中场音乐」，下一条节目开始即结束',
    }),
    cue({
      kind: 'scene',
      title: '追光 · 主持串场',
      group: '03 颁奖',
      note: '顶部追光场景，适合主持串场',
      options: { scene: 'spotlight' },
    }),
    cue({
      kind: 'image',
      title: '主视觉 · 礼赞',
      group: '03 颁奖',
      assetKey: 'demo/main-02.jpg',
      note: '颁奖环节主视觉',
      options: { fit: 'contain', transition: 'zoom' },
    }),
    cue({
      kind: 'scene',
      title: '星野 · 柔光',
      group: '04 尾声',
      note: '深空星野，安静收尾',
      options: { scene: 'starlight' },
    }),
    cue({
      kind: 'image',
      title: '主视觉 · 谢幕',
      group: '05 谢幕',
      assetKey: 'demo/main-03.jpg',
      pinned: true,
      hotkey: '4',
      note: '谢幕主视觉',
      options: { fit: 'contain', transition: 'fade' },
    }),
  ];

  return {
    id: uid('show'),
    title: '演示 · 2026 新年晚会',
    cues,
    updatedAt: Date.now(),
    source: '内置演示节目单',
  };
}

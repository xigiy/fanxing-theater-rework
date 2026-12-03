import type { Cue, ScenePreset } from '../shared/types';
import { KIND_META } from '../shared/types';
import { SCENE_PRESETS, escapeHtml, formatTime, prettyTitle, sceneLabel } from '../shared/media';
import type { AppState } from './state';

function assetOf(state: AppState, cue?: Cue | null) {
  return cue?.assetKey ? state.assets.get(cue.assetKey) : undefined;
}

function cueDuration(state: AppState, cue: Cue): string {
  const asset = assetOf(state, cue);
  if (asset?.duration) return formatTime(asset.duration);
  return '';
}

function thumbStyle(state: AppState, cue: Cue): string {
  const asset = assetOf(state, cue);
  if (asset?.thumb) return `background-image:url('${asset.thumb}')`;
  return '';
}

function artClass(cue: Cue): string {
  if (cue.kind === 'scene') return `preset-${cue.options?.scene ?? 'aurora'}`;
  return `art-${cue.kind}`;
}

function modeChip(state: AppState): string {
  const callouts: string[] = [];
  if (state.blackout) callouts.push('<span class="mode-chip danger">黑屏中</span>');
  if (state.subtitle.visible && state.subtitle.text) callouts.push('<span class="mode-chip">字幕上屏</span>');
  if (state.liveOffProgram) callouts.push('<span class="mode-chip amber">插播中</span>');
  return callouts.join('');
}

export function cueListHtml(state: AppState): string {
  const cues = state.show.cues;
  if (!cues.length) {
    return `
      <div class="empty-state">
        <div class="empty-art"><span>CUE</span><i></i></div>
        <h3>把一整个节目文件夹交给舞台</h3>
        <p>素材会缓存在本机浏览器中，之后刷新无需再次选择文件夹。支持图片、视频、音频、HTML 与外链。</p>
        <ol class="empty-steps">
          <li><b>01</b> 点击「导入文件夹」，或直接把文件夹拖进来</li>
          <li><b>02</b> 每个子文件夹自动归为一组节目</li>
          <li><b>03</b> 可选放入 <code>show.json</code> 自定义顺序、标题与快捷键</li>
        </ol>
        <div class="empty-actions">
          <button class="btn primary" data-act="import">导入文件夹</button>
          <button class="btn ghost" data-act="demo">先看演示</button>
        </div>
      </div>`;
  }

  let html = '';
  let lastGroup = '';
  cues.forEach((cue, i) => {
    const meta = KIND_META[cue.kind];
    const group = cue.group || '未分组';
    if (group !== lastGroup) {
      lastGroup = group;
      html += `<div class="group-head"><span>${escapeHtml(group)}</span><i></i></div>`;
    }
    const live = cue.id === state.liveId;
    const cursor = cue.id === state.cursorId;
    const asset = assetOf(state, cue);
    const duration = cueDuration(state, cue);
    const thumb = asset?.thumb
      ? `<span class="cue-thumb-img" style="background-image:url('${asset.thumb}')"></span>`
      : `<span class="cue-thumb-glyph" style="color:${meta.color}">${meta.icon}</span>`;
    html += `
      <div class="cue-row${live ? ' is-live' : ''}${cursor ? ' is-cursor' : ''}${cue.pinned ? ' is-pinned' : ''}"
           data-act="select" data-id="${cue.id}">
        <span class="cue-edge" style="background:${meta.color}"></span>
        <button class="cue-drag" data-act="drag" aria-label="拖动排序" title="拖动排序">⠿</button>
        <span class="cue-no">${String(i + 1).padStart(3, '0')}</span>
        <span class="cue-thumb ${asset?.thumb ? 'has-img' : `glyph-${cue.kind}`}" style="${thumbStyle(state, cue)}">${thumb}</span>
        <span class="cue-main">
          <span class="cue-title">${escapeHtml(cue.title || prettyTitle(asset?.name ?? '未命名'))}</span>
          <span class="cue-sub">${escapeHtml(group)} · ${meta.label}${duration ? ` · ${duration}` : ''}${cue.note ? ` · ${escapeHtml(cue.note)}` : ''}</span>
        </span>
        <span class="cue-side">
          ${live ? '<span class="live-tag"><i></i>ON AIR</span>' : ''}
          ${cue.hotkey ? `<span class="hk-badge">${escapeHtml(cue.hotkey)}</span>` : ''}
          <button class="row-btn pin${cue.pinned ? ' on' : ''}" data-act="pin" data-id="${cue.id}" title="${cue.pinned ? '移出快捷宫格' : '加入快捷宫格'}" aria-label="快捷素材">★</button>
          <button class="row-btn del" data-act="delete" data-id="${cue.id}" title="删除此环节" aria-label="删除">×</button>
        </span>
        ${
          state.sortMode
            ? `<span class="sort-btns">
                 <button class="row-btn" data-act="move-up" data-id="${cue.id}" title="上移">↑</button>
                 <button class="row-btn" data-act="move-down" data-id="${cue.id}" title="下移">↓</button>
               </span>`
            : ''
        }
      </div>`;
  });
  return html;
}

export function nextCardHtml(state: AppState): string {
  const cue = state.show.cues.find((c) => c.id === state.cursorId) ?? null;
  if (!cue) {
    const done = state.show.cues.length > 0;
    return `
      <div class="next-empty">
        <div class="next-empty-art"><span>${done ? 'END' : 'NEXT'}</span></div>
        <div class="next-empty-body">
          <span class="eyebrow">${done ? 'END OF SHOW / 节目结束' : 'NEXT / 待选环节'}</span>
          <h2>${done ? '已到最后一条' : '选择下一环节'}</h2>
          <p>${done ? '可以在节目单中重新选择，或插入临时环节。' : '点击节目单中的任意一条，这里会显示它的预览与信息。'}</p>
          <div class="next-empty-actions">
            <button class="btn ghost" data-act="insert">插入临时环节</button>
          </div>
        </div>
      </div>`;
  }

  const index = state.show.cues.findIndex((c) => c.id === cue.id);
  const meta = KIND_META[cue.kind];
  const asset = assetOf(state, cue);
  const isLive = cue.id === state.liveId;
  const thumb = asset?.thumb;
  const delivery = cue.kind === 'scene'
    ? `场景预设 · ${sceneLabel(cue.options?.scene)}`
    : cue.kind === 'web'
      ? '外部网页嵌入'
      : cue.kind === 'html'
        ? 'HTML 页面'
        : cue.kind === 'text'
          ? '全屏文字卡'
          : cue.kind === 'intermission'
            ? '中场休息 · 随机中场音乐'
            : `${meta.label}素材${asset?.width ? ` · ${asset.width}×${asset.height}` : ''}`;
  const note = cue.note
    || (cue.kind === 'text' ? (cue.text ?? '').slice(0, 90) : '')
    || (cue.kind === 'web' ? cue.url ?? '' : '')
    || (cue.kind === 'scene' ? SCENE_PRESETS.find((s) => s.id === cue.options?.scene)?.hint ?? '' : '')
    || '准备好后按空格 / 下一条上屏';

  const art = thumb
    ? `<div class="next-art-img" style="background-image:url('${thumb}')"></div>`
    : `<div class="next-art-fallback ${artClass(cue)}"><span class="next-glyph">${meta.icon}</span><span class="next-art-kind">${meta.label}</span></div>`;

  return `
    <div class="next-inner">
      <div class="next-media">
        ${art}
        <div class="next-media-shade"></div>
        <span class="next-badge">${isLive ? 'ON AIR' : 'NEXT'}</span>
        <span class="next-index">${String(index + 1).padStart(3, '0')}</span>
        <span class="next-kind" style="color:${meta.color}">${meta.label}</span>
      </div>
      <div class="next-body">
        <div class="next-kicker">
          <span class="eyebrow">CUE ${String(index + 1).padStart(3, '0')} · ${escapeHtml(cue.group || '未分组')}</span>
          ${isLive ? '<span class="mode-chip danger">正在上屏</span>' : ''}
        </div>
        <h2 class="next-title">${escapeHtml(cue.title || '未命名环节')}</h2>
        <p class="next-note">${escapeHtml(note)}</p>
        <div class="next-tags">
          <span class="tag">${escapeHtml(delivery)}</span>
          <span class="tag">${cue.options?.fit === 'cover' ? '裁切填充' : '完整显示'}</span>
          ${cue.options?.loop ? '<span class="tag">循环</span>' : ''}
          ${cue.hotkey ? `<span class="tag amber">快捷 ${escapeHtml(cue.hotkey)}</span>` : ''}
        </div>
        <div class="next-actions">
          <button class="btn primary" data-act="take">立即上屏 <kbd>SPACE</kbd></button>
          <button class="btn ghost" data-act="pin" data-id="${cue.id}">${cue.pinned ? '移出快捷' : '加入快捷'}</button>
        </div>
      </div>
      <div class="card-sheen"></div>
    </div>`;
}

export function quickGridHtml(state: AppState): string {
  const pinned = state.show.cues
    .filter((c) => c.pinned)
    .sort((a, b) => (Number(a.hotkey) || 99) - (Number(b.hotkey) || 99));

  if (!pinned.length) {
    return `<div class="quick-empty">
      <span class="quick-empty-mark">★</span>
      <p>点亮节目单中的星标，把常用素材放进快捷宫格。</p>
      <span class="tiny">支持 1–9 数字键直接触发，适合互动、返场与临时救场。</span>
    </div>`;
  }

  return pinned
    .slice(0, 12)
    .map((cue) => {
      const meta = KIND_META[cue.kind];
      const asset = assetOf(state, cue);
      const thumb = asset?.thumb;
      const live = cue.id === state.liveId;
      return `
        <button class="quick-tile${live ? ' is-live' : ''}" data-act="quick" data-id="${cue.id}" title="${escapeHtml(cue.title)}">
          <span class="qt-art ${thumb ? 'has-img' : artClass(cue)}" style="${thumb ? `background-image:url('${thumb}')` : ''}">
            ${thumb ? '' : `<span class="qt-glyph" style="color:${meta.color}">${meta.icon}</span>`}
            <span class="qt-num">${cue.hotkey ? escapeHtml(cue.hotkey) : '·'}</span>
          </span>
          <span class="qt-title">${escapeHtml(cue.title)}</span>
          <span class="qt-kind" style="color:${meta.color}">${meta.label}</span>
        </button>`;
    })
    .join('');
}

export function onAirHtml(state: AppState): string {
  const cue = state.show.cues.find((c) => c.id === state.liveId) ?? null;
  const chips = modeChip(state);
  if (!cue) {
    return `
      <div class="onair-inner standby">
        <div class="onair-flag idle"><i></i>STANDBY</div>
        <div class="onair-info">
          <span class="onair-title">等待上屏</span>
          <span class="onair-meta">选中节目单中的环节，按空格或点击「下一条」</span>
        </div>
        <div class="onair-side">
          <span class="onair-state">READY</span>
          ${chips}
        </div>
      </div>`;
  }
  const meta = KIND_META[cue.kind];
  const index = state.show.cues.findIndex((c) => c.id === cue.id);
  const asset = assetOf(state, cue);
  const thumb = asset?.thumb;
  const time = state.status?.time ?? 0;
  const duration = state.status?.duration ?? 0;
  return `
    <div class="onair-inner live">
      <div class="onair-flag"><i></i>ON AIR</div>
      <div class="onair-thumb ${thumb ? 'has-img' : artClass(cue)}" style="${thumb ? `background-image:url('${thumb}')` : ''}">
        ${thumb ? '' : `<span style="color:${meta.color}">${meta.icon}</span>`}
      </div>
      <div class="onair-info">
        <span class="onair-title">${escapeHtml(cue.title)}</span>
        <span class="onair-meta">CUE ${String(index + 1).padStart(3, '0')} · ${meta.label} · ${state.playing ? '播放中' : '已暂停'}${duration ? ` · ${formatTime(time)} / ${formatTime(duration)}` : ''}</span>
      </div>
      <div class="onair-side">
        <span class="onair-state">${state.playing ? 'PLAYING' : 'PAUSED'}</span>
        ${state.status ? `<span class="onair-fps">${state.status.fps || 0} FPS · ${rendererName(state.status.renderer)}</span>` : ''}
        ${state.liveOffProgram ? '<button class="btn tiny amber" data-act="return-program">归位</button>' : ''}
        ${chips}
      </div>
    </div>`;
}

export function scenePickerHtml(state: AppState): string {
  return SCENE_PRESETS.map(
    (s) => `
      <button class="scene-chip ${state.settings.stageScene === s.id ? 'active' : ''}" data-act="scene" data-scene="${s.id}" title="${s.hint}">
        <span class="scene-swatch preset-${s.id}"></span>
        <span class="scene-name">${s.label}</span>
      </button>`,
  ).join('');
}

export function rendererName(kind: string): string {
  if (kind === 'babylon') return 'Babylon';
  if (kind === 'three') return 'Three';
  return 'CSS';
}

export function stageKindLabel(state: AppState): string {
  if (state.outputRenderer) return rendererName(state.outputRenderer);
  return state.settings.renderer === 'auto' ? '自动' : rendererName(state.settings.renderer);
}

import type { App } from './app';
import type { AssetMeta, Cue, CueKind, ScenePreset } from '../shared/types';
import { KIND_META } from '../shared/types';
import { SCENE_PRESETS, escapeHtml, formatBytes, formatTime, kindFromUrl, prettyTitle, uid } from '../shared/media';
import { el, openModal, toast } from './ui';

function tag(text: string, color?: string): HTMLSpanElement {
  const node = el('span', 'tag');
  node.textContent = text;
  if (color) {
    node.style.color = color;
    node.style.borderColor = `${color}44`;
  }
  return node;
}

/* ---------------- 插入环节 ---------------- */

type InsertTab = 'assets' | 'url' | 'scene' | 'text' | 'html';

interface InsertState {
  tab: InsertTab;
  assetKey: string | null;
  scene: ScenePreset;
  search: string;
}

export function openInsertDialog(app: App): void {
  const state: InsertState = { tab: 'assets', assetKey: null, scene: 'aurora', search: '' };

  const body = el('div', 'insert-dialog');
  const tabs = el('div', 'dialog-tabs');
  const pane = el('div', 'dialog-pane');
  const footer = el('div', 'modal-actions insert-actions');

  const tabDefs: { id: InsertTab; label: string }[] = [
    { id: 'assets', label: '素材库' },
    { id: 'url', label: '外链' },
    { id: 'scene', label: '3D 场景' },
    { id: 'text', label: '文字' },
    { id: 'html', label: 'HTML' },
  ];

  const tabButtons = new Map<InsertTab, HTMLButtonElement>();
  for (const def of tabDefs) {
    const btn = el('button', 'dialog-tab', def.label);
    btn.type = 'button';
    btn.dataset.tab = def.id;
    btn.addEventListener('click', () => {
      state.tab = def.id;
      paintTabs();
      paintPane();
    });
    tabs.appendChild(btn);
    tabButtons.set(def.id, btn);
  }

  const paintTabs = () => {
    tabButtons.forEach((btn, id) => btn.classList.toggle('active', id === state.tab));
  };

  const assetListEl = el('div', 'asset-pick-list');
  const searchInput = el('input', 'text-input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索素材名称…';
  searchInput.addEventListener('input', () => {
    state.search = searchInput.value.trim().toLowerCase();
    paintAssetList();
  });

  let urlInput: HTMLInputElement | null = null;
  let urlTitle: HTMLInputElement | null = null;
  let urlKind: HTMLSelectElement | null = null;
  let textArea: HTMLTextAreaElement | null = null;
  let textTitle: HTMLInputElement | null = null;
  let htmlArea: HTMLTextAreaElement | null = null;
  let htmlTitle: HTMLInputElement | null = null;

  const paintAssetList = () => {
    const assets = Array.from(app.state.assets.values()).filter((a) => {
      if (!state.search) return true;
      return a.name.toLowerCase().includes(state.search) || a.path.toLowerCase().includes(state.search);
    });
    if (!assets.length) {
      assetListEl.innerHTML =
        '<div class="asset-empty">暂无素材，先导入文件夹或载入演示节目单。</div>';
      return;
    }
    const used = new Set(app.state.show.cues.map((c) => c.assetKey).filter(Boolean));
    assetListEl.innerHTML = assets
      .map((a) => {
        const meta = KIND_META[a.kind as CueKind] ?? KIND_META.image;
        const thumb = a.thumb
          ? `<span class="asset-thumb" style="background-image:url('${a.thumb}')"></span>`
          : `<span class="asset-thumb glyph" style="color:${meta.color}">${meta.icon}</span>`;
        return `<button type="button" class="asset-item${state.assetKey === a.key ? ' selected' : ''}" data-key="${escapeHtml(a.key)}">
          ${thumb}
          <span class="asset-info">
            <span class="asset-name">${escapeHtml(prettyTitle(a.name))}</span>
            <span class="asset-meta">${meta.label} · ${formatBytes(a.size)}${a.duration ? ` · ${formatTime(a.duration)}` : ''}${used.has(a.key) ? ' · 已在节目单' : ''}</span>
          </span>
          <span class="asset-check">${state.assetKey === a.key ? '✓' : ''}</span>
        </button>`;
      })
      .join('');
    assetListEl.querySelectorAll<HTMLElement>('.asset-item').forEach((item) => {
      item.addEventListener('click', () => {
        state.assetKey = item.dataset.key ?? null;
        paintAssetList();
      });
      item.addEventListener('dblclick', () => confirmInsert(true));
    });
  };

  const paintPane = () => {
    if (pane.contains(searchInput)) searchInput.remove();
    if (pane.contains(assetListEl)) assetListEl.remove();
    pane.innerHTML = '';
    switch (state.tab) {
      case 'assets': {
        pane.append(searchInput, assetListEl);
        paintAssetList();
        break;
      }
      case 'url': {
        urlInput = el('input', 'text-input');
        urlInput.type = 'url';
        urlInput.placeholder = 'https://example.com/visual.mp4';
        urlTitle = el('input', 'text-input');
        urlTitle.placeholder = '环节标题（可选）';
        urlKind = el('select', 'text-input');
        const opts: { value: string; label: string }[] = [
          { value: '', label: '自动识别类型' },
          { value: 'web', label: '网页 / 外链页面' },
          { value: 'image', label: '图片链接' },
          { value: 'video', label: '视频链接' },
          { value: 'audio', label: '音频链接' },
        ];
        for (const o of opts) {
          const option = el('option', '', o.label);
          option.value = o.value;
          urlKind.appendChild(option);
        }
        const hint = el('p', 'tiny muted', '部分网站禁止被嵌入（X-Frame-Options / CSP），上屏后若空白请改用图片或 3D 场景。');
        pane.append(field('外链地址', urlInput), field('显示标题', urlTitle), field('类型', urlKind), hint);
        break;
      }
      case 'scene': {
        const grid = el('div', 'scene-grid');
        for (const s of SCENE_PRESETS) {
          const btn = el('button', `scene-option${state.scene === s.id ? ' active' : ''}`);
          btn.type = 'button';
          const sw = el('span', `scene-option-swatch preset-${s.id}`);
          const info = el('span', 'scene-option-info');
          info.append(el('b', '', s.label), el('small', '', s.hint));
          btn.append(sw, info);
          btn.addEventListener('click', () => {
            state.scene = s.id;
            grid.querySelectorAll('.scene-option').forEach((n) => n.classList.remove('active'));
            btn.classList.add('active');
          });
          grid.appendChild(btn);
        }
        pane.append(el('p', 'tiny muted', '场景会驱动大屏的 3D 装饰背景，不占用素材缓存。'), grid);
        break;
      }
      case 'text': {
        textTitle = el('input', 'text-input');
        textTitle.placeholder = '环节标题（可选）';
        textArea = el('textarea', 'text-input textarea');
        textArea.rows = 6;
        textArea.placeholder = '输入上屏文字，支持换行…';
        pane.append(field('标题', textTitle), field('文字内容', textArea));
        break;
      }
      case 'html': {
        htmlTitle = el('input', 'text-input');
        htmlTitle.placeholder = '环节标题（可选）';
        htmlArea = el('textarea', 'text-input textarea code');
        htmlArea.rows = 9;
        htmlArea.placeholder = '<!doctype html> … 可直接粘贴单文件 HTML';
        pane.append(
          field('标题', htmlTitle),
          field('HTML 代码', htmlArea),
          el('p', 'tiny muted', '内联 HTML 会以 iframe 隔离渲染；相对路径资源不可用，建议内联样式与脚本。'),
        );
        break;
      }
    }
  };

  const liveInput = el('input');
  liveInput.type = 'checkbox';
  liveInput.id = 'insert-live';
  const liveLabel = el('label', 'check-line');
  liveLabel.htmlFor = 'insert-live';
  liveLabel.append(liveInput, document.createTextNode('插入后立即上屏'));

  const positionNote = el('span', 'tiny muted', '插入位置：当前上屏环节之后（无则追加到末尾）');

  const cancel = el('button', 'btn ghost', '取消');
  cancel.type = 'button';
  const confirm = el('button', 'btn primary', '插入');
  confirm.type = 'button';

  footer.append(positionNote, liveLabel, cancel, confirm);

  const buildCue = (): Cue | null => {
    if (state.tab === 'assets') {
      if (!state.assetKey) {
        toast('先选择一个素材', 'warn', 1800);
        return null;
      }
      const asset = app.state.assets.get(state.assetKey);
      if (!asset) return null;
      const kind = asset.kind as CueKind;
      return {
        id: uid(),
        kind,
        title: prettyTitle(asset.name),
        assetKey: asset.key,
        group: '临时插入',
        options: {
          fit: 'contain',
          transition: 'fade',
          loop: kind === 'audio' ? true : undefined,
        },
      };
    }
    if (state.tab === 'url') {
      const url = urlInput?.value.trim() ?? '';
      if (!url) {
        toast('请输入外链地址', 'warn', 1800);
        return null;
      }
      const override = urlKind?.value as CueKind | '' | undefined;
      const kind = override || kindFromUrl(url);
      return {
        id: uid(),
        kind,
        title: urlTitle?.value.trim() || url,
        url,
        group: '临时插入',
        options: { fit: 'contain', transition: 'fade' },
      };
    }
    if (state.tab === 'scene') {
      const preset = SCENE_PRESETS.find((s) => s.id === state.scene);
      return {
        id: uid(),
        kind: 'scene',
        title: `场景 · ${preset?.label ?? state.scene}`,
        group: '临时插入',
        options: { scene: state.scene, transition: 'fade' },
      };
    }
    if (state.tab === 'text') {
      const text = textArea?.value.trim() ?? '';
      if (!text) {
        toast('请输入文字内容', 'warn', 1800);
        return null;
      }
      return {
        id: uid(),
        kind: 'text',
        title: textTitle?.value.trim() || text.slice(0, 18),
        text,
        group: '临时插入',
        options: { transition: 'fade' },
      };
    }
    const html = htmlArea?.value.trim() ?? '';
    if (!html) {
      toast('请粘贴 HTML 代码', 'warn', 1800);
      return null;
    }
    return {
      id: uid(),
      kind: 'html',
      title: htmlTitle?.value.trim() || 'HTML 页面',
      html,
      group: '临时插入',
      options: { transition: 'fade' },
    };
  };

  let handle: { close: () => void } | null = null;
  const confirmInsert = (autoLive = liveInput.checked) => {
    const cue = buildCue();
    if (!cue) return;
    app.insertCue(cue, autoLive);
    handle?.close();
  };

  const modal = openModal({
    kicker: 'INSERT / 临场插播',
    title: '插入一个环节',
    body,
    footer,
    size: 'lg',
    onClose: () => {
      /* noop */
    },
  });
  handle = modal;

  cancel.addEventListener('click', () => modal.close());
  confirm.addEventListener('click', () => confirmInsert());

  body.append(tabs, pane);
  paintTabs();
  paintPane();
  pane.querySelector<HTMLElement>('input, textarea')?.focus();
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrap = el('label', 'field');
  wrap.append(el('span', 'field-label', label), control);
  return wrap;
}

/* ---------------- 设置 ---------------- */

function segmented<T extends string>(
  options: { value: T; label: string; hint?: string }[],
  current: T,
  onPick: (v: T) => void,
): HTMLElement {
  const wrap = el('div', 'segmented');
  for (const o of options) {
    const btn = el('button', `seg-btn${o.value === current ? ' active' : ''}`, o.label);
    btn.type = 'button';
    btn.title = o.hint ?? '';
    btn.addEventListener('click', () => {
      wrap.querySelectorAll('.seg-btn').forEach((n) => n.classList.remove('active'));
      btn.classList.add('active');
      onPick(o.value);
    });
    wrap.appendChild(btn);
  }
  return wrap;
}

export function openSettingsDialog(app: App): void {
  const body = el('div', 'settings-dialog');

  const renderRow = () => {
    const row = el('section', 'setting-row');
    const info = el('div', 'setting-info');
    info.append(el('b', '', '3D 渲染器'), el('p', '', '大屏装饰舞台的渲染引擎。Babylon 默认，失败自动回退 Three。'));
    const seg = segmented(
      [
        { value: 'auto', label: '自动', hint: '优先 Babylon，失败回退 Three' },
        { value: 'babylon', label: 'Babylon', hint: '首选引擎，功能完整' },
        { value: 'three', label: 'Three', hint: '轻量基底选项' },
      ],
      app.state.settings.renderer,
      (v) => {
        app.updateSettings({ renderer: v });
        toast('渲染器已切换，大屏会自动重建舞台', 'info', 2200);
      },
    );
    row.append(info, seg);
    return row;
  };

  const qualityRow = () => {
    const row = el('section', 'setting-row');
    const info = el('div', 'setting-info');
    info.append(
      el('b', '', '画质策略'),
      el('p', '', '保分辨率，只调整着色器复杂度与帧率：低端设备优先流畅，高端设备全效果。'),
    );
    const seg = segmented(
      [
        { value: 'auto', label: '自动', hint: '根据 GPU 与核心数判断' },
        { value: 'high', label: '高画质', hint: '全效果 60fps' },
        { value: 'balanced', label: '均衡', hint: '中等效果 60fps' },
        { value: 'saver', label: '省电', hint: '轻量效果 30fps' },
      ],
      app.state.settings.quality,
      (v) => app.updateSettings({ quality: v }),
    );
    row.append(info, seg);
    return row;
  };

  const pauseRow = () => {
    const row = el('label', 'setting-row compact');
    const info = el('div', 'setting-info');
    info.append(el('b', '', '黑屏时暂停 3D 渲染'), el('p', '', '黑场时停止 GPU 渲染，降低整场功耗。'));
    const input = el('input');
    input.type = 'checkbox';
    input.checked = app.state.settings.pauseOnBlackout;
    input.addEventListener('change', () => app.updateSettings({ pauseOnBlackout: input.checked }));
    row.append(info, input);
    return row;
  };

  const storageRow = el('section', 'setting-row storage-row');
  const storageInfo = el('div', 'setting-info');
  const storageLine = el('p', '', '读取中…');
  storageInfo.append(el('b', '', '本机存储'), storageLine);
  const storageActions = el('div', 'storage-actions');
  const persistBtn = el('button', 'btn ghost tiny', '申请持久存储');
  const clearBtn = el('button', 'btn danger tiny', '清空本机缓存');
  storageActions.append(persistBtn, clearBtn);
  storageRow.append(storageInfo, storageActions);

  const refreshStorage = async () => {
    const { usage, quota, persisted } = await (
      await import('./import')
    ).storageSummary();
    storageLine.textContent = `已用 ${formatBytes(usage)} / 可用约 ${formatBytes(quota)} · ${persisted ? '持久存储已开启' : '持久存储未开启'}`;
  };
  void refreshStorage();

  persistBtn.addEventListener('click', () => void app.requestPersist().then(refreshStorage));
  clearBtn.addEventListener('click', () => {
    void app.clearCache().then(() => {
      refreshStorage();
      modal.close();
    });
  });

  body.append(renderRow(), qualityRow(), pauseRow(), storageRow);

  body.append(
    el(
      'p',
      'tiny muted settings-note',
      '建议使用 Chrome / Edge。静态网页模式下，首次导入文件夹后素材会写入 IndexedDB；换浏览器或清理站点数据需要重新导入。',
    ),
  );

  const done = el('button', 'btn primary', '完成');
  done.type = 'button';
  const footer = el('div', 'modal-actions');
  footer.appendChild(done);

  const modal = openModal({
    kicker: 'SETTINGS / 设置',
    title: '渲染 · 画质 · 存储',
    body,
    footer,
    size: 'md',
  });
  done.addEventListener('click', () => modal.close());
}

/* ---------------- 帮助 ---------------- */

export function openHelpDialog(_app: App): void {
  const body = el('div', 'help-dialog');
  body.innerHTML = `
    <section class="help-section">
      <h4>三步开始</h4>
      <ol class="help-steps">
        <li>点击右上角 <b>打开大屏 ↗</b>，把新窗口拖到第二块屏幕，双击画面或按 <kbd>F</kbd> 全屏。</li>
        <li>点击 <b>导入文件夹</b>（或把文件夹直接拖进来）。素材会缓存到本机，刷新后无需重新选择。</li>
        <li>用 <kbd>空格</kbd> / <kbd>→</kbd> 逐条上屏；选中任意环节可预览，星标加入快捷宫格，<kbd>1</kbd>–<kbd>9</kbd> 直接触发。</li>
      </ol>
    </section>

    <section class="help-section">
      <h4>进度与断点</h4>
      <p>运输栏右侧是可拖动的进度条，拖动即可定位，大屏会立即跟随。控制台会自动缓存当前上屏环节与播放位置，刷新或重开浏览器后可接着播。</p>
    </section>

    <section class="help-section">
      <h4>3D 舞台与前景</h4>
      <p>大屏背景是可切换的 3D 装饰舞台。侧栏开启「3D 前景遮挡」后，每个主题会显示不同的静态前景剪影（冰峰 / 沙丘 / 岩山 / 舞台台口 / 缓丘 / 晴日山峦），让主卡片夹在前后景之间（默认关闭）。</p>
      <p>特殊主题「晴日山脉」会按节目单进度变化：前 1/3 日出、中间 1/3 日落、最后 1/3 夜色。</p>
    </section>

    <section class="help-section">
      <h4>大屏悬浮控制台</h4>
      <p>在大屏窗口右上角点击「控制台」（或按 <kbd>C</kbd>），会在画面上浮出一个内嵌控制台的窗口；拖动标题栏移动、右下角缩放，位置会自动记住。</p>
      <p>它和控制台共享本机缓存与实时状态，适合单屏演出时直接在大屏上操作节目。关闭后再次打开会保留现场状态。</p>
    </section>

    <section class="help-section">
      <h4>文件夹约定</h4>
      <p>按子文件夹自动分组，文件名自动生成标题；可在根目录放一个 <code>show.json</code> 精细控制顺序与信息。</p>
      <pre class="code-block">2026-新年晚会/
├─ 01_开场/
│  ├─ 01_主视觉.jpg
│  └─ 02_开场视频.mp4
├─ 02_节目/
│  └─ 星火.mp4
├─ 03_互动/
│  └─ 大屏互动.html
├─ 中场音乐/         ← 不进节目单，节目播完后随机播放
│  ├─ 中场漫步.mp3
│  └─ 中场微光.mp3
└─ show.json        ← 可选</pre>
      <pre class="code-block">{
  "title": "2026 新年晚会",
  "cues": [
    { "scene": "aurora", "title": "开场 · 极光" },
    { "file": "01_开场/01_主视觉.jpg", "title": "主视觉", "hotkey": "1", "pinned": true },
    { "file": "01_开场/02_开场视频.mp4", "fit": "cover", "loop": false },
    { "file": "02_节目/星火.mp4", "note": "开场舞" },
    { "url": "https://example.com/live", "title": "互动上墙" },
    { "text": "请欣赏\\n开场舞蹈《星火》" },
    { "html": "&lt;h1&gt;内联页面&lt;/h1&gt;" }
  ]
}</pre>
      <p class="tiny muted">支持字段：file / url / scene / text / html、title、note、group、hotkey（1–9）、pinned、fit（contain / cover）、loop、volume、transition（fade / cut / zoom）。</p>
    </section>

    <section class="help-section">
      <h4>过场屏与中场音乐</h4>
      <p>导入文件夹中任意层级的 <code>中场音乐</code> 子文件夹会被当作中场曲库，不会出现在节目单里。除开场外，某个视频 / 音频节目自然播完时，大屏会显示过场屏，并从曲库随机播放一首；直到你上屏下一节目，过场屏消失、中场音乐停止。</p>
    </section>

    <section class="help-section">
      <h4>快捷键</h4>
      <div class="shortcut-grid">
        <span><kbd>空格</kbd> / <kbd>→</kbd> 下一条</span>
        <span><kbd>←</kbd> 上一条</span>
        <span><kbd>P</kbd> 播放 / 暂停</span>
        <span><kbd>B</kbd> 黑屏</span>
        <span><kbd>R</kbd> 重播当前</span>
        <span><kbd>1</kbd>–<kbd>9</kbd> 快捷素材</span>
        <span><kbd>I</kbd> 插入环节</span>
        <span><kbd>?</kbd> 帮助</span>
        <span><kbd>Ctrl/⌘ + Enter</kbd> 字幕上屏</span>
        <span><kbd>F</kbd> 大屏全屏</span>
      </div>
    </section>

    <section class="help-section">
      <h4>现场提示</h4>
      <ul class="help-list">
        <li>大屏窗口打开后请先点一下画面，浏览器才允许自动播放视频与声音。</li>
        <li>外链网页可能被目标站点禁止嵌入而显示空白，建议提前测试；图片 / 视频 / 本地 HTML 最稳。</li>
        <li>控制台与输出窗口通过同源 BroadcastChannel 通信，两个窗口必须属于同一浏览器、同一站点。</li>
        <li>部署到 GitHub Pages 后路径基于相对地址，可直接把构建产物 <code>dist/</code> 发布。</li>
      </ul>
    </section>
  `;

  const footer = el('div', 'modal-actions');
  const close = el('button', 'btn primary', '知道了');
  close.type = 'button';
  footer.appendChild(close);

  const modal = openModal({
    kicker: 'HELP / 使用说明',
    title: '梵星剧场-重置版',
    body,
    footer,
    size: 'lg',
  });
  close.addEventListener('click', () => modal.close());
}

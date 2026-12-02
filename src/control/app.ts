import type {
  AssetMeta,
  BusMessage,
  Cue,
  CueKind,
  FloatFrameState,
  LiveState,
  OutputStatus,
  ScenePreset,
  Settings,
} from '../shared/types';
import { KIND_META } from '../shared/types';
import { getBus } from '../shared/bus';
import { KV_KEYS, idb } from '../shared/idb';
import {
  clamp,
  formatBytes,
  formatTime,
  kindFromUrl,
  prettyTitle,
  sceneLabel,
  uid,
} from '../shared/media';
import { initialState, type AppState } from './state';
import {
  cueListHtml,
  nextCardHtml,
  onAirHtml,
  quickGridHtml,
  rendererName,
  scenePickerHtml,
  stageKindLabel,
} from './view';
import { folderFromDrop, importFolder, pickFolder, storageSummary, type ImportProgress, type PickedFolder } from './import';
import { buildDemoShow } from './demo';
import { bindRangeFill, confirmDialog, progressOverlay, toast } from './ui';
import { openHelpDialog, openInsertDialog, openSettingsDialog } from './dialogs';

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

export class App {
  state: AppState = initialState();

  private bus = getBus();
  private outputWin: Window | null = null;
  private saveTimer = 0;
  private settingsTimer = 0;
  private lastScrollCursor: string | null = null;
  private lastStatusPaint = 0;
  private float: FloatFrameState = {
    url: '',
    visible: false,
    onStage: false,
    x: 29,
    y: 11,
    w: 42,
    h: 48,
  };
  private floatSaveTimer = 0;

  private dom = {
    app: $('#app') as HTMLDivElement,
    showTitle: $('#show-title') as HTMLHeadingElement,
    cueCount: $('#cue-count') as HTMLElement,
    cueList: $('#cue-list') as HTMLDivElement,
    nextCard: $('#next-card') as HTMLDivElement,
    onAir: $('#on-air') as HTMLDivElement,
    quickGrid: $('#quick-grid') as HTMLDivElement,
    scenePicker: $('#scene-picker') as HTMLDivElement,
    subtitleInput: $('#subtitle-input') as HTMLTextAreaElement,
    subtitleState: $('#subtitle-state') as HTMLElement,
    volume: $('#volume') as HTMLInputElement,
    volumeVal: $('#volume-val') as HTMLElement,
    tcTime: $('#tc-time') as HTMLElement,
    tcDur: $('#tc-dur') as HTMLElement,
    playLabel: $('#play-label') as HTMLElement,
    btnPlay: $('#btn-play') as HTMLButtonElement,
    btnBlackout: $('#btn-blackout') as HTMLButtonElement,
    btnSort: $('#btn-sort') as HTMLButtonElement,
    storageChip: $('#storage-chip') as HTMLDivElement,
    storageText: $('#storage-text') as HTMLElement,
    outputChip: $('#output-chip') as HTMLDivElement,
    outputText: $('#output-text') as HTMLElement,
    stageKind: $('#stage-kind') as HTMLElement,
    floatWindow: $('#float-window') as HTMLDivElement,
    floatHead: $('#fw-head') as HTMLDivElement,
    floatUrl: $('#fw-url') as HTMLInputElement,
    floatFrame: $('#fw-frame') as HTMLIFrameElement,
    floatEmpty: $('#fw-empty') as HTMLDivElement,
    floatDot: $('#fw-dot') as HTMLSpanElement,
    floatStageBtn: $('#fw-stage') as HTMLButtonElement,
    floatReload: $('#fw-reload') as HTMLButtonElement,
    floatClose: $('#fw-close') as HTMLButtonElement,
    floatResize: $('#fw-resize') as HTMLDivElement,
  };

  async init(): Promise<void> {
    await this.load();
    this.bind();
    this.bindFloat();
    this.applyFloat();
    this.renderAll(true);
    this.dom.volume.value = String(Math.round(this.state.settings.volume * 100));
    this.dom.volumeVal.textContent = String(Math.round(this.state.settings.volume * 100));
    bindRangeFill(this.dom.volume);
    this.updateStorage();
    window.setInterval(() => void this.updateStorage(), 30_000);
    window.setInterval(() => this.pollOutput(), 1500);
    window.setTimeout(() => this.bus.send({ t: 'sync-request' }), 400);
  }

  /* ---------------- 载入 / 持久化 ---------------- */

  private async load(): Promise<void> {
    try {
      const storedSettings = await idb.get<Settings>(KV_KEYS.settings);
      if (storedSettings) this.state.settings = { ...this.state.settings, ...storedSettings };
    } catch (err) {
      console.warn('[load] settings', err);
    }
    try {
      const show = await idb.get<import('../shared/types').Show>(KV_KEYS.show);
      if (show) {
        this.state.show = show;
        this.state.cursorId = show.cues[0]?.id ?? null;
      }
    } catch (err) {
      console.warn('[load] show', err);
    }
    await this.reloadAssets();
    try {
      const storedFloat = await idb.get<FloatFrameState>(KV_KEYS.floatFrame);
      if (storedFloat && typeof storedFloat.url === 'string') {
        this.float = { ...this.float, ...storedFloat };
      }
    } catch (err) {
      console.warn('[load] float frame', err);
    }
  }

  private async reloadAssets(): Promise<void> {
    try {
      const list = await idb.allAssets();
      this.state.assets = new Map(list.map((a) => [a.key, a]));
    } catch (err) {
      console.warn('[load] assets', err);
      this.state.assets = new Map();
    }
  }

  private saveShow(): void {
    this.state.show.updatedAt = Date.now();
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      void idb.set(KV_KEYS.show, this.state.show);
    }, 200);
  }

  private saveSettings(): void {
    window.clearTimeout(this.settingsTimer);
    this.settingsTimer = window.setTimeout(() => {
      void idb.set(KV_KEYS.settings, this.state.settings);
    }, 200);
  }

  /* ---------------- 渲染 ---------------- */

  renderAll(scroll = false): void {
    const prevScroll = this.dom.cueList.scrollTop;
    this.dom.cueCount.textContent = String(this.state.show.cues.length);
    if (document.activeElement !== this.dom.showTitle) {
      this.dom.showTitle.textContent = this.state.show.title || '未命名演出';
    }
    this.dom.cueList.innerHTML = cueListHtml(this.state);
    this.dom.nextCard.innerHTML = nextCardHtml(this.state);
    this.dom.quickGrid.innerHTML = quickGridHtml(this.state);
    this.dom.onAir.innerHTML = onAirHtml(this.state);
    this.dom.scenePicker.innerHTML = scenePickerHtml(this.state);
    this.dom.cueList.scrollTop = prevScroll;

    this.renderTransport();
    this.renderChrome();

    if (scroll && this.state.cursorId && this.state.cursorId !== this.lastScrollCursor) {
      this.lastScrollCursor = this.state.cursorId;
      const row = this.dom.cueList.querySelector<HTMLElement>(`.cue-row[data-id="${this.state.cursorId}"]`);
      row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  private renderTransport(): void {
    this.dom.btnBlackout.classList.toggle('active', this.state.blackout);
    this.dom.btnSort.classList.toggle('active', this.state.sortMode);
    const live = this.liveCue();
    this.dom.playLabel.textContent = live ? (this.state.playing ? '暂停' : '播放') : '播放';
    this.dom.btnPlay.classList.toggle('active', !!live && this.state.playing);
    this.dom.subtitleState.textContent = this.state.subtitle.visible && this.state.subtitle.text ? '已上屏' : '未上屏';
    this.dom.subtitleState.classList.toggle('on', this.state.subtitle.visible && !!this.state.subtitle.text);
    this.dom.stageKind.textContent = stageKindLabel(this.state);
    this.paintTimecode();
  }

  private renderChrome(): void {
    this.dom.outputChip.dataset.state = this.state.outputOpen ? 'on' : 'off';
    this.dom.outputText.textContent = this.state.outputOpen
      ? `大屏已连接${this.state.outputRenderer ? ` · ${rendererName(this.state.outputRenderer)}` : ''}`
      : '大屏未连接';

    const { usage, persisted } = this.state.storage;
    this.dom.storageText.textContent = usage ? `本地缓存 ${formatBytes(usage)}` : '本地缓存 —';
    this.dom.storageChip.title = `${persisted ? '已申请持久存储' : '未申请持久存储'} · 点击设置查看`;
  }

  private paintTimecode(): void {
    const status = this.state.status;
    const live = this.liveCue();
    const duration = status?.duration ?? 0;
    this.dom.tcTime.textContent = formatTime(status?.time ?? 0);
    this.dom.tcDur.textContent = duration ? formatTime(duration) : '00:00';
    if (!live) {
      this.dom.tcTime.textContent = '00:00';
      this.dom.tcDur.textContent = '00:00';
    }
  }

  private paintStatus(): void {
    const now = performance.now();
    if (now - this.lastStatusPaint < 250) return;
    this.lastStatusPaint = now;
    this.paintTimecode();
    const live = this.liveCue();
    if (!live) return;
    const meta = this.dom.onAir.querySelector<HTMLElement>('.onair-meta');
    if (meta) {
      const index = this.state.show.cues.findIndex((c) => c.id === live.id);
      const duration = this.state.status?.duration ?? 0;
      const time = this.state.status?.time ?? 0;
      const base = `CUE ${String(index + 1).padStart(3, '0')} · ${KIND_META[live.kind].label} · ${this.state.playing ? '播放中' : '已暂停'}`;
      meta.textContent = duration ? `${base} · ${formatTime(time)} / ${formatTime(duration)}` : base;
    }
    const fps = this.dom.onAir.querySelector<HTMLElement>('.onair-fps');
    if (fps && this.state.status) {
      fps.textContent = `${this.state.status.fps || 0} FPS · ${rendererName(this.state.status.renderer)}`;
    }
  }

  /* ---------------- 节目 / 播控 ---------------- */

  liveCue(): Cue | null {
    return this.state.show.cues.find((c) => c.id === this.state.liveId) ?? null;
  }

  cursorCue(): Cue | null {
    return this.state.show.cues.find((c) => c.id === this.state.cursorId) ?? null;
  }

  private nextCueAfter(id: string | null): Cue | null {
    const cues = this.state.show.cues;
    if (!id) return cues[0] ?? null;
    const i = cues.findIndex((c) => c.id === id);
    return i >= 0 ? cues[i + 1] ?? null : null;
  }

  private liveState(): LiveState {
    const cue = this.liveCue();
    const index = cue ? this.state.show.cues.findIndex((c) => c.id === cue.id) : -1;
    return {
      cue,
      cueIndex: index,
      total: this.state.show.cues.length,
      playing: this.state.playing,
      volume: this.state.settings.volume,
      blackout: this.state.blackout,
      subtitle: { ...this.state.subtitle },
      showTitle: this.state.show.title,
      transition: cue?.options?.transition ?? 'fade',
      offProgram: this.state.liveOffProgram,
    };
  }

  pushLive(): void {
    this.bus.send({ t: 'live', live: this.liveState() });
  }

  private sendSettings(): void {
    this.bus.send({ t: 'settings', settings: { ...this.state.settings }, showTitle: this.state.show.title });
  }

  selectCue(id: string | null): void {
    this.state.cursorId = id;
    this.renderAll(true);
  }

  goCue(id: string, program = true): void {
    const cues = this.state.show.cues;
    const cue = cues.find((c) => c.id === id);
    if (!cue) return;
    const index = cues.findIndex((c) => c.id === id);
    this.state.liveId = id;
    this.state.liveOffProgram = !program;
    if (program) {
      this.state.programId = id;
      this.state.cursorId = cues[index + 1]?.id ?? null;
    }
    this.state.playing = true;
    this.state.blackout = false;
    this.state.status = {
      playing: true,
      time: 0,
      duration: 0,
      fps: this.state.status?.fps ?? 0,
      renderer: this.state.status?.renderer ?? 'none',
    };
    this.renderAll(true);
    this.pushLive();
  }

  next(): void {
    if (!this.state.show.cues.length) {
      toast('节目单为空，请先导入素材或载入演示', 'warn');
      return;
    }
    const target = this.cursorCue() ?? this.nextCueAfter(this.state.programId ?? this.state.liveId);
    if (!target) {
      toast('已经是最后一条了', 'info');
      return;
    }
    this.goCue(target.id, true);
  }

  prev(): void {
    const baseId = this.state.programId ?? this.state.liveId;
    if (!baseId) {
      toast('还没有上屏过任何环节', 'info');
      return;
    }
    const cues = this.state.show.cues;
    const i = cues.findIndex((c) => c.id === baseId);
    if (i <= 0) {
      toast('已经是第一条了', 'info');
      return;
    }
    this.goCue(cues[i - 1].id, true);
  }

  replay(): void {
    if (!this.state.liveId) {
      const target = this.cursorCue() ?? this.state.show.cues[0];
      if (target) this.goCue(target.id, true);
      return;
    }
    this.state.playing = true;
    this.bus.send({ t: 'transport', action: 'replay' });
    this.renderTransport();
    this.pushLive();
  }

  togglePlay(): void {
    if (!this.state.liveId) {
      const target = this.cursorCue() ?? this.state.show.cues[0];
      if (target) this.goCue(target.id, true);
      else toast('节目单为空', 'warn');
      return;
    }
    this.state.playing = !this.state.playing;
    this.renderTransport();
    this.pushLive();
  }

  toggleBlackout(): void {
    this.state.blackout = !this.state.blackout;
    this.renderTransport();
    this.renderAll();
    this.pushLive();
    toast(this.state.blackout ? '已黑屏 · 按 B 恢复' : '已恢复画面', this.state.blackout ? 'warn' : 'ok', 1800);
  }

  setVolume(value: number): void {
    this.state.settings.volume = clamp(value, 0, 1);
    this.dom.volumeVal.textContent = String(Math.round(this.state.settings.volume * 100));
    this.bus.send({ t: 'volume', value: this.state.settings.volume });
    this.saveSettings();
  }

  setSubtitle(text: string, visible: boolean): void {
    this.state.subtitle = { text, visible };
    this.dom.subtitleInput.value = text;
    this.renderTransport();
    this.pushLive();
  }

  setScene(preset: ScenePreset): void {
    this.state.settings.stageScene = preset;
    this.state.show.updatedAt = Date.now();
    this.bus.send({ t: 'scene', preset });
    this.saveSettings();
    this.renderAll();
    toast(`3D 舞台已切换：${sceneLabel(preset)}`, 'info', 1600);
  }

  togglePin(id: string): void {
    const cue = this.state.show.cues.find((c) => c.id === id);
    if (!cue) return;
    if (cue.pinned) {
      cue.pinned = false;
      cue.hotkey = undefined;
    } else {
      cue.pinned = true;
      cue.hotkey = this.freeHotkey();
    }
    this.saveShow();
    this.renderAll();
  }

  private freeHotkey(): string | undefined {
    const used = new Set(this.state.show.cues.filter((c) => c.pinned && c.hotkey).map((c) => c.hotkey));
    for (let i = 1; i <= 9; i++) if (!used.has(String(i))) return String(i);
    return undefined;
  }

  async deleteCue(id: string): Promise<void> {
    const cue = this.state.show.cues.find((c) => c.id === id);
    if (!cue) return;
    const ok = await confirmDialog(`删除「${cue.title}」？素材文件不会从缓存中删除。`, {
      title: '删除环节',
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    const cues = this.state.show.cues;
    const index = cues.findIndex((c) => c.id === id);
    cues.splice(index, 1);
    if (this.state.liveId === id) {
      this.state.liveId = null;
      this.state.liveOffProgram = false;
      this.state.playing = false;
    }
    if (this.state.programId === id) this.state.programId = null;
    if (this.state.cursorId === id) this.state.cursorId = cues[index]?.id ?? cues[index - 1]?.id ?? null;
    this.saveShow();
    this.renderAll(true);
    this.pushLive();
  }

  moveCue(dragId: string, targetId: string, before: boolean): void {
    if (dragId === targetId) return;
    const cues = this.state.show.cues;
    const from = cues.findIndex((c) => c.id === dragId);
    if (from < 0) return;
    const [cue] = cues.splice(from, 1);
    let to = cues.findIndex((c) => c.id === targetId);
    if (to < 0) to = cues.length;
    else if (!before) to += 1;
    cues.splice(to, 0, cue);
    this.saveShow();
    this.renderAll();
  }

  moveBy(id: string, dir: -1 | 1): void {
    const cues = this.state.show.cues;
    const i = cues.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= cues.length) return;
    const [cue] = cues.splice(i, 1);
    cues.splice(j, 0, cue);
    this.saveShow();
    this.renderAll();
  }

  insertCue(cue: Cue, live: boolean): void {
    const cues = this.state.show.cues;
    let position = cues.length;
    const anchor = this.state.liveId ?? this.state.programId;
    if (anchor) {
      const i = cues.findIndex((c) => c.id === anchor);
      if (i >= 0) position = i + 1;
    }
    cues.splice(position, 0, cue);
    this.state.cursorId = cue.id;
    this.saveShow();
    if (live) this.goCue(cue.id, true);
    else this.renderAll(true);
    toast(`已插入：${cue.title}`, 'ok', 1800);
  }

  quickPlay(id: string): void {
    this.goCue(id, false);
  }

  returnProgram(): void {
    const target = this.cursorCue() ?? (this.state.programId ? this.state.show.cues.find((c) => c.id === this.state.programId) : null);
    if (!target) {
      toast('没有可归位的节目单环节', 'info');
      return;
    }
    this.goCue(target.id, true);
  }

  private updateShowTitle(title: string): void {
    const next = title.trim() || '未命名演出';
    this.state.show.title = next;
    this.saveShow();
    this.pushLive();
    this.sendSettings();
    this.renderChrome();
  }

  /* ---------------- 导入 / 演示 / 缓存 ---------------- */

  async importFromFolder(): Promise<void> {
    if (this.state.busy) return;
    const picked = await pickFolder();
    if (!picked) return;
    await this.importPicked(picked);
  }

  async importPicked(picked: PickedFolder): Promise<void> {
    if (this.state.busy) return;
    if (this.state.show.cues.length) {
      const ok = await confirmDialog('重新导入会替换当前节目单，并清理不再使用的本地缓存。确定继续？', {
        title: '替换节目单',
        confirmText: '继续导入',
      });
      if (!ok) return;
    }
    this.state.busy = true;
    this.dom.app.classList.add('busy');
    const overlay = progressOverlay(`正在导入「${picked.folderName}」`);
    try {
      const result = await importFolder(picked, (p: ImportProgress) => {
        overlay.update({
          phase: p.phase,
          done: p.done,
          total: p.total,
          label: p.label,
        });
      });
      if (!result) {
        toast('没有找到支持的素材（图片 / 视频 / 音频 / HTML）', 'warn');
        return;
      }
      await this.applyShow(result.show);
      void this.updateStorage();
      toast(`导入完成：${result.files} 个素材 · ${formatBytes(result.bytes)}`, 'ok', 4200);
      if (result.warnings.length) {
        console.warn('[import] warnings', result.warnings);
        toast(`有 ${result.warnings.length} 条提示，查看控制台获取详情`, 'warn', 4200);
      }
    } catch (err) {
      console.error(err);
      toast(`导入失败：${err instanceof Error ? err.message : '未知错误'}`, 'error', 5000);
    } finally {
      overlay.close();
      this.state.busy = false;
      this.dom.app.classList.remove('busy');
    }
  }

  async loadDemo(): Promise<void> {
    if (this.state.busy) return;
    if (this.state.show.cues.length) {
      const ok = await confirmDialog('演示节目单会替换当前节目单，并清理本机素材缓存。确定继续？', {
        title: '载入演示',
        confirmText: '载入演示',
      });
      if (!ok) return;
    }
    this.state.busy = true;
    this.dom.app.classList.add('busy');
    try {
      const show = await buildDemoShow();
      await this.applyShow(show);
      void this.updateStorage();
      toast('演示节目单已载入：试试空格、1–4 快捷键与 3D 场景', 'ok', 4600);
    } catch (err) {
      console.error(err);
      toast('演示节目单生成失败', 'error');
    } finally {
      this.state.busy = false;
      this.dom.app.classList.remove('busy');
    }
  }

  private async applyShow(show: import('../shared/types').Show): Promise<void> {
    this.state.show = show;
    this.state.cursorId = show.cues[0]?.id ?? null;
    this.state.programId = null;
    this.state.liveId = null;
    this.state.liveOffProgram = false;
    this.state.playing = false;
    this.state.blackout = false;
    this.state.subtitle = { text: '', visible: false };
    this.state.status = null;
    this.dom.subtitleInput.value = '';
    await this.reloadAssets();
    await idb.set(KV_KEYS.show, show);
    // 请求持久化存储，减少浏览器清理缓存的概率
    void idb.persist();
    this.pushLive();
    this.renderAll(true);
  }

  async updateStorage(): Promise<void> {
    try {
      const summary = await storageSummary();
      this.state.storage = summary;
      this.renderChrome();
    } catch (err) {
      console.warn('[storage]', err);
    }
  }

  async clearCache(): Promise<void> {
    const ok = await confirmDialog('将清空本机缓存的素材与节目单。此操作不可撤销，已导入的文件不会从磁盘删除。', {
      title: '清空本机缓存',
      confirmText: '清空缓存',
      danger: true,
    });
    if (!ok) return;
    await idb.clearAssets();
    await idb.del(KV_KEYS.show);
    this.state.show = {
      id: 'show-empty',
      title: '未命名演出',
      cues: [],
      updatedAt: Date.now(),
    };
    this.state.assets = new Map();
    this.state.cursorId = null;
    this.state.programId = null;
    this.state.liveId = null;
    this.state.liveOffProgram = false;
    this.state.playing = false;
    this.state.blackout = false;
    this.state.subtitle = { text: '', visible: false };
    this.state.status = null;
    this.dom.subtitleInput.value = '';
    this.pushLive();
    this.renderAll();
    await this.updateStorage();
    toast('本机缓存已清空', 'ok');
  }

  async requestPersist(): Promise<void> {
    const ok = await idb.persist();
    await this.updateStorage();
    toast(ok ? '已获得持久存储许可' : '浏览器未授予持久存储（素材仍会缓存，但可能被清理）', ok ? 'ok' : 'warn', 4200);
  }

  updateSettings(patch: Partial<Settings>): void {
    this.state.settings = { ...this.state.settings, ...patch };
    this.saveSettings();
    this.sendSettings();
    this.renderAll();
  }

  /* ---------------- 大屏窗口 ---------------- */

  openOutput(): void {
    const w = window.open('./output.html', 'stage-output', 'popup=yes,width=1480,height=840');
    if (!w) {
      toast('浏览器拦截了弹窗，请允许弹窗后重试', 'error', 5000);
      return;
    }
    this.outputWin = w;
    toast('大屏窗口已打开：拖到第二块屏幕，双击画面或按 F 全屏', 'info', 5600);
    window.setTimeout(() => this.bus.send({ t: 'sync-request' }), 600);
    window.setTimeout(() => this.bus.send({ t: 'sync-request' }), 1800);
  }

  private pollOutput(): void {
    if (this.outputWin && this.outputWin.closed) {
      this.outputWin = null;
      if (this.state.outputOpen) {
        this.state.outputOpen = false;
        this.state.outputRenderer = '';
        this.renderChrome();
      }
    }
  }

  openInsert(): void {
    openInsertDialog(this);
  }

  openSettings(): void {
    openSettingsDialog(this);
  }

  openHelp(): void {
    openHelpDialog(this);
  }

  private handleBus(msg: BusMessage): void {
    switch (msg.t) {
      case 'output-hello':
        if (!this.state.outputOpen) {
          this.state.outputOpen = true;
          this.renderChrome();
          toast('大屏已连接', 'ok', 2000);
        }
        this.sendSettings();
        this.pushLive();
        this.sendFloat();
        break;
      case 'output-ready':
        this.state.outputOpen = true;
        this.state.outputRenderer = msg.renderer;
        this.renderChrome();
        break;
      case 'status':
        this.applyStatus(msg.status);
        break;
      case 'ping':
        this.bus.send({ t: 'pong', at: msg.at });
        break;
      default:
        break;
    }
  }

  private applyStatus(status: OutputStatus): void {
    this.state.status = status;
    if (status.renderer && status.renderer !== 'none') this.state.outputRenderer = status.renderer;
    this.paintStatus();
    this.renderChrome();
  }

  /* ---------------- 悬浮控制页 ---------------- */

  private saveFloat(): void {
    window.clearTimeout(this.floatSaveTimer);
    this.floatSaveTimer = window.setTimeout(() => {
      void idb.set(KV_KEYS.floatFrame, this.float);
    }, 200);
  }

  private sendFloat(): void {
    this.bus.send({ t: 'float', state: this.float.url ? { ...this.float } : null });
  }

  private applyFloatGeometryOnly(): void {
    const f = this.float;
    const win = this.dom.floatWindow;
    win.style.left = `${f.x}%`;
    win.style.top = `${f.y}%`;
    win.style.width = `${f.w}%`;
    win.style.height = `${f.h}%`;
  }

  private paintFloatChrome(): void {
    const on = this.float.onStage;
    this.dom.floatStageBtn.classList.toggle('on', on);
    this.dom.floatStageBtn.textContent = on ? '已上大屏' : '上大屏';
    this.dom.floatDot.dataset.state = on ? 'on' : 'off';
  }

  applyFloat(): void {
    const f = this.float;
    this.dom.floatWindow.hidden = !f.visible;
    this.dom.floatUrl.value = f.url;
    this.applyFloatGeometryOnly();
    if (f.visible && f.url) {
      if (this.dom.floatFrame.getAttribute('src') !== f.url) {
        this.dom.floatFrame.src = f.url;
      }
      this.dom.floatFrame.hidden = false;
      this.dom.floatEmpty.hidden = true;
    } else if (f.visible) {
      this.dom.floatFrame.hidden = true;
      this.dom.floatEmpty.hidden = false;
    }
    this.paintFloatChrome();
  }

  openFloat(): void {
    this.float.visible = true;
    this.applyFloat();
    this.saveFloat();
    if (this.float.url) this.sendFloat();
    else window.setTimeout(() => this.dom.floatUrl.focus(), 30);
  }

  closeFloat(): void {
    this.float.visible = false;
    this.float.onStage = false;
    this.dom.floatWindow.hidden = true;
    this.dom.floatFrame.src = 'about:blank';
    this.dom.floatFrame.hidden = true;
    this.dom.floatEmpty.hidden = false;
    this.paintFloatChrome();
    this.saveFloat();
    this.sendFloat();
  }

  loadFloatUrl(raw?: string): void {
    let url = (raw ?? this.dom.floatUrl.value).trim();
    if (!url) {
      toast('先输入一个网页地址', 'warn', 2000);
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      url = /^(localhost|127\.|0\.0\.0\.0)/i.test(url) ? `http://${url}` : `https://${url}`;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
    } catch {
      toast('地址格式不正确，需要 http(s) 网页地址', 'warn', 2600);
      return;
    }
    this.float.url = url;
    this.float.visible = true;
    this.dom.floatUrl.value = url;
    this.dom.floatFrame.src = url;
    this.dom.floatFrame.hidden = false;
    this.dom.floatEmpty.hidden = true;
    this.dom.floatWindow.hidden = false;
    this.applyFloatGeometryOnly();
    this.paintFloatChrome();
    this.saveFloat();
    if (this.float.onStage) this.sendFloat();
  }

  reloadFloat(): void {
    if (!this.float.url) {
      toast('还没有载入页面', 'warn', 1800);
      return;
    }
    const url = this.float.url;
    this.dom.floatFrame.src = 'about:blank';
    window.setTimeout(() => {
      this.dom.floatFrame.src = url;
    }, 60);
  }

  toggleFloatStage(): void {
    if (!this.float.url) {
      toast('先载入一个页面，再同步到大屏', 'warn', 2200);
      return;
    }
    this.float.onStage = !this.float.onStage;
    this.paintFloatChrome();
    this.saveFloat();
    this.sendFloat();
    toast(this.float.onStage ? '悬浮页已同步到大屏' : '悬浮页已从大屏移除', 'ok', 1800);
  }

  private bindFloat(): void {
    this.dom.floatUrl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.loadFloatUrl();
      }
    });
    this.dom.floatReload.addEventListener('click', () => this.reloadFloat());
    this.dom.floatStageBtn.addEventListener('click', () => this.toggleFloatStage());
    this.dom.floatClose.addEventListener('click', () => this.closeFloat());

    const startDrag = (e: PointerEvent, mode: 'move' | 'resize') => {
      if (!this.float.visible) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const start = { ...this.float };
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const minW = Math.max(22, (300 / vw) * 100);
      const minH = Math.max(16, (190 / vh) * 100);
      const frame = this.dom.floatFrame;
      const prevPE = frame.style.pointerEvents;
      frame.style.pointerEvents = 'none';
      this.dom.floatWindow.classList.add(mode === 'move' ? 'dragging' : 'resizing');
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

      const onMove = (ev: PointerEvent) => {
        const dx = ((ev.clientX - startX) / vw) * 100;
        const dy = ((ev.clientY - startY) / vh) * 100;
        if (mode === 'move') {
          this.float.x = clamp(start.x + dx, 0, 100 - start.w);
          this.float.y = clamp(start.y + dy, 0, 100 - start.h);
        } else {
          this.float.w = clamp(start.w + dx, minW, 100 - start.x);
          this.float.h = clamp(start.h + dy, minH, 100 - start.y);
        }
        this.applyFloatGeometryOnly();
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        frame.style.pointerEvents = prevPE;
        this.dom.floatWindow.classList.remove('dragging', 'resizing');
        this.saveFloat();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };

    this.dom.floatHead.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button, input')) return;
      startDrag(e, 'move');
    });
    this.dom.floatResize.addEventListener('pointerdown', (e) => startDrag(e, 'resize'));
  }

  /* ---------------- 事件绑定 ---------------- */

  private bind(): void {
    document.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!target) return;
      const act = target.dataset.act;
      const id = target.dataset.id;
      switch (act) {
        case 'select':
          if (id) this.selectCue(id);
          break;
        case 'take':
        case 'next':
          this.next();
          break;
        case 'prev':
          this.prev();
          break;
        case 'replay':
          this.replay();
          break;
        case 'play':
          this.togglePlay();
          break;
        case 'blackout':
          this.toggleBlackout();
          break;
        case 'pin':
          if (id) this.togglePin(id);
          break;
        case 'delete':
          if (id) void this.deleteCue(id);
          break;
        case 'move-up':
          if (id) this.moveBy(id, -1);
          break;
        case 'move-down':
          if (id) this.moveBy(id, 1);
          break;
        case 'quick':
          if (id) this.quickPlay(id);
          break;
        case 'return-program':
          this.returnProgram();
          break;
        case 'sort-mode':
          this.state.sortMode = !this.state.sortMode;
          this.renderAll();
          break;
        case 'subtitle-show': {
          const text = this.dom.subtitleInput.value.trim();
          if (!text) {
            toast('先输入字幕内容', 'warn', 2000);
            return;
          }
          this.setSubtitle(text, true);
          toast('字幕已上屏', 'ok', 1600);
          break;
        }
        case 'subtitle-hide':
          this.setSubtitle(this.dom.subtitleInput.value, false);
          break;
        case 'scene':
          if (target.dataset.scene) this.setScene(target.dataset.scene as ScenePreset);
          break;
        case 'import':
          void this.importFromFolder();
          break;
        case 'demo':
          void this.loadDemo();
          break;
        case 'open-output':
          this.openOutput();
          break;
        case 'insert':
          this.openInsert();
          break;
        case 'settings':
          this.openSettings();
          break;
        case 'help':
          this.openHelp();
          break;
        case 'float':
          this.openFloat();
          break;
        default:
          break;
      }
    });

    this.dom.volume.addEventListener('input', () => {
      const v = Number(this.dom.volume.value) / 100;
      this.setVolume(v);
    });

    this.dom.subtitleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        const text = this.dom.subtitleInput.value.trim();
        if (text) this.setSubtitle(text, true);
      }
    });

    this.dom.showTitle.addEventListener('blur', () => {
      this.updateShowTitle(this.dom.showTitle.textContent ?? '');
    });
    this.dom.showTitle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.dom.showTitle.blur();
      }
    });

    document.addEventListener('keydown', (e) => this.onKeydown(e));

    this.bindTilt();
    this.bindDrag();
    this.bindDrop();

    this.bus.on((msg) => this.handleBus(msg));
  }

  private onKeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    if (document.body.classList.contains('modal-open')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const target = e.target as HTMLElement;
    const tag = target.tagName;
    const typing =
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable;

    if (e.key === 'Escape') {
      if (this.state.sortMode) {
        this.state.sortMode = false;
        this.renderAll();
      }
      return;
    }
    if (typing) return;
    if (e.key === ' ' && target.closest('button')) return;

    switch (e.key) {
      case ' ':
      case 'ArrowRight':
      case 'PageDown':
        e.preventDefault();
        this.next();
        break;
      case 'ArrowLeft':
      case 'PageUp':
        e.preventDefault();
        this.prev();
        break;
      case 'b':
      case 'B':
        e.preventDefault();
        this.toggleBlackout();
        break;
      case 'p':
      case 'P':
        e.preventDefault();
        this.togglePlay();
        break;
      case 'r':
      case 'R':
        e.preventDefault();
        this.replay();
        break;
      case '?':
      case '/':
        e.preventDefault();
        this.openHelp();
        break;
      case 'i':
      case 'I':
        e.preventDefault();
        this.openInsert();
        break;
      default:
        if (/^[1-9]$/.test(e.key)) {
          const cue = this.state.show.cues.find((c) => c.pinned && c.hotkey === e.key);
          if (cue) {
            e.preventDefault();
            this.quickPlay(cue.id);
          }
        }
        break;
    }
  }

  private bindTilt(): void {
    const card = this.dom.nextCard;
    card.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const rect = card.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      card.style.setProperty('--rx', `${(-y * 4.5).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${(x * 6).toFixed(2)}deg`);
      card.style.setProperty('--mx', `${(x + 0.5) * 100}%`);
      card.style.setProperty('--my', `${(y + 0.5) * 100}%`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
    });
  }

  private bindDrag(): void {
    const list = this.dom.cueList;
    list.addEventListener('pointerdown', (e) => {
      const handle = (e.target as HTMLElement).closest<HTMLElement>('.cue-drag');
      if (!handle) return;
      const row = handle.closest<HTMLElement>('.cue-row');
      const dragId = row?.dataset.id;
      if (!row || !dragId) return;
      e.preventDefault();
      handle.setPointerCapture?.(e.pointerId);
      const startY = e.clientY;
      let active = false;
      let targetId: string | null = null;
      let before = true;
      let lastMarked: HTMLElement | null = null;

      const clearMarks = () => {
        list.querySelectorAll('.drop-before, .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
      };

      const onMove = (ev: PointerEvent) => {
        if (!active && Math.abs(ev.clientY - startY) < 5) return;
        if (!active) {
          active = true;
          row.classList.add('dragging');
        }
        // 自动滚动
        const rect = list.getBoundingClientRect();
        if (ev.clientY < rect.top + 40) list.scrollTop -= 12;
        else if (ev.clientY > rect.bottom - 40) list.scrollTop += 12;

        const rows = Array.from(list.querySelectorAll<HTMLElement>('.cue-row'));
        clearMarks();
        targetId = null;
        for (const r of rows) {
          if (r === row) continue;
          const rr = r.getBoundingClientRect();
          if (ev.clientY < rr.top + rr.height / 2) {
            targetId = r.dataset.id ?? null;
            before = true;
            r.classList.add('drop-before');
            lastMarked = r;
            break;
          }
          targetId = r.dataset.id ?? null;
          before = false;
          lastMarked = r;
        }
        if (lastMarked) lastMarked.classList.add(before ? 'drop-before' : 'drop-after');
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        row.classList.remove('dragging');
        clearMarks();
        if (active && targetId) this.moveCue(dragId, targetId, before);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  private bindDrop(): void {
    let depth = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      depth++;
      document.body.classList.add('dropping');
    });
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      depth = Math.max(0, depth - 1);
      if (depth === 0) document.body.classList.remove('dropping');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      document.body.classList.remove('dropping');
      const dt = e.dataTransfer;
      if (!dt) return;
      void (async () => {
        const picked = await folderFromDrop(dt);
        if (!picked) {
          toast('没有识别到可导入的文件', 'warn');
          return;
        }
        await this.importPicked(picked);
      })();
    });
  }
}

export function bootApp(): void {
  const app = new App();
  void app.init();
  (window as unknown as { __app?: App }).__app = app;
}

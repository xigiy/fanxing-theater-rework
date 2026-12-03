/** 共享类型：控制台与大屏两端共同使用 */

export type CueKind = 'image' | 'video' | 'audio' | 'html' | 'web' | 'scene' | 'text' | 'intermission';
export type ScenePreset = 'aurora' | 'nebula' | 'starlight' | 'spotlight' | 'minimal' | 'sunny';
export type Fit = 'contain' | 'cover';
export type Transition = 'fade' | 'cut' | 'zoom';
export type RendererKind = 'auto' | 'babylon' | 'three';
export type QualityPreset = 'auto' | 'high' | 'balanced' | 'saver';

export interface CueOptions {
  fit?: Fit;
  loop?: boolean;
  volume?: number;
  muted?: boolean;
  transition?: Transition;
  scene?: ScenePreset;
  /** 外链/网页是否允许整页交互 */
  transparent?: boolean;
}

export interface Cue {
  id: string;
  kind: CueKind;
  title: string;
  /** 本地素材在 IndexedDB 中的键（相对路径） */
  assetKey?: string;
  /** 外链地址 */
  url?: string;
  /** 纯文本内容（text 类型） */
  text?: string;
  /** 内联 HTML（html 类型，也可来自素材文件） */
  html?: string;
  group?: string;
  note?: string;
  /** 快捷宫格热键：1-9 */
  hotkey?: string;
  pinned?: boolean;
  options: CueOptions;
}

export interface Show {
  id: string;
  title: string;
  cues: Cue[];
  updatedAt: number;
  /** 导入来源描述 */
  source?: string;
}

export interface AssetMeta {
  key: string;
  path: string;
  name: string;
  kind: CueKind;
  mime: string;
  size: number;
  mtime: number;
  width?: number;
  height?: number;
  duration?: number;
  /** 小尺寸缩略图 dataURL */
  thumb?: string;
}

export interface Settings {
  renderer: RendererKind;
  quality: QualityPreset;
  volume: number;
  stageScene: ScenePreset;
  /** 大屏黑场时是否停渲染省电 */
  pauseOnBlackout: boolean;
  /** 3D 前景遮挡层，默认关闭 */
  foreground: boolean;
}

export interface SubtitleState {
  text: string;
  visible: boolean;
}

export interface LiveState {
  cue: Cue | null;
  /** 当前 cue 在原节目单中的序号（用于插播时展示），无则 -1 */
  cueIndex: number;
  /** 节目单总条数 */
  total: number;
  playing: boolean;
  volume: number;
  blackout: boolean;
  subtitle: SubtitleState;
  showTitle: string;
  transition: Transition;
  /** 通过快捷宫格/插播触发，节目单指针未推进 */
  offProgram?: boolean;
  /** 下一条节目标题，用于过场屏 */
  upNext?: string;
  /** 当前节目表（过场屏展示） */
  program?: { title: string; group?: string }[];
}

export interface OutputStatus {
  playing: boolean;
  time: number;
  duration: number;
  fps: number;
  renderer: 'babylon' | 'three' | 'none';
  error?: string;
}

export type BusMessage =
  | { t: 'output-hello'; winId: string }
  | { t: 'output-ready'; winId: string; renderer: string }
  | { t: 'output-gone'; winId: string }
  | { t: 'sync-request' }
  | { t: 'settings'; settings: Settings; showTitle: string }
  | { t: 'live'; live: LiveState }
  | { t: 'transport'; action: 'play' | 'pause' | 'toggle' | 'replay' | 'seek'; value?: number }
  | { t: 'volume'; value: number }
  | { t: 'blackout'; on: boolean }
  | { t: 'subtitle'; text: string; visible: boolean }
  | { t: 'scene'; preset: ScenePreset }
  | { t: 'seek'; time: number }
  | { t: 'intermission'; on: boolean }
  | { t: 'status'; status: OutputStatus }
  | { t: 'ping'; at: number }
  | { t: 'pong'; at: number };

export const DEFAULT_SETTINGS: Settings = {
  renderer: 'auto',
  quality: 'auto',
  volume: 0.9,
  stageScene: 'aurora',
  pauseOnBlackout: true,
  foreground: false,
};

/** 各类型在 UI 中的标识色 */
export const KIND_META: Record<CueKind, { label: string; color: string; icon: string }> = {
  image: { label: '图片', color: '#4be1b6', icon: '◫' },
  video: { label: '视频', color: '#f5a524', icon: '▶' },
  audio: { label: '音频', color: '#6aa9ff', icon: '♪' },
  html: { label: 'HTML', color: '#ff8a5c', icon: '</>' },
  web: { label: '外链', color: '#ff8a5c', icon: '⬈' },
  scene: { label: '场景', color: '#59d6ff', icon: '✧' },
  text: { label: '文字', color: '#c9c4d6', icon: 'T' },
  intermission: { label: '中场', color: '#8ea0ff', icon: 'M' },
};

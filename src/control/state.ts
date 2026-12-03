import type {
  AssetMeta,
  OutputStatus,
  Settings,
  Show,
  SubtitleState,
} from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';

export interface AppState {
  show: Show;
  settings: Settings;
  assets: Map<string, AssetMeta>;
  /** 当前选中/预告的 cue */
  cursorId: string | null;
  /** 最近一次通过节目单上屏的 cue */
  programId: string | null;
  liveId: string | null;
  /** 当前上屏内容是插播（未推进节目单） */
  liveOffProgram: boolean;
  playing: boolean;
  blackout: boolean;
  /** 手动开启的中场 */
  intermission: boolean;
  subtitle: SubtitleState;
  outputOpen: boolean;
  outputRenderer: string;
  status: OutputStatus | null;
  sortMode: boolean;
  busy: boolean;
  storage: { usage: number; quota: number; persisted: boolean };
}

export function emptyShow(): Show {
  return {
    id: 'show-empty',
    title: '未命名演出',
    cues: [],
    updatedAt: Date.now(),
  };
}

export function initialState(): AppState {
  return {
    show: emptyShow(),
    settings: { ...DEFAULT_SETTINGS },
    assets: new Map(),
    cursorId: null,
    programId: null,
    liveId: null,
    liveOffProgram: false,
    playing: false,
    blackout: false,
    intermission: false,
    subtitle: { text: '', visible: false },
    outputOpen: false,
    outputRenderer: '',
    status: null,
    sortMode: false,
    busy: false,
    storage: { usage: 0, quota: 0, persisted: false },
  };
}

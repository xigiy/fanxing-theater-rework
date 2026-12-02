import type { BusMessage } from './types';

/** 控制台 <-> 大屏窗口通信：BroadcastChannel，兼容回退 localStorage */
const CHANNEL = 'stage-cue-bus-v1';
const LS_KEY = '__stage_cue_bus__';

type Handler = (msg: BusMessage) => void;

export class Bus {
  private ch: BroadcastChannel | null = null;
  private handlers = new Set<Handler>();
  private lsHandler: ((e: StorageEvent) => void) | null = null;
  private closed = false;
  readonly selfId = Math.random().toString(36).slice(2, 10);

  constructor() {
    if (typeof BroadcastChannel === 'function') {
      this.ch = new BroadcastChannel(CHANNEL);
      this.ch.onmessage = (e) => this.emit(e.data as BusMessage);
    } else {
      this.lsHandler = (e) => {
        if (e.key !== LS_KEY || !e.newValue) return;
        try {
          const payload = JSON.parse(e.newValue) as { from: string; msg: BusMessage };
          if (payload.from === this.selfId) return;
          this.emit(payload.msg);
        } catch {
          /* ignore */
        }
      };
      window.addEventListener('storage', this.lsHandler);
    }
  }

  private emit(msg: BusMessage): void {
    if (this.closed) return;
    this.handlers.forEach((h) => {
      try {
        h(msg);
      } catch (err) {
        console.error('[bus] handler error', err);
      }
    });
  }

  on(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  send(msg: BusMessage): void {
    if (this.closed) return;
    if (this.ch) {
      this.ch.postMessage(msg);
    } else {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({ from: this.selfId, msg }));
      } catch {
        /* ignore */
      }
    }
  }

  close(): void {
    this.closed = true;
    this.ch?.close();
    if (this.lsHandler) window.removeEventListener('storage', this.lsHandler);
  }
}

let singleton: Bus | null = null;
export function getBus(): Bus {
  if (!singleton) singleton = new Bus();
  return singleton;
}

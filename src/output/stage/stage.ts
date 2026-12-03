import type { QualityPreset, RendererKind, ScenePreset } from '../../shared/types';

export interface ResolvedQuality {
  /** 0 省电 / 1 均衡 / 2 高画质（只减着色器复杂度与帧率，不降分辨率） */
  level: 0 | 1 | 2;
  fps: number;
  tier: 'low' | 'mid' | 'high';
}

export interface Stage {
  readonly kind: 'babylon' | 'three';
  setPreset(preset: ScenePreset): void;
  setQuality(q: ResolvedQuality): void;
  /** 特殊主题的时段进度：0 日出 → 0.5 日落 → 1 夜色 */
  setPhase(v: number): void;
  setIntensity(v: number): void;
  pulse(strength?: number): void;
  /** 暂停渲染（黑场 / 页面隐藏） */
  setPaused(paused: boolean): void;
  resize(): void;
  fps(): number;
  dispose(): void;
}

export interface StageCreateOptions {
  renderer: RendererKind;
  quality: QualityPreset;
  preset: ScenePreset;
  /** background 为背景舞台；foreground 为透明前景遮挡层 */
  variant?: 'background' | 'foreground';
}

let gpuName: string | null = null;

function readGpuName(): string {
  if (gpuName !== null) return gpuName;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      gpuName = '';
      return gpuName;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpuName = ext ? String(gl.getParameter((ext as { UNMASKED_RENDERER_WEBGL: number }).UNMASKED_RENDERER_WEBGL)) : '';
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
  } catch {
    gpuName = '';
  }
  return gpuName;
}

export function detectTier(): 'low' | 'mid' | 'high' {
  const gpu = readGpuName().toLowerCase();
  const cores = navigator.hardwareConcurrency || 4;
  if (/rtx|radeon rx|apple m[1-9]|gtx 1[6-9]|gtx 20|gtx 30|rtx|arc a/.test(gpu) || cores >= 16) return 'high';
  if (/intel.*(hd|uhd) graphics|mali-[gt][0-9]|adreno [3-5]|powervr/.test(gpu) || cores <= 4) return 'low';
  return 'mid';
}

export function resolveQuality(preset: QualityPreset): ResolvedQuality {
  const tier = detectTier();
  if (preset === 'high') return { level: 2, fps: 60, tier };
  if (preset === 'balanced') return { level: 1, fps: 60, tier };
  if (preset === 'saver') return { level: 0, fps: 30, tier };
  if (tier === 'high') return { level: 2, fps: 60, tier };
  if (tier === 'low') return { level: 0, fps: 30, tier };
  return { level: 1, fps: 60, tier };
}

export function presetIndex(preset: ScenePreset): number {
  return { aurora: 0, nebula: 1, starlight: 2, spotlight: 3, minimal: 4, sunny: 5 }[preset] ?? 0;
}

/** 创建 3D 舞台；Babylon 优先，失败自动回退 Three；均不可用则返回 null（CSS 渐变兜底） */
export async function createStage(
  canvas: HTMLCanvasElement,
  opts: StageCreateOptions,
): Promise<Stage | null> {
  const order: ('babylon' | 'three')[] =
    opts.renderer === 'three' ? ['three'] : opts.renderer === 'babylon' ? ['babylon', 'three'] : ['babylon', 'three'];

  for (const kind of order) {
    try {
      if (kind === 'babylon') {
        const mod = await import('./babylon-stage');
        return await mod.createBabylonStage(canvas, opts);
      }
      const mod = await import('./three-stage');
      return await mod.createThreeStage(canvas, opts);
    } catch (err) {
      console.warn(`[stage] ${kind} 初始化失败，尝试下一个渲染器`, err);
    }
  }
  return null;
}

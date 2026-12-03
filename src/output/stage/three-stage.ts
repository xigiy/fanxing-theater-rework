import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from 'three';

import { FOREGROUND_FRAGMENT, STAGE_FRAGMENT, STAGE_VERTEX_THREE } from './shader';
import { presetIndex, resolveQuality, type ResolvedQuality, type Stage, type StageCreateOptions } from './stage';

export async function createThreeStage(canvas: HTMLCanvasElement, opts: StageCreateOptions): Promise<Stage> {
  const isFg = opts.variant === 'foreground';
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: isFg,
    stencil: false,
    depth: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.setClearColor(isFg ? 0x000000 : 0x010204, isFg ? 0 : 1);
  renderer.outputColorSpace = 'srgb';

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const uniforms = {
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uPulse: { value: 0 },
    uIntensity: { value: 0.85 },
    uPreset: { value: presetIndex(opts.preset) },
    uQuality: { value: resolveQuality(opts.quality).level },
    uPhase: { value: 0 },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: STAGE_VERTEX_THREE,
    fragmentShader: isFg ? FOREGROUND_FRAGMENT : STAGE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    transparent: isFg,
  });

  const quad = new Mesh(new PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);

  let quality: ResolvedQuality = resolveQuality(opts.quality);
  let intensity = 0.85;
  let targetIntensity = 0.85;
  let pulseValue = 0;
  let paused = false;
  let disposed = false;
  let lastRender = 0;
  let frameCount = 0;
  let fpsValue = 0;
  let fpsAt = performance.now();
  const epoch = performance.now();

  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth || 1920;
    const h = canvas.clientHeight || window.innerHeight || 1080;
    renderer.setSize(w, h, false);
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    uniforms.uAspect.value = w / Math.max(1, h);
  };
  resize();

  const animate = (nowMs: number) => {
    if (disposed || paused) return;
    const interval = 1000 / quality.fps;
    if (nowMs - lastRender < interval - 0.5) return;
    lastRender = nowMs;

    const time = (nowMs - epoch) / 1000;
    intensity += (targetIntensity - intensity) * 0.06;
    pulseValue *= 0.94;
    if (pulseValue < 0.001) pulseValue = 0;

    uniforms.uTime.value = time;
    uniforms.uIntensity.value = intensity;
    uniforms.uPulse.value = pulseValue;

    resizeIfNeeded();
    renderer.render(scene, camera);

    frameCount++;
    if (nowMs - fpsAt >= 1000) {
      fpsValue = Math.round((frameCount * 1000) / (nowMs - fpsAt));
      frameCount = 0;
      fpsAt = nowMs;
    }
  };

  let lastW = 0;
  let lastH = 0;
  const resizeIfNeeded = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w !== lastW || h !== lastH) {
      lastW = w;
      lastH = h;
      resize();
    }
  };

  renderer.setAnimationLoop(animate);

  const onVisibility = () => {
    if (document.hidden) renderer.setAnimationLoop(null);
    else if (!paused) renderer.setAnimationLoop(animate);
  };
  document.addEventListener('visibilitychange', onVisibility);

  return {
    kind: 'three',
    setPreset(next) {
      uniforms.uPreset.value = presetIndex(next);
      pulseValue = Math.max(pulseValue, 0.55);
    },
    setQuality(next) {
      quality = next;
      uniforms.uQuality.value = next.level;
    },
    setPhase(v) {
      uniforms.uPhase.value = Math.min(1, Math.max(0, v));
    },
    setIntensity(v) {
      targetIntensity = Math.min(1, Math.max(0, v));
    },
    pulse(strength = 0.8) {
      pulseValue = Math.min(1.4, Math.max(pulseValue, strength));
    },
    setPaused(next) {
      paused = next;
      if (next) renderer.setAnimationLoop(null);
      else renderer.setAnimationLoop(animate);
    },
    resize,
    fps() {
      return fpsValue;
    },
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.setAnimationLoop(null);
      quad.geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}

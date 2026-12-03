import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';

import { FOREGROUND_FRAGMENT, STAGE_FRAGMENT, STAGE_VERTEX } from './shader';
import { presetIndex, resolveQuality, type ResolvedQuality, type Stage, type StageCreateOptions } from './stage';

function registerShaders(): void {
  if (!Effect.ShadersStore['stageCueVertexShader']) Effect.ShadersStore['stageCueVertexShader'] = STAGE_VERTEX;
  if (!Effect.ShadersStore['stageCueFragmentShader']) Effect.ShadersStore['stageCueFragmentShader'] = STAGE_FRAGMENT;
  if (!Effect.ShadersStore['stageCueFgFragmentShader']) Effect.ShadersStore['stageCueFgFragmentShader'] = FOREGROUND_FRAGMENT;
}

export async function createBabylonStage(canvas: HTMLCanvasElement, opts: StageCreateOptions): Promise<Stage> {
  registerShaders();
  const isFg = opts.variant === 'foreground';

  const engine = new Engine(
    canvas,
    false,
    {
      alpha: isFg,
      stencil: false,
      antialias: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      doNotHandleContextLost: true,
    },
    true,
  );

  const scene = new Scene(engine);
  scene.clearColor = isFg ? new Color4(0, 0, 0, 0) : new Color4(0.004, 0.006, 0.01, 1);
  scene.skipPointerMovePicking = true;
  scene.autoClear = true;

  const camera = new FreeCamera('stage-camera', new Vector3(0, 0, -1), scene);
  camera.setTarget(Vector3.Zero());
  scene.activeCamera = camera;

  const material = new ShaderMaterial(
    'stage-material',
    scene,
    { vertex: 'stageCue', fragment: isFg ? 'stageCueFg' : 'stageCue' },
    {
      attributes: ['position', 'uv'],
      uniforms: ['uTime', 'uAspect', 'uPulse', 'uIntensity', 'uPreset', 'uQuality', 'uPhase'],
    },
  );
  material.backFaceCulling = false;
  if (isFg) {
    material.alpha = 0.999;
    material.alphaMode = Engine.ALPHA_COMBINE;
  }

  const quad = CreatePlane('stage-quad', { size: 2 }, scene);
  quad.material = material;
  quad.alwaysSelectAsActiveMesh = true;
  quad.isPickable = false;

  let quality: ResolvedQuality = resolveQuality(opts.quality);
  let preset = presetIndex(opts.preset);
  let intensity = 0.85;
  let targetIntensity = 0.85;
  let pulseValue = 0;
  let paused = false;
  let running = false;
  let disposed = false;
  let lastFrame = 0;
  let lastRender = 0;
  let frameCount = 0;
  let fpsValue = 0;
  let fpsAt = performance.now();
  const epoch = performance.now();

  material.setFloat('uPreset', preset);
  material.setFloat('uQuality', quality.level);
  material.setFloat('uIntensity', intensity);
  material.setFloat('uPulse', 0);
  material.setFloat('uPhase', 0);

  const updateAspect = () => {
    const w = canvas.clientWidth || 1920;
    const h = canvas.clientHeight || 1080;
    material.setFloat('uAspect', w / Math.max(1, h));
  };
  updateAspect();

  const loop = () => {
    if (disposed || paused) return;
    const now = performance.now();
    const interval = 1000 / quality.fps;
    if (now - lastRender < interval - 0.5) return;
    lastFrame = now;
    lastRender = now;

    const time = (now - epoch) / 1000;
    intensity += (targetIntensity - intensity) * 0.06;
    pulseValue *= 0.94;
    if (pulseValue < 0.001) pulseValue = 0;

    updateAspect();
    material.setFloat('uTime', time);
    material.setFloat('uIntensity', intensity);
    material.setFloat('uPulse', pulseValue);

    scene.render();

    frameCount++;
    if (now - fpsAt >= 1000) {
      fpsValue = Math.round((frameCount * 1000) / (now - fpsAt));
      frameCount = 0;
      fpsAt = now;
    }
  };

  const start = () => {
    if (running || disposed) return;
    running = true;
    lastRender = 0;
    engine.runRenderLoop(loop);
  };
  const stop = () => {
    if (!running) return;
    running = false;
    engine.stopRenderLoop(loop);
  };

  const ro = new ResizeObserver(() => {
    if (disposed) return;
    engine.resize();
    updateAspect();
  });
  ro.observe(canvas);

  const onVisibility = () => {
    if (document.hidden) stop();
    else if (!paused) start();
  };
  document.addEventListener('visibilitychange', onVisibility);

  start();

  return {
    kind: 'babylon',
    setPreset(next) {
      preset = presetIndex(next);
      material.setFloat('uPreset', preset);
      pulseValue = Math.max(pulseValue, 0.55);
    },
    setQuality(next) {
      quality = next;
      material.setFloat('uQuality', quality.level);
    },
    setPhase(v) {
      material.setFloat('uPhase', Math.min(1, Math.max(0, v)));
    },
    setIntensity(v) {
      targetIntensity = Math.min(1, Math.max(0, v));
    },
    pulse(strength = 0.8) {
      pulseValue = Math.min(1.4, Math.max(pulseValue, strength));
    },
    setPaused(next) {
      paused = next;
      if (next) stop();
      else start();
    },
    resize() {
      engine.resize();
      updateAspect();
    },
    fps() {
      return fpsValue;
    },
    dispose() {
      disposed = true;
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
      scene.dispose();
      engine.dispose();
    },
  };
}

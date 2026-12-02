/** 控制台与大屏共用的 3D 装饰舞台着色器（全屏四边形，Babylon / Three 通用） */

/** Babylon 需要自行声明 attribute；Three 会自动注入内建 attribute，不能重复声明 */
export const STAGE_VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const STAGE_VERTEX_THREE = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const STAGE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform float uTime;
uniform float uAspect;
uniform float uPulse;
uniform float uIntensity;
uniform float uPreset;
uniform float uQuality;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, float oct) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= oct) break;
    v += a * vnoise(p);
    p = r * p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

float starLayer(vec2 p, float scale, float thresh, float t) {
  vec2 sp = p * scale;
  vec2 ip = floor(sp);
  vec2 fp = fract(sp) - 0.5;
  float h = hash21(ip);
  float star = step(thresh, h);
  vec2 center = (vec2(hash21(ip + 3.1), hash21(ip + 7.7)) - 0.5) * 0.7;
  float d = length(fp - center);
  float tw = 0.55 + 0.45 * sin(t * (0.8 + h * 2.0) + h * 40.0);
  return star * smoothstep(0.085, 0.0, d) * tw;
}

vec3 auroraScene(vec2 p, float t, float oct) {
  vec3 col = vec3(0.010, 0.018, 0.030);
  float n1 = fbm(p * 1.6 + vec2(t * 0.035, -t * 0.020), oct);
  float n2 = fbm(p * 2.3 + vec2(-t * 0.050, t * 0.030) + n1 * 1.6, oct);
  float band = smoothstep(0.55, 0.95, sin(p.x * 2.0 + n2 * 5.0 + t * 0.25 + p.y * 1.4) * 0.5 + 0.5);
  float mask = smoothstep(0.90, 0.10, abs(p.y - 0.02 + (n1 - 0.5) * 0.55));
  vec3 c1 = vec3(0.10, 0.95, 0.68);
  vec3 c2 = vec3(1.00, 0.58, 0.16);
  vec3 bandCol = mix(c1, c2, smoothstep(0.2, 0.9, 0.5 + 0.5 * sin(p.x * 1.3 + t * 0.08)));
  col += bandCol * band * mask * 0.55;
  col += vec3(0.15, 0.35, 0.55) * pow(n1, 2.0) * 0.22;
  col += vec3(0.55, 0.25, 0.10) * pow(max(0.0, 0.5 - p.y), 3.0) * 0.25;
  return col;
}

vec3 nebulaScene(vec2 p, float t, float oct) {
  vec3 col = vec3(0.012, 0.010, 0.020);
  vec2 q = p + vec2(
    fbm(p * 0.9 + t * 0.010, oct),
    fbm(p * 0.9 - t * 0.012 + 7.3, oct)
  ) * 0.8;
  float c = fbm(q * 1.7 + t * 0.010, oct);
  float d = fbm(q * 3.4 - t * 0.015 + 3.7, oct);
  vec3 rose = vec3(0.95, 0.35, 0.42);
  vec3 teal = vec3(0.10, 0.70, 0.75);
  vec3 gold = vec3(1.00, 0.65, 0.30);
  col += rose * smoothstep(0.55, 0.95, c) * 0.22;
  col += teal * smoothstep(0.50, 0.90, d) * 0.20;
  col += gold * pow(smoothstep(0.30, 0.90, c * d), 2.0) * 0.25;
  return col;
}

vec3 starScene(vec2 p, float t) {
  vec3 col = mix(vec3(0.006, 0.010, 0.022), vec3(0.012, 0.020, 0.045), vUv.y);
  float band = exp(-pow((p.x * 0.6 + p.y * 0.8 + 0.1) * 2.2, 2.0));
  col += vec3(0.10, 0.16, 0.30) * band * 0.25;
  col += band * 0.15 * fbm(p * 3.0 + t * 0.01, 3.0);
  float s = starLayer(p + 11.0, 14.0, 0.900, t)
          + starLayer(p, 26.0, 0.930, t * 1.3) * 0.7
          + starLayer(p, 7.0, 0.965, t * 0.7) * 1.3;
  col += vec3(0.85, 0.92, 1.0) * s;
  return col;
}

vec3 spotlightScene(vec2 p, float t) {
  vec3 col = vec3(0.008, 0.008, 0.012);
  vec2 o = p - vec2(0.0, 0.62);
  float r = length(o);
  float a = atan(o.x, -o.y);
  float beams = 0.0;
  beams += pow(max(0.0, cos(a * 3.0 + sin(t * 0.12) * 0.5)), 80.0);
  beams += pow(max(0.0, cos(a * 5.0 - t * 0.08 + 1.7)), 120.0) * 0.7;
  float fall = smoothstep(1.4, 0.05, r);
  col += vec3(1.0, 0.72, 0.36) * beams * fall * 0.35;
  col += vec3(0.90, 0.55, 0.22) * exp(-r * 2.6) * 0.18;
  float dust = starLayer(p + t * 0.01, 30.0, 0.94, t * 0.4) * 0.35;
  col += vec3(1.0, 0.85, 0.6) * dust * smoothstep(1.1, 0.0, r);
  return col;
}

vec3 minimalScene(vec2 p, float t) {
  vec3 col = mix(vec3(0.006, 0.008, 0.012), vec3(0.014, 0.018, 0.028), vUv.y);
  col += vec3(0.35, 0.22, 0.10) * exp(-pow((p.y + 0.5) * 2.2, 2.0)) * (0.18 + 0.05 * sin(t * 0.3));
  return col;
}

void main() {
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  float t = uTime;
  float oct = uQuality < 0.5 ? 2.0 : (uQuality < 1.5 ? 3.0 : 4.0);

  vec3 col;
  if (uPreset < 0.5) {
    col = auroraScene(p, t, oct);
  } else if (uPreset < 1.5) {
    col = nebulaScene(p, t, oct);
  } else if (uPreset < 2.5) {
    col = starScene(p, t);
  } else if (uPreset < 3.5) {
    col = spotlightScene(p, t);
  } else {
    col = minimalScene(p, t);
  }

  if (uPreset < 1.5) {
    col += vec3(0.6, 0.75, 0.9) * starLayer(p + 3.0, 22.0, 0.955, t * 0.5) * 0.35;
  }

  float pulseGlow = exp(-length(p) * 3.2) * uPulse;
  col += vec3(1.0, 0.75, 0.4) * pulseGlow * 0.8;

  float vig = smoothstep(1.35, 0.25, length(p * vec2(0.85, 1.0)));
  col *= mix(0.55, 1.0, vig);
  col *= mix(0.35, 1.0, uIntensity);

  float grain = hash21(uv * vec2(1920.0, 1080.0) + fract(t) * 97.0) - 0.5;
  col += grain * 0.025;

  col = pow(max(col, 0.0), vec3(0.92));
  col += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** 前景遮挡层：透明背景上的漂浮光斑与光带，叠在播放器 / 主内容之上 */
export const FOREGROUND_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform float uTime;
uniform float uAspect;
uniform float uPulse;
uniform float uIntensity;
uniform float uQuality;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec4 orb(vec2 p, vec2 c, float r, vec3 col, float t, float seed, float oct) {
  float d = length(p - c);
  float core = smoothstep(r, r * 0.12, d);
  float halo = smoothstep(r * 1.7, r * 0.35, d);
  float ang = atan(p.y - c.y, p.x - c.x);
  float wobble = 0.82 + 0.18 * sin(ang * 3.0 + t * 0.6 + seed * 6.283);
  float edges = 0.55 + 0.45 * smoothstep(0.02, 0.35, d / max(r, 0.001));
  float a = (core * 0.42 + halo * 0.16) * wobble * edges;
  if (oct < 1.5) a *= 0.85;
  return vec4(col, a);
}

void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float t = uTime;
  vec2 drift = vec2(sin(t * 0.16), cos(t * 0.13)) * 0.075;
  float halfW = max(uAspect * 0.5, 0.001);
  float oct = uQuality < 0.5 ? 2.0 : 3.0;

  vec4 a = orb(p, vec2(-halfW * 0.86, 0.26) + drift, 0.36, vec3(1.00, 0.62, 0.22), t, 0.10, oct);
  vec4 b = orb(p, vec2(halfW * 0.92, -0.22) + drift.yx * 0.8, 0.42, vec3(0.10, 0.85, 0.68), t, 0.42, oct);
  vec4 c = orb(p, vec2(halfW * 0.62, 0.38) - drift * 0.5, 0.24, vec3(0.55, 0.75, 1.00), t, 0.77, oct);
  vec4 d = orb(p, vec2(-halfW * 0.55, -0.40) - drift.yx * 0.6, 0.20, vec3(1.00, 0.82, 0.55), t, 0.91, oct);

  float alpha = a.a + b.a + c.a + d.a;
  vec3 rgb = a.rgb * a.a + b.rgb * b.a + c.rgb * c.a + d.rgb * d.a;
  rgb = alpha > 0.001 ? rgb / alpha : vec3(0.0);

  float streakX = p.x - p.y * 0.62 - 0.12;
  float streak = exp(-pow(streakX * 2.4, 2.0)) * 0.055;
  rgb += vec3(1.0, 0.82, 0.55) * streak;
  alpha += streak;

  float edge = max(abs(p.x) / halfW, abs(p.y) / 0.5);
  alpha *= mix(0.35, 1.0, smoothstep(0.12, 0.55, edge));
  alpha += exp(-length(p) * 3.0) * uPulse * 0.06;

  alpha = clamp(alpha, 0.0, 0.82) * (0.45 + 0.55 * uIntensity);
  rgb = clamp(rgb * (0.6 + 0.4 * uIntensity), 0.0, 1.0);

  gl_FragColor = vec4(rgb, alpha);
}
`;

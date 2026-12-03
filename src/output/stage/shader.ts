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
uniform float uPhase;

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

/* 晴日山脉：整场前 1/3 日出、中间 1/3 日落、后 1/3 夜色 */
float sunnyRidge(vec2 p, float seed, float scale) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * vnoise(p * scale + seed);
    p *= 2.1;
    amp *= 0.5;
  }
  return v;
}

vec3 sunnyScene(vec2 p, float t, float phase) {
  float uvY = vUv.y;
  float wNight = smoothstep(0.62, 0.82, phase);
  float wSunrise = 1.0 - smoothstep(0.28, 0.44, phase);
  float wSunset = clamp(1.0 - wNight - wSunrise, 0.0, 1.0);

  vec3 top = vec3(0.16, 0.24, 0.46) * wSunrise
           + vec3(0.22, 0.16, 0.34) * wSunset
           + vec3(0.015, 0.030, 0.085) * wNight;
  vec3 mid = vec3(0.58, 0.40, 0.42) * wSunrise
           + vec3(0.62, 0.30, 0.30) * wSunset
           + vec3(0.04, 0.07, 0.16) * wNight;
  vec3 horizon = vec3(1.00, 0.66, 0.36) * wSunrise
               + vec3(0.98, 0.46, 0.26) * wSunset
               + vec3(0.09, 0.14, 0.28) * wNight;

  float band = smoothstep(-0.05, 0.16, uvY);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.55, band));
  col = mix(col, top, smoothstep(0.45, 1.0, band));

  // 太阳 / 月亮：前 2/3 走一条日出到日落的弧线，后 1/3 换成月亮
  float dayT = clamp(phase / 0.66, 0.0, 1.0);
  float arc = sin(dayT * 3.14159);
  vec2 sunPos = vec2(0.62 - dayT * 0.42, 0.04 + arc * 0.30);
  float sunR = mix(0.045, 0.065, wSunset);
  float dSun = length(vec2((vUv.x - sunPos.x) * uAspect * 0.55, uvY - sunPos.y));
  vec3 sunCol = mix(vec3(1.0, 0.78, 0.48), vec3(1.0, 0.48, 0.26), smoothstep(0.2, 0.7, dayT));
  vec3 bodyCol = mix(sunCol, vec3(0.82, 0.88, 1.0), wNight);
  float disc = 1.0 - smoothstep(sunR * 0.86, sunR, dSun);
  float halo = exp(-dSun * 7.0) * mix(0.55, 0.18, wNight);
  float moonMask = mix(1.0, smoothstep(sunR * 1.02, sunR * 0.9, dSun), wNight);
  col += bodyCol * disc * moonMask * 0.95;
  col += bodyCol * halo * (1.0 - wNight * 0.55);

  // 夜里加星
  col += vec3(0.82, 0.90, 1.0) * starLayer(p + 5.0, 22.0, 0.94, t * 0.35) * wNight * 1.1;

  // 三层山体 + 简易向光/背光
  float sunDir = sunPos.x;
  float h1 = 0.16 + (sunnyRidge(vec2(vUv.x, 0.3), 2.0, 2.4) - 0.5) * 0.20;
  float h2 = 0.10 + (sunnyRidge(vec2(vUv.x, 7.0), 9.0, 3.4) - 0.5) * 0.16;
  float h3 = 0.045 + (sunnyRidge(vec2(vUv.x, 13.0), 21.0, 5.0) - 0.5) * 0.12;
  float slope1 = sunnyRidge(vec2(vUv.x + 0.006, 0.3), 2.0, 2.4) - sunnyRidge(vec2(vUv.x - 0.006, 0.3), 2.0, 2.4);
  float lit1 = clamp(0.5 + slope1 * 26.0 * (sunDir > vUv.x ? 1.0 : -1.0), 0.0, 1.0);

  vec3 farCol = mix(vec3(0.34, 0.38, 0.55), vec3(0.12, 0.16, 0.30), wNight) + vec3(0.35, 0.22, 0.12) * wSunset * 0.35;
  vec3 midCol = mix(vec3(0.18, 0.22, 0.36), vec3(0.05, 0.08, 0.17), wNight);
  vec3 nearCol = mix(vec3(0.06, 0.08, 0.15), vec3(0.015, 0.03, 0.07), wNight);
  vec3 rimCol = mix(mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.52, 0.34), smoothstep(0.25, 0.6, phase)), vec3(0.55, 0.68, 1.0), wNight);

  float m1 = 1.0 - smoothstep(h1 - 0.003, h1 + 0.003, uvY);
  float m2 = 1.0 - smoothstep(h2 - 0.003, h2 + 0.003, uvY);
  float m3 = 1.0 - smoothstep(h3 - 0.003, h3 + 0.003, uvY);

  col = mix(col, farCol * mix(0.82, 1.12, lit1), m1);
  col = mix(col, midCol, m2);
  col = mix(col, nearCol, m3);

  float rim1 = exp(-abs(uvY - h1) * 120.0) * m1;
  float rim2 = exp(-abs(uvY - h2) * 140.0) * m2;
  col += rimCol * rim1 * 0.55;
  col += rimCol * rim2 * 0.28;

  float haze = exp(-max(uvY - h1, 0.0) * 6.0) * step(h1, uvY);
  col += mix(vec3(1.0, 0.72, 0.46), vec3(0.25, 0.35, 0.60), wNight) * haze * 0.16;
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
  } else if (uPreset < 4.5) {
    col = minimalScene(p, t);
  } else {
    col = sunnyScene(p, t, uPhase);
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

/** 前景遮挡层：随主题切换的静态剪影（冰峰 / 沙丘 / 岩山 / 舞台台口 / 缓丘 / 晴日山峦） */
export const FOREGROUND_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform float uTime;
uniform float uAspect;
uniform float uPulse;
uniform float uIntensity;
uniform float uQuality;
uniform float uPreset;
uniform float uPhase;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float ridge(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * vnoise(p);
    p *= 2.03;
    amp *= 0.5;
  }
  return v;
}

float heightAt(float x, float seed, float scale, float base, float amp) {
  float n = ridge(vec2(x * scale + seed, seed * 3.7));
  return base + (n - 0.5) * amp;
}

void main() {
  vec2 uv = vUv;
  float x = uv.x;
  float y = uv.y;
  vec3 col = vec3(0.0);
  float a = 0.0;

  if (uPreset > 2.5 && uPreset < 3.5) {
    // 追光主题：舞台台口（顶部帷幕 + 两侧立柱）
    float edge = 0.87 + (ridge(vec2(x * 3.0 + 4.0, 2.0)) - 0.5) * 0.05;
    float top = smoothstep(edge - 0.004, edge + 0.004, y);
    float sideW = 0.05 + 0.018 * (ridge(vec2(y * 2.0 + 9.0, 5.0)) - 0.5);
    float side = 1.0 - smoothstep(sideW, sideW + 0.02, min(x, 1.0 - x));
    a = max(top, side) * 0.98;
    col = mix(vec3(0.035, 0.045, 0.10), vec3(0.09, 0.13, 0.27), top);
    col += vec3(0.35, 0.45, 0.90) * (1.0 - smoothstep(0.0, 0.035, abs(y - edge))) * 0.12;
    col += vec3(0.30, 0.40, 0.85) * (1.0 - smoothstep(0.0, 0.02, abs(min(x, 1.0 - x) - sideW))) * 0.10;
  } else {
    float h1;
    float h2;
    float h3;
    vec3 cFar;
    vec3 cMid;
    vec3 cNear;
    vec3 rimCol;

    if (uPreset < 0.5) {
      // 极光：冰峰
      h1 = 0.30 + pow(ridge(vec2(x * 8.0 + 2.0, 1.3)), 1.5) * 0.26;
      h2 = 0.20 + pow(ridge(vec2(x * 12.0 + 8.0, 4.7)), 1.6) * 0.22;
      h3 = 0.12 + pow(ridge(vec2(x * 17.0 + 15.0, 9.1)), 1.7) * 0.16;
      cFar = vec3(0.20, 0.40, 0.58);
      cMid = vec3(0.08, 0.20, 0.34);
      cNear = vec3(0.02, 0.06, 0.14);
      rimCol = vec3(0.45, 0.85, 1.00);
    } else if (uPreset < 1.5) {
      // 星云：沙丘
      h1 = heightAt(x, 5.0, 2.0, 0.26, 0.12);
      h2 = heightAt(x, 19.0, 2.8, 0.18, 0.10);
      h3 = heightAt(x, 41.0, 3.6, 0.10, 0.08);
      cFar = vec3(0.28, 0.20, 0.44);
      cMid = vec3(0.15, 0.10, 0.30);
      cNear = vec3(0.05, 0.03, 0.13);
      rimCol = vec3(0.95, 0.55, 0.78);
    } else if (uPreset < 2.5) {
      // 星野：岩山
      h1 = heightAt(x, 11.0, 3.0, 0.30, 0.11);
      h2 = heightAt(x, 37.0, 4.2, 0.215, 0.095);
      h3 = heightAt(x, 73.0, 6.0, 0.135, 0.075);
      cFar = vec3(0.17, 0.24, 0.46);
      cMid = vec3(0.08, 0.13, 0.32);
      cNear = vec3(0.02, 0.04, 0.13);
      rimCol = vec3(0.28, 0.52, 0.95);
    } else if (uPreset < 4.5) {
      // 极简：低缓丘
      h1 = heightAt(x, 23.0, 2.2, 0.11, 0.06);
      h2 = heightAt(x, 51.0, 3.0, 0.07, 0.05);
      h3 = heightAt(x, 87.0, 4.0, 0.04, 0.04);
      cFar = vec3(0.10, 0.13, 0.24);
      cMid = vec3(0.05, 0.07, 0.15);
      cNear = vec3(0.015, 0.025, 0.06);
      rimCol = vec3(0.35, 0.48, 0.85);
    } else {
      // 晴日山脉：随日出→日落→夜色改变山体与轮廓光
      float wNight = smoothstep(0.62, 0.82, uPhase);
      h1 = heightAt(x, 11.0, 3.0, 0.28, 0.12);
      h2 = heightAt(x, 37.0, 4.2, 0.195, 0.10);
      h3 = heightAt(x, 73.0, 6.0, 0.12, 0.08);
      cFar = mix(vec3(0.30, 0.32, 0.44), vec3(0.07, 0.10, 0.19), wNight);
      cMid = mix(vec3(0.15, 0.17, 0.27), vec3(0.035, 0.055, 0.12), wNight);
      cNear = mix(vec3(0.05, 0.06, 0.11), vec3(0.012, 0.022, 0.05), wNight);
      vec3 warmRim = mix(vec3(1.00, 0.78, 0.46), vec3(1.00, 0.55, 0.34), smoothstep(0.25, 0.58, uPhase));
      rimCol = mix(warmRim, vec3(0.55, 0.70, 1.00), wNight);
    }

    float m1 = 1.0 - smoothstep(h1 - 0.004, h1 + 0.004, y);
    float m2 = 1.0 - smoothstep(h2 - 0.004, h2 + 0.004, y);
    float m3 = 1.0 - smoothstep(h3 - 0.004, h3 + 0.004, y);

    col = cFar;
    a = m1 * 0.66;
    col = mix(col, cMid, m2);
    a = max(a, m2 * 0.85);
    col = mix(col, cNear, m3);
    a = max(a, m3 * 0.96);

    float rim1 = exp(-abs(y - h1) * 140.0) * m1;
    float rim2 = exp(-abs(y - h2) * 150.0) * m2;
    col += rimCol * rim1 * 0.34;
    col += rimCol * rim2 * 0.18;

    float haze = exp(-max(y - h1, 0.0) * 5.5) * step(h1, y) * 0.09;
    col += rimCol * haze * 0.55;
    a = max(a, haze);
  }

  float k = 0.72 + 0.28 * uIntensity;
  col *= k;
  a = clamp(a * (0.9 + 0.1 * uIntensity), 0.0, 1.0);
  gl_FragColor = vec4(col, a);
}
`;

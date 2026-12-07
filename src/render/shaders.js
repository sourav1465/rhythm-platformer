/**
 * Every GLSL program in the game, in one place.
 *
 * They are all written for WebGL2 with GLSL ES 1.00 syntax (what three.js'
 * ShaderMaterial defaults to), so they run on any browser three.js supports.
 * Nothing here loads a texture: all art is generated from maths, which keeps
 * the bundle tiny and the look infinitely stretchable.
 */

/* ------------------------------------------------------------------ */
/* Background: sky, sun, skylines, perspective grid                     */
/* ------------------------------------------------------------------ */

export const backgroundVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const backgroundFrag = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uBeat;
  uniform float uScroll;
  uniform float uSection;
  uniform float uReduced;

  uniform float uBassWarp;
  uniform float uBeatFlash;
  uniform float uSunHeight;
  uniform float uGridDensity;
  uniform float uNoiseScale;
  uniform float uBobAmount;

  uniform vec3 uSky;
  uniform vec3 uHorizon;
  uniform vec3 uSun;
  uniform vec3 uGrid;
  uniform vec3 uAccent;
  uniform vec3 uAccent2;
  uniform vec3 uHaze;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      value += amplitude * noise(p);
      p *= 2.03;
      amplitude *= 0.5;
    }
    return value;
  }

  // One procedural skyline silhouette layer.
  vec3 skyline(vec3 col, vec2 uv, float horizon, float layer, float aspect) {
    float speed = 0.035 + layer * 0.05;
    float scale = 22.0 + layer * 16.0;
    float x = (uv.x * aspect + uScroll * speed + layer * 9.0) * scale;
    float cell = floor(x);
    float h = 0.025 + 0.075 * hash21(vec2(cell, layer * 13.0))
            + 0.06 * pow(hash21(vec2(cell * 1.7, layer + 2.0)), 3.0);
    h += 0.012 * uBobAmount * sin(uTime * 1.7 + layer) * uBass;
    float edge = smoothstep(0.0, 0.035, 1.0 - abs(fract(x) - 0.5) * 2.0);
    float body = step(uv.y, horizon + h) * step(horizon - 0.02, uv.y);
    vec3 tint = mix(uHaze * 0.85, mix(uAccent, uAccent2, layer * 0.5) * 0.55, 0.1 + layer * 0.1);
    float verticalFade = 1.0 - smoothstep(0.0, 0.2, horizon + h - uv.y);
    col = mix(col, tint, body * (0.82 + layer * 0.06) * edge * (0.55 + verticalFade * 0.45));
    // Roofline catching the light from the sun.
    float roof = 1.0 - smoothstep(0.0, 0.006, abs(uv.y - (horizon + h)));
    col += mix(uAccent, uSun, 0.45) * roof * body * (0.35 + layer * 0.15);

    // Window lights: tiny, sparse, only near the top of the silhouette.
    vec2 winGrid = vec2(uv.x * 700.0, (uv.y - horizon) * 620.0);
    float win = step(0.988, hash21(floor(winGrid) + layer)) * step(uv.y, horizon + h * 0.72);
    col += mix(uGrid, uAccent2, 0.5) * win * 0.22;
    return col;
  }

  void main() {
    vec2 uv = vUv;
    float aspect = uResolution.x / max(1.0, uResolution.y);
    float horizon = 0.24 + uBass * 0.008 + uBeat * 0.003;

    // --- sky gradient + nebula -------------------------------------
    float skyT = pow(clamp(uv.y / horizon, 0.0, 1.0), 1.35);
    vec3 col = mix(uSky * 0.35, uHaze * 0.8, skyT);
    float nebula = fbm(vec2(uv.x * 2.6 * aspect + uTime * 0.015, uv.y * 2.2 - uTime * 0.01) * uNoiseScale);
    col += uAccent * pow(nebula, 3.0) * 0.10 * (1.0 - uReduced * 0.5) * (1.0 - smoothstep(horizon * 0.2, horizon, uv.y));
    col += uAccent2 * pow(nebula, 4.5) * 0.05;

    // --- stars ------------------------------------------------------
    vec2 starCell = floor(uv * vec2(260.0 * aspect, 260.0));
    float starHash = hash21(starCell);
    float star = step(0.9965, starHash);
    float twinkle = 0.55 + 0.45 * sin(uTime * 2.6 + starHash * 40.0);
    col += vec3(star * twinkle) * step(horizon, uv.y) * 0.9;

    // --- sun with scanline cuts ------------------------------------
    vec2 sunPos = vec2(0.5 + sin(uTime * 0.06) * 0.045, horizon + uSunHeight);
    vec2 delta = uv - sunPos;
    delta.x *= aspect;
    float radius = length(delta);
    float sunDisc = 1.0 - smoothstep(0.188, 0.196, radius);
    float belowCentre = 1.0 - smoothstep(sunPos.y - 0.01, sunPos.y + 0.02, uv.y);
    // Horizontal cuts: the classic outrun sun, sliced hardest near the bottom.
    float stripes = smoothstep(0.42, 0.58, fract((uv.y - sunPos.y) * 30.0 - uTime * 0.04));
    sunDisc *= mix(1.0, stripes, belowCentre);
    vec3 sunCol = mix(uSun, mix(uAccent2, uHorizon, 0.4), clamp((uv.y - (sunPos.y - 0.2)) / 0.4, 0.0, 1.0));
    float stripeGap = smoothstep(0.35, 0.65, fract((uv.y - sunPos.y) * 54.0 - uTime * 0.06));
    sunCol *= mix(1.0, 0.06, belowCentre * (1.0 - stripeGap));
    col = mix(col, sunCol * (0.72 + uBeat * 0.25), sunDisc);
    // Halo, tight and wide.
    col += uSun * exp(-radius * 12.0) * 0.2;
    col += uSun * exp(-radius * 4.0) * 0.025;
    // Thin hot rim.
    float rim = smoothstep(0.180, 0.190, radius) * (1.0 - smoothstep(0.190, 0.200, radius));
    col += mix(uSun, vec3(1.0), 0.25) * rim * 0.32;

    // --- aurora ribbons --------------------------------------------
    float aurora = fbm(vec2(uv.x * 3.2 + uTime * 0.06, uv.y * 2.4 - uTime * 0.035 + uBass * 0.15));
    float auroraMask = smoothstep(horizon, horizon + 0.5, uv.y) * (1.0 - uReduced * 0.6);
    col += mix(uAccent2, uGrid, 0.4) * pow(aurora, 3.0) * 0.5 * auroraMask;

    // --- skylines ---------------------------------------------------
    col = skyline(col, uv, horizon, 0.0, aspect);
    col = skyline(col, uv, horizon, 1.0, aspect);
    col = skyline(col, uv, horizon, 2.0, aspect);

    // --- horizon glow (flashes on kicks) ---------------------------
    float horizonLine = exp(-abs(uv.y - horizon) * 220.0);
    col += uGrid * horizonLine * (0.09 + uBeat * 0.18 * uBeatFlash + uBass * 0.06);
    col += uAccent * exp(-abs(uv.y - horizon) * 55.0) * 0.012;

    // --- perspective grid floor ------------------------------------
    if (uv.y < horizon) {
      float depth = horizon - uv.y;
      float z = 1.0 / max(depth, 0.0012);

      // Horizontal bands rushing towards the camera.
      float band = abs(fract(z * 0.085 * uGridDensity - uTime * (0.55 + uBass * uBassWarp)) - 0.5);
      float hLine = 1.0 - smoothstep(0.0, 0.055, band);

      // Vertical lines fanning out from the vanishing point.
      float px = (uv.x - 0.5) * aspect;
      float fan = abs(fract(px * z * (0.22 + uBass * 0.1 * uBassWarp)) - 0.5);
      float vLine = 1.0 - smoothstep(0.0, 0.02 + depth * 0.06, fan);

      float fade = smoothstep(0.0, 0.28, depth);
      vec3 gridCol = mix(uGrid, uAccent, clamp(depth * 1.6, 0.0, 1.0));
      col += gridCol * (hLine * 0.6 + vLine * 0.32) * fade * (0.7 + uBeat * 0.9);

      // Bass warp: a soft glow crawling up from the floor.
      col += uAccent2 * pow(max(0.0, 1.0 - depth * 3.0), 3.0) * uBass * 0.25;
    }

    // Slight scanline texture over everything.
    col *= 1.0 - 0.045 * (0.5 + 0.5 * sin(uv.y * uResolution.y * 1.4));

    gl_FragColor = vec4(col, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/* Ground strip                                                        */
/* ------------------------------------------------------------------ */

export const groundVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const groundFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vWorld;

  uniform float uTime;
  uniform float uBass;
  uniform float uBeat;
  uniform vec3 uGrid;
  uniform vec3 uAccent;
  uniform vec3 uAccent2;
  uniform vec3 uSky;
  /** Up to four gaps in view: (startX, endX, 0, 0). */
  uniform vec4 uGaps[4];
  uniform int uGapCount;

  void main() {
    float y = vWorld.y;
    float x = vWorld.x;
    float depth = clamp(-y / 420.0, 0.0, 1.0);

    // Dark floor that fades into the abyss.
    vec3 col = mix(uSky * 0.32, vec3(0.005, 0.0, 0.02), pow(depth, 0.4));

    // Receding horizontal lines: spacing grows with depth, so it reads as a
    // floor instead of a wall.
    float rows = pow(depth, 0.55) * 7.0 - uTime * 0.12;
    float hLine = 1.0 - smoothstep(0.0, 0.02 + depth * 0.04, abs(fract(rows) - 0.5));

    // Vertical lines every 120 world units; they slide with the world as the
    // runner moves, which sells the speed.
    float vLine = 1.0 - smoothstep(0.0, 0.028, abs(fract(x / 120.0) - 0.5));

    col += mix(uGrid, uAccent, depth) * (hLine * 0.35 + vLine * 0.3) * pow(1.0 - depth, 1.6);

    // The surface edge itself is the brightest line on screen.
    float surface = exp(-abs(y) * 1.6);
    col += uGrid * surface * (0.55 + uBeat * 0.9 + uBass * 0.3);

    // Bass ripple travelling along the floor.
    float ripple = sin(x * 0.017 - uTime * 5.0) * 0.5 + 0.5;
    col += uAccent2 * ripple * uBass * 0.06 * exp(-depth * 1.2);

    // Holes: paint the abyss over the floor so gaps are visible, not just felt.
    for (int i = 0; i < 4; i++) {
      if (i >= uGapCount) break;
      float start = uGaps[i].x;
      float end = uGaps[i].y;
      if (x <= start || x >= end) continue;

      float edge = min(x - start, end - x);
      float glow = exp(-edge * 0.09);
      vec3 abyss = mix(vec3(0.01, 0.0, 0.03), vec3(0.0), clamp(depth * 2.0, 0.0, 1.0));
      col = mix(abyss, uAccent2 * 0.55, glow * 0.85);
      // Energy rising out of the hole.
      float rise = sin(uTime * 3.0 - depth * 22.0 + x * 0.02) * 0.5 + 0.5;
      col += uAccent * rise * uBass * 0.25 * (1.0 - depth);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/* Obstacles (instanced)                                               */
/* ------------------------------------------------------------------ */

export const obstacleVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vColor;
  varying float vPulse;
  varying float vProximity;

  attribute float aIntensity;
  attribute float aWorldX;

  uniform float uPlayerX;

  void main() {
    vUv = uv;
    vColor = instanceColor;
    vPulse = aIntensity;
    // 1 when the obstacle is on the player, 0 when it is still far away.
    vProximity = 1.0 - clamp((aWorldX - uPlayerX) / 520.0, 0.0, 1.0);

    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const obstacleFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vColor;
  varying float vPulse;
  varying float vProximity;

  uniform float uTime;
  uniform float uBeat;
  uniform vec3 uAccent;

  void main() {
    // Neon border: distance to the nearest UV edge, sharpened.
    vec2 edgeDist = min(vUv, 1.0 - vUv);
    float border = 1.0 - smoothstep(0.0, 0.09, min(edgeDist.x, edgeDist.y));

    // Front face is dark glass, edges and rim glow.
    float rim = 1.0 - abs(normalize(vNormalView).z);
    float body = 0.24 + 0.12 * vUv.y;
    vec3 col = vColor * body;

    float pulse = 0.65 + 0.35 * sin(uTime * 3.0 + vPulse * 6.2831);
    col += vColor * border * (2.2 + vPulse * 2.4) * pulse;
    col += vColor * rim * (0.9 + vPulse * 1.2);
    col += mix(vColor, vec3(1.0), 0.5) * border * 0.8;

    // Scale-pop cue as the obstacle enters the timing window.
    float pop = smoothstep(0.72, 0.97, vProximity) * (0.5 + 0.5 * uBeat);
    col += mix(uAccent, vColor, 0.5) * pop * 0.55;

    // Energy scanlines inside the shape.
    float scan = 0.5 + 0.5 * sin(vUv.y * 26.0 - uTime * 6.0);
    col += vColor * scan * 0.04;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/* Player                                                              */
/* ------------------------------------------------------------------ */

export const playerVert = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = -mvPosition.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const playerFrag = /* glsl */ `
  precision highp float;
  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  varying vec2 vUv;

  uniform vec3 uColor;
  uniform vec3 uAccent;
  uniform float uTime;
  uniform float uBeat;
  uniform float uInvulnerable;

  void main() {
    vec3 normal = normalize(vNormalView);
    vec3 viewDir = normalize(vViewPosition);
    float facing = abs(dot(normal, viewDir));
    float rim = pow(1.0 - facing, 1.8);

    // Solid body with a hot centre so the runner always reads against the
    // brightest part of the background.
    vec3 col = mix(uColor, vec3(1.0), 0.42) * (0.85 + uBeat * 0.35);
    col += uColor * rim * (2.4 + uBeat * 1.4);
    col += uAccent * pow(rim, 3.0) * 1.1;

    float core = 1.0 - smoothstep(0.0, 0.42, length(vUv - 0.5));
    col += mix(uColor, vec3(1.0), 0.7) * core * (0.9 + uBeat * 0.8);

    // Charged flash while invulnerable after a hit.
    col += uAccent * uInvulnerable * 0.6;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const glowVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const glowFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uBeat;
  void main() {
    float distance = length(vUv - 0.5) * 2.0;
    float falloff = pow(max(0.0, 1.0 - distance), 2.4);
    gl_FragColor = vec4(uColor, falloff * uOpacity * (0.8 + uBeat * 0.6));
  }
`;

/* ------------------------------------------------------------------ */
/* Trail ribbon                                                        */
/* ------------------------------------------------------------------ */

export const trailVert = /* glsl */ `
  attribute float aAlpha;
  attribute vec3 aTint;
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    vAlpha = aAlpha;
    vTint = aTint;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const trailFrag = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying vec3 vTint;
  uniform float uBoost;
  void main() {
    vec3 col = vTint * (1.2 + uBoost * 1.4);
    gl_FragColor = vec4(col * vAlpha, vAlpha * 0.85);
  }
`;

/* ------------------------------------------------------------------ */
/* Particles                                                           */
/* ------------------------------------------------------------------ */

export const particleVert = /* glsl */ `
  attribute float aSize;
  attribute float aLife;
  attribute vec3 aColor;
  varying float vLife;
  varying vec3 vColor;
  uniform float uPixelRatio;
  void main() {
    vLife = aLife;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (0.6 + aLife * 0.8);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const particleFrag = /* glsl */ `
  precision highp float;
  varying float vLife;
  varying vec3 vColor;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor * (1.4 + vLife), glow * vLife);
  }
`;

/* ------------------------------------------------------------------ */
/* Shockwave rings                                                     */
/* ------------------------------------------------------------------ */

export const ringVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const ringFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uColor;
  uniform float uProgress;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float radius = 0.35 + uProgress * 0.62;
    float ring = smoothstep(radius + 0.16, radius, d) * smoothstep(radius - 0.16, radius, d);
    float alpha = ring * (1.0 - uProgress);
    gl_FragColor = vec4(uColor * 1.6, alpha);
  }
`;

/* ------------------------------------------------------------------ */
/* Post processing                                                     */
/* ------------------------------------------------------------------ */

export const fxVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const fxFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uAberration;
  uniform float uScanline;
  uniform float uGrain;
  uniform float uVignette;
  uniform float uFlash;
  uniform vec3 uFlashColor;
  uniform float uInvert;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    vec2 uv = vUv;
    vec2 dir = uv - 0.5;

    // Chromatic aberration, strongest at the edges.
    vec2 offset = dir * uAberration * (0.5 + length(dir));
    float r = texture2D(tDiffuse, uv + offset).r;
    vec4 base = texture2D(tDiffuse, uv);
    float b = texture2D(tDiffuse, uv - offset).b;
    vec3 col = vec3(r, base.g, b);

    // CRT scanlines + a slow rolling band.
    float scan = 0.5 + 0.5 * sin(uv.y * uResolution.y * 1.6 + uTime * 2.0);
    col *= 1.0 - uScanline * scan;
    float roll = smoothstep(0.0, 0.08, abs(fract(uv.y + uTime * 0.08) - 0.5) - 0.42);
    col += vec3(0.04, 0.02, 0.06) * roll;

    // Film grain.
    float grain = hash(uv * uResolution + fract(uTime) * 100.0) - 0.5;
    col += grain * uGrain;

    // Vignette.
    float vig = smoothstep(0.35, 0.95, length(dir * vec2(1.15, 1.0)));
    col *= 1.0 - uVignette * vig;

    // Beat flash and drop inversion.
    col = mix(col, uFlashColor, clamp(uFlash, 0.0, 1.0));
    col = mix(col, 1.0 - col, clamp(uInvert, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

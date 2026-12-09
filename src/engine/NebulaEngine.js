const STATE_SIZE = 320;
const MAX_PARTICLES = STATE_SIZE ** 2;
const STAR_COUNT = 2400;
const CAMERA = { yaw: 0.6, pitch: 0.42, distance: 22 };
const HALF_FOV_TAN = Math.tan(52 * Math.PI / 360);
const SHOCK_DURATION = 1.2;
const DEFAULTS = {
  particleCount: 85000, turbulence: 1.05, noiseScale: 0.65, gravity: 2.15,
  vortexSpin: 2.35, audioReactivity: 1.55, particleSize: 1.4,
  bloomStrength: 1.45, bloomRadius: 1, bloomThreshold: 0.16,
  primaryColor: '#ff7b29', secondaryColor: '#6332ff', accentColor: '#fff2b8',
  damping: 0.962, autoOrbit: true,
};
const COLOR_KEYS = ['primaryColor', 'secondaryColor', 'accentColor'];
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const mix = (a, b, t) => a + (b - a) * t;
const finite = (x, fallback = 0) => Number.isFinite(x) ? x : fallback;

function linearColor(hex) {
  if (typeof hex !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return null;
  const digits = hex.slice(1);
  const bytes = digits.length === 3 ? [...digits].map((digit) => digit + digit) : digits.match(/../g);
  return bytes.map((byte) => {
    const channel = parseInt(byte, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
}

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const FULLSCREEN = HEADER + `
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const DISTRIBUTION = `
const float TAU = 6.28318530718;
uint hashBits(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  return x ^ (x >> 16u);
}
float random01(uint x) { return float(hashBits(x) >> 8u) * (1.0 / 16777216.0); }
vec3 safeUnit(vec3 v) { return v * inversesqrt(max(dot(v, v), 1e-8)); }
vec3 seedPosition(uint id, bool inner) {
  float seed = random01(id);
  float radial = random01(id + 102401u);
  float radius = inner ? mix(2.0, 9.0, radial) : mix(1.5, 14.0, pow(radial, 1.22));
  float angle = floor(random01(id + 204803u) * 4.0) * (TAU / 4.0)
    + 1.22 * log(radius) + (random01(id + 307207u) - 0.5) * 0.86;
  float height = (random01(id + 409621u) * 2.0 - 1.0) * (0.22 + radius * 0.12);
  if (!inner && seed < 0.21) {
    float y = random01(id + 511999u) * 2.0 - 1.0;
    float horizontal = sqrt(max(0.0, 1.0 - y * y));
    angle = TAU * random01(id + 614413u);
    radius = mix(5.5, 14.0, sqrt(radial));
    return radius * vec3(horizontal * cos(angle), y, horizontal * sin(angle));
  }
  return vec3(radius * cos(angle), height + 0.08 * radius * sin(angle * 2.0), radius * sin(angle));
}
vec3 orbitDirection(vec3 p, float seed) {
  vec3 axis = normalize(vec3(0.16 * sin(seed * TAU), 1.0, 0.14 * cos(seed * TAU)));
  return cross(axis, safeUnit(p + vec3(1e-4)));
}
vec3 orbitVelocity(vec3 p, float seed) {
  return orbitDirection(p, seed) * (2.6 + 2.5 * seed);
}`;

const CURL = `
// Differentiate the four compact-support simplex contributions analytically.
vec3 gradientAt(ivec3 cell, uint seed) {
  uvec3 c = uvec3(cell);
  uint h = hashBits(c.x * 1597334677u ^ c.y * 3812015801u ^ c.z * 2798796415u ^ seed);
  vec3 g = vec3(float(h & 255u), float((h >> 8u) & 255u), float((h >> 16u) & 255u));
  return normalize(g / 127.5 - 1.0);
}
vec3 simplexContribution(vec3 x, ivec3 cell, uint seed) {
  float a = max(0.6 - dot(x, x), 0.0);
  float a2 = a * a;
  vec3 g = gradientAt(cell, seed);
  return a2 * a2 * g - 8.0 * a2 * a * dot(g, x) * x;
}
vec3 simplexGradient(vec3 p, uint seed) {
  vec3 cell = floor(p + dot(p, vec3(1.0 / 3.0)));
  vec3 x = p - cell + dot(cell, vec3(1.0 / 6.0));
  vec3 order = step(x.yzx, x.xyz);
  vec3 opposite = 1.0 - order;
  vec3 first = min(order.xyz, opposite.zxy);
  vec3 second = max(order.xyz, opposite.zxy);
  ivec3 lattice = ivec3(cell);
  return 24.0 * (
    simplexContribution(x, lattice, seed) +
    simplexContribution(x - first + 1.0 / 6.0, lattice + ivec3(first), seed) +
    simplexContribution(x - second + 1.0 / 3.0, lattice + ivec3(second), seed) +
    simplexContribution(x - 0.5, lattice + ivec3(1), seed));
}
vec3 curlNoise(vec3 p) {
  vec3 dx = simplexGradient(p, 1951u);
  vec3 dy = simplexGradient(p + vec3(19.1, 7.7, 2.3), 5237u);
  vec3 dz = simplexGradient(p + vec3(5.4, 23.6, 17.0), 9277u);
  return vec3(dz.y - dy.z, dx.z - dz.x, dy.x - dx.y);
}`;

const FORCE_UNIFORMS = `
uniform float uTime, uTurbulence, uNoiseScale, uGravity, uVortexSpin, uAudioReactivity;
uniform float uAudioSubBass, uAudioBass, uAudioMid, uBeatImpulse;
uniform float uPointerActive, uPointerPressed, uShockRadius, uShockStrength;
uniform vec3 uPointerWorldPos, uShockOrigin;
`;

const FORCES = `
vec3 turbulentForce(vec3 p) {
  return curlNoise(p * uNoiseScale + vec3(0.0, 0.0, uTime * 0.14))
    * uTurbulence * (1.0 + uAudioMid * uAudioReactivity * 1.1);
}
vec3 pointerForce(vec3 p) {
  if (uPointerActive < 0.5) return vec3(0.0);
  vec3 d = uPointerWorldPos - p;
  float r = length(d);
  float weight = 1.0 - smoothstep(0.25, 8.5, r);
  return (d / (r + 0.65) * 9.0 + cross(vec3(0.12, 1.0, 0.1), d) / (r + 0.9) * 6.4)
    * weight * mix(1.0, 2.4, uPointerPressed);
}
float shock(vec3 p) {
  float edge = (length(p - uShockOrigin) - uShockRadius) / 1.25;
  return uShockStrength * exp(-edge * edge);
}
`;

const SEED = HEADER + DISTRIBUTION + `
layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outVel;
void main() {
  uvec2 texel = uvec2(gl_FragCoord.xy);
  uint id = texel.x + texel.y * 320u;
  float seed = random01(id);
  vec3 p = seedPosition(id, false);
  outPos = vec4(p, seed);
  outVel = vec4(orbitVelocity(p, seed), 0.0);
}`;

const SIMULATE = HEADER + DISTRIBUTION + CURL + FORCE_UNIFORMS + FORCES + `
uniform sampler2D uPosTex, uVelTex;
uniform float uDt, uDamping;
layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outVel;
void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy);
  vec4 state = texelFetch(uPosTex, texel, 0);
  vec4 motion = texelFetch(uVelTex, texel, 0);
  vec3 p = state.xyz, v = motion.xyz;
  float seed = state.w, r2 = dot(p, p), r = sqrt(r2);
  uint id = uint(texel.x + texel.y * 320);
  float life = mix(24.0, 86.0, random01(id + 716827u));
  bool expired = fract(uTime / life + seed) < fract((uTime - uDt) / life + seed);
  if (r > 34.0 || any(isnan(p)) || any(isnan(v)) || expired) {
    p = seedPosition(id ^ hashBits(uint(floor(uTime)) + 1u), true);
    outPos = vec4(p, seed);
    outVel = vec4(orbitVelocity(p, seed), 0.0);
    return;
  }
  vec3 radial = safeUnit(p);
  float gravity = uGravity * (1.0 + uAudioSubBass * uAudioReactivity * 1.4);
  float spin = uVortexSpin * (1.0 + uAudioBass * uAudioReactivity * 0.8);
  vec3 tangent = orbitDirection(p, seed);
  float targetSpeed = spin * (2.1 + 5.4 / sqrt(r + 0.85));
  vec3 swirlForce = tangent * (targetSpeed - dot(v, tangent)) * 1.85;
  float discPull = max(0.0, uGravity) * (0.95 + 0.55 * uVortexSpin);
  vec3 planeForce = vec3(0.0, -p.y * discPull * 0.52, 0.0);
  vec3 centralPull = (uGravity >= 0.0)
    ? -radial * (gravity * (13.5 / (r + 0.85) + 0.45 * max(0.0, r - 6.2)))
    : -radial * (gravity * 18.0 / (r2 + 2.0) + max(0.0, r - 13.0) * 3.2);
  vec3 force = turbulentForce(p) * 1.75 + centralPull + swirlForce + planeForce;
  float wave = shock(p);
  float beat = max(0.0, uBeatImpulse - 0.52) * uAudioReactivity;
  force += pointerForce(p) + safeUnit(p - uShockOrigin) * wave * 85.0 + radial * beat * 7.5;
  v = (v + force * uDt) * uDamping;
  v *= min(1.0, 22.0 / max(length(v), 1e-4));
  float heat = clamp(max(motion.w * exp(-uDt * 2.4), wave * 0.93 + beat * 0.23), 0.0, 1.0);
  outPos = vec4(p + v * uDt, seed);
  outVel = vec4(v, heat);
}`;

const PARTICLE_VERTEX = (gpu) => HEADER + (gpu ? `
uniform sampler2D uPosTex, uVelTex;
void particle(out vec4 state, out vec4 motion) {
  ivec2 texel = ivec2(gl_VertexID % 320, gl_VertexID / 320);
  state = texelFetch(uPosTex, texel, 0);
  motion = texelFetch(uVelTex, texel, 0);
}` : DISTRIBUTION + CURL + FORCE_UNIFORMS + FORCES + `
uniform float uDamping;
void particle(out vec4 state, out vec4 motion) {
  uint id = uint(gl_VertexID);
  float seed = random01(id);
  vec3 p = seedPosition(id, false);
  float spin = uVortexSpin * (1.0 + uAudioBass * uAudioReactivity * 0.8);
  float angle = uTime * (0.09 + spin * 0.22) / (0.65 + length(p) * 0.18);
  float c = cos(angle), s = sin(angle);
  p.xz = mat2(c, -s, s, c) * p.xz;
  float gravity = uGravity * (1.0 + uAudioSubBass * uAudioReactivity * 1.4);
  p *= 1.0 + 0.24 * tanh(-gravity) * (0.68 + 0.32 * sin(uTime * 1.9 + seed * TAU));
  vec3 flow = turbulentForce(p) * mix(0.28, 0.76, uDamping);
  p += flow;
  p += pointerForce(p) * 0.42;
  float wave = shock(p);
  float beat = max(0.0, uBeatImpulse - 0.6) * uAudioReactivity;
  p += safeUnit(p - uShockOrigin) * (wave * 2.35) + safeUnit(p) * beat;
  state = vec4(p, seed);
  motion = vec4(orbitVelocity(p, seed) + flow, clamp(wave + beat * 0.22, 0.0, 1.0));
}`) + `
uniform mat4 uViewProjection;
uniform float uPixelRatio, uParticleSize, uTreble, uSparkTime;
out vec4 vData;
void main() {
  vec4 state, motion;
  particle(state, motion);
  gl_Position = uViewProjection * vec4(state.xyz, 1.0);
  float flicker = 0.5 + 0.5 * sin(uSparkTime * 13.0 + state.w * 1279.0);
  float size = uParticleSize * uPixelRatio * 23.5 / max(gl_Position.w, 1.0);
  size *= 1.0 + motion.w * 1.9 + uTreble * flicker * 0.68 + state.w * 0.25;
  gl_PointSize = clamp(size, 1.2, 28.0);
  vData = vec4(length(motion.xyz), length(state.xyz), motion.w, flicker * state.w);
}`;

const PARTICLE_FRAGMENT = HEADER + `
uniform vec3 uPrimary, uSecondary, uAccent;
uniform float uTreble, uDensityGain;
in vec4 vData;
out vec4 outColor;
void main() {
  vec2 point = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(point, point);
  if (r2 >= 1.0) discard;
  float edge = 1.0 - smoothstep(0.58, 1.0, r2);
  float halo = exp(-r2 * 3.8);
  float core = exp(-r2 * 13.0);
  float speed = smoothstep(0.3, 10.0, vData.x);
  float outer = smoothstep(2.5, 16.0, vData.y);
  float sparkle = uTreble * pow(vData.w, 4.0);
  float heat = vData.z;
  vec3 color = mix(uPrimary, uSecondary, clamp(0.12 + outer * 0.65 + speed * 0.16, 0.0, 1.0));
  color = mix(color, uAccent, clamp(0.04 + speed * 0.18 + heat * 0.78 + sparkle * 0.56, 0.0, 1.0));
  float brightness = (0.31 * halo + 0.54 * core) * (0.58 + speed * 0.23 + heat * 1.30 + sparkle);
  outColor = vec4(color * brightness * uDensityGain, edge * (0.18 + 0.23 * core + 0.24 * heat));
}`;

const STAR_VERTEX = HEADER + DISTRIBUTION + `
uniform mat4 uViewProjection;
uniform float uTime, uPixelRatio;
out vec2 vStar;
void main() {
  uint id = uint(gl_VertexID);
  float y = random01(id + 5000u) * 2.0 - 1.0;
  float angle = random01(id + 10000u) * TAU + uTime * 0.0025;
  float horizontal = sqrt(1.0 - y * y);
  float seed = random01(id + 15000u);
  vec3 p = vec3(horizontal * cos(angle), y, horizontal * sin(angle)) * mix(83.0, 137.0, seed);
  gl_Position = uViewProjection * vec4(p, 1.0);
  gl_PointSize = clamp(uPixelRatio * (1.0 + 1.8 * pow(seed, 9.0)), 1.2, 5.5);
  vStar = vec2(seed, 0.75 + 0.25 * sin(seed * 1727.0 + uTime * (0.6 + seed)));
}`;

const STAR_FRAGMENT = HEADER + `
in vec2 vStar;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  float alpha = exp(-2.7 * r2) * (1.0 - smoothstep(0.53, 1.0, r2));
  vec3 tint = mix(vec3(0.48, 0.67, 1.0), vec3(1.0, 0.79, 0.59), vStar.x);
  outColor = vec4(tint * (0.25 + 0.73 * pow(vStar.x, 6.0)) * vStar.y, alpha);
}`;

const CORE_VERTEX = HEADER + `
layout(location = 0) in vec3 aNormal;
uniform mat4 uViewProjection;
uniform float uCoreRadius;
out vec3 vNormal;
out vec3 vWorld;
void main() {
  vNormal = aNormal;
  vWorld = aNormal * uCoreRadius;
  gl_Position = uViewProjection * vec4(vWorld, 1.0);
}`;

const CORE_FRAGMENT = HEADER + `
uniform vec3 uEye, uPrimary, uAccent;
uniform float uTime, uCorePulse;
in vec3 vNormal, vWorld;
out vec4 outColor;
void main() {
  vec3 n = normalize(vNormal);
  float facing = max(0.0, dot(n, normalize(uEye - vWorld)));
  float fresnel = pow(1.0 - facing, 3.6);
  float plasma = 0.76 + 0.24 * sin(atan(n.z, n.x) * 11.0 + sin(n.y * 24.0) + uTime * 2.4);
  vec3 rim = mix(uPrimary, uAccent, fresnel * 0.78);
  outColor = vec4(vec3(0.0011, 0.0010, 0.0024) + rim * fresnel * plasma * (1.35 + uCorePulse), 1.0);
}`;

const EXTRACT = HEADER + `
uniform sampler2D uImage;
uniform float uBloomThreshold;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec3 c = texture(uImage, vUV).rgb;
  float brightness = max(c.r, max(c.g, c.b));
  float knee = max(0.025, uBloomThreshold * 0.55);
  float soft = clamp(brightness - uBloomThreshold + knee, 0.0, 2.0 * knee);
  float weight = max(brightness - uBloomThreshold, soft * soft / (4.0 * knee));
  outColor = vec4(c * (weight / max(brightness, 1e-5)), 1.0);
}`;

const BLUR = HEADER + `
uniform sampler2D uImage;
uniform vec2 uStep;
in vec2 vUV;
out vec4 outColor;
void main() {
  const float weights[5] = float[5](0.227027, 0.194595, 0.121622, 0.054054, 0.016216);
  vec3 c = texture(uImage, vUV).rgb * weights[0];
  for (int i = 1; i <= 4; i++) {
    vec2 offset = uStep * float(i);
    c += (texture(uImage, vUV + offset).rgb + texture(uImage, vUV - offset).rgb) * weights[i];
  }
  outColor = vec4(c, 1.0);
}`;

const COMPOSITE = HEADER + `
uniform sampler2D uImage, uBloom;
uniform float uBloomStrength;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec3 c = texture(uImage, vUV).rgb + uBloomStrength * texture(uBloom, vUV).rgb;
  float vignette = 1.0 - 0.29 * smoothstep(0.17, 0.71, length(vUV - 0.5));
  c *= vignette;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  outColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

function sphereVertices() {
  const stacks = 30;
  const slices = 48;
  const points = [];
  const vertices = [];
  for (let row = 0; row <= stacks; row++) {
    const latitude = row * Math.PI / stacks;
    for (let column = 0; column <= slices; column++) {
      const longitude = column * 2 * Math.PI / slices;
      points.push([Math.sin(latitude) * Math.cos(longitude), Math.cos(latitude),
        Math.sin(latitude) * Math.sin(longitude)]);
    }
  }
  for (let row = 0; row < stacks; row++) {
    for (let column = 0; column < slices; column++) {
      const a = row * (slices + 1) + column;
      const b = a + slices + 1;
      vertices.push(...points[a], ...points[b], ...points[a + 1],
        ...points[a + 1], ...points[b], ...points[b + 1]);
    }
  }
  return new Float32Array(vertices);
}

export class NebulaEngine {
  constructor(container, initialParams = {}) {
    this.container = container;
    this.window = container.ownerDocument.defaultView;
    this.canvas = container.ownerDocument.createElement('canvas');
    Object.assign(this.canvas.style, { width: '100%', height: '100%', display: 'block', touchAction: 'none' });
    this.gl = this.canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: true, stencil: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: true,
    });
    if (!this.gl) throw new Error('NebulaForge requires WebGL2.');

    this.targetParams = { ...DEFAULTS };
    this.updateParams(initialParams);
    this.params = { ...this.targetParams };
    for (const key of COLOR_KEYS) this.params[key] = linearColor(this.targetParams[key]);
    this.camera = { ...CAMERA };
    this.cameraTarget = { ...CAMERA };
    this.matrix = new Float32Array(16);
    this.eye = new Float32Array(3);
    this.right = new Float32Array(3);
    this.up = new Float32Array(3);
    this.pointerWorld = new Float32Array(3);
    this.shockOrigin = new Float32Array(3);
    this.pointer = { x: 0, y: 0, pressed: false, active: false };
    this.shockwaveCharge = 0;
    this.shockAge = SHOCK_DURATION;
    this.shockStrength = 0;
    this.fps = 60;
    this.orbitIdle = 0;
    this.listeners = [];
    this.resources = new Map();
    try {
      container.appendChild(this.canvas);
      this._initializeGL();
      this._bindInput();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  updateParams(patch) {
    for (const key of Object.keys(DEFAULTS)) {
      const value = patch?.[key];
      if (COLOR_KEYS.includes(key)) {
        if (linearColor(value)) this.targetParams[key] = value;
      } else if (key === 'autoOrbit') {
        if (typeof value === 'boolean') this.targetParams[key] = value;
      } else if (Number.isFinite(value)) {
        this.targetParams[key] = value;
      }
    }
  }

  applyPreset(preset) {
    this.updateParams(preset?.params);
  }

  triggerShockwave(normalizedScreenPos = { x: 0, y: 0 }, strength = 1.0) {
    if (this.pointer.active) {
      this._project(clamp(finite(normalizedScreenPos.x), -1, 1),
        clamp(finite(normalizedScreenPos.y), -1, 1), this.shockOrigin);
    } else {
      this.shockOrigin.fill(0);
    }
    this.shockStrength = Math.max(0, finite(strength, 1));
    this.shockAge = 0;
    this.shockwaveCharge = 1;
  }

  setPointerNormalized(nx, ny, isPressed, isActive) {
    this.pointer.x = clamp(finite(nx), -1, 1);
    this.pointer.y = clamp(finite(ny), -1, 1);
    this.pointer.active = Boolean(isActive);
    this.pointer.pressed = Boolean(isPressed && isActive);
    if (this.pointer.active) this._project(this.pointer.x, this.pointer.y, this.pointerWorld);
  }

  resetCamera() {
    this.cameraTarget.yaw = CAMERA.yaw + 2 * Math.PI * Math.round((this.camera.yaw - CAMERA.yaw) / (2 * Math.PI));
    this.cameraTarget.pitch = CAMERA.pitch;
    this.cameraTarget.distance = CAMERA.distance;
    this.orbitIdle = 1.1;
  }

  _listen(target, type, callback, options) {
    target.addEventListener(type, callback, options);
    this.listeners.push(() => target.removeEventListener(type, callback, options));
  }

  _bindInput() {
    const canvas = this.canvas;
    const normalize = (event, pressed) => {
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) / Math.max(1, rect.width) * 2 - 1;
      const y = 1 - (event.clientY - rect.top) / Math.max(1, rect.height) * 2;
      this.setPointerNormalized(x, y, pressed, true);
      return Math.abs(x) <= 1 && Math.abs(y) <= 1;
    };
    this._listen(canvas, 'pointerdown', (event) => {
      if (this.drag || ![0, 1, 2].includes(event.button)) return;
      this.drag = {
        id: event.pointerId, button: event.button, time: event.timeStamp,
        x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY,
        orbit: event.button !== 0 || event.shiftKey,
      };
      normalize(event, !this.drag.orbit);
      canvas.setPointerCapture(event.pointerId);
    });
    this._listen(canvas, 'pointermove', (event) => {
      const drag = this.drag;
      if (drag && drag.id !== event.pointerId) return;
      normalize(event, Boolean(drag && !drag.orbit));
      if (!drag) return;
      if (event.shiftKey || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) drag.orbit = true;
      if (drag.orbit) {
        this.cameraTarget.yaw -= (event.clientX - drag.lastX) * 0.006;
        this.cameraTarget.pitch = clamp(this.cameraTarget.pitch + (event.clientY - drag.lastY) * 0.006, -1.44, 1.44);
        this.orbitIdle = 0.9;
        this.pointer.pressed = false;
      }
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
    });
    this._listen(canvas, 'pointerup', (event) => {
      const drag = this.drag;
      if (!drag || drag.id !== event.pointerId) return;
      const inside = normalize(event, false);
      if (inside && drag.button === 0 && !drag.orbit && event.timeStamp - drag.time < 320
        && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= 4) {
        this.triggerShockwave(this.pointer);
      }
      this.drag = null;
      this.pointer.active = inside && event.pointerType !== 'touch';
    });
    const cancel = (event) => {
      if (this.drag?.id !== event.pointerId) return;
      this.drag = null;
      this.setPointerNormalized(0, 0, false, false);
    };
    this._listen(canvas, 'pointercancel', cancel);
    this._listen(canvas, 'lostpointercapture', cancel);
    this._listen(canvas, 'pointerleave', () => {
      if (!this.drag) this.setPointerNormalized(0, 0, false, false);
    });
    this._listen(canvas, 'contextmenu', (event) => event.preventDefault());
    this._listen(canvas, 'wheel', (event) => {
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
      this.cameraTarget.distance = clamp(this.cameraTarget.distance * Math.exp(event.deltaY * scale * 0.0012), 6, 64);
      this.orbitIdle = 0.75;
    }, { passive: false });
    this._listen(this.window, 'resize', () => this.resize());
    if (this.window.ResizeObserver) {
      this.resizeObserver = new this.window.ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }
    this._listen(canvas, 'webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
      this.resources.clear();
    });
    this._listen(canvas, 'webglcontextrestored', () => {
      this.lost = false;
      this._initializeGL();
    });
  }

  _project(nx, ny, result) {
    const height = this.camera.distance * HALF_FOV_TAN;
    for (let i = 0; i < 3; i++) result[i] = height * (nx * this.aspect * this.right[i] + ny * this.up[i]);
  }

  _updateCamera() {
    const { yaw, pitch, distance } = this.camera;
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    const bx = sy * cp, by = sp, bz = cy * cp;
    this.eye.set([bx * distance, by * distance, bz * distance]);
    this.right.set([cy, 0, -sy]);
    this.up.set([-sy * sp, cp, -cy * sp]);
    const near = 0.12, far = 240;
    const scale = 1 / HALF_FOV_TAN;
    const depth = -(far + near) / (far - near);
    const offset = -2 * far * near / (far - near);
    const m = this.matrix;
    m[0] = cy * scale / this.aspect; m[1] = this.up[0] * scale; m[2] = bx * depth; m[3] = -bx;
    m[4] = 0; m[5] = cp * scale; m[6] = by * depth; m[7] = -by;
    m[8] = -sy * scale / this.aspect; m[9] = this.up[2] * scale; m[10] = bz * depth; m[11] = -bz;
    m[12] = 0; m[13] = 0; m[14] = -distance * depth + offset; m[15] = distance;
  }

  _create(kind) {
    const object = this.gl[`create${kind}`]();
    if (!object) throw new Error(`Unable to allocate WebGL ${kind}.`);
    this.resources.set(object, kind);
    return object;
  }

  _delete(object) {
    const kind = this.resources.get(object);
    if (kind) {
      this.gl[`delete${kind}`](object);
      this.resources.delete(object);
    }
  }

  _program(vertex, fragment) {
    const gl = this.gl;
    const shaders = [];
    const program = this._create('Program');
    try {
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        if (!shader) throw new Error('Unable to allocate WebGL shader.');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          throw new Error(`Nebula shader compilation failed: ${gl.getShaderInfoLog(shader)}`);
        }
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(`Nebula shader link failed: ${gl.getProgramInfoLog(program)}`);
      }
      for (const shader of shaders) gl.detachShader(program, shader);
      const uniforms = Object.create(null);
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
      for (let index = 0; index < count; index++) {
        const { name, type } = gl.getActiveUniform(program, index);
        uniforms[name] = { type, location: gl.getUniformLocation(program, name) };
      }
      return { program, uniforms };
    } catch (error) {
      this._delete(program);
      throw error;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
    }
  }

  _use(pass, values) {
    const gl = this.gl;
    gl.useProgram(pass.program);
    for (const name in values) {
      const uniform = pass.uniforms[name];
      if (!uniform) continue;
      const { type, location } = uniform;
      const value = values[name];
      switch (type) {
        case gl.FLOAT: gl.uniform1f(location, value); break;
        case gl.SAMPLER_2D: gl.uniform1i(location, value); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(location, value); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(location, value); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(location, false, value); break;
        default: throw new Error(`Unsupported uniform type for ${name}.`);
      }
    }
  }

  _target(width, height, format, filter, count = 1, withDepth = false) {
    const gl = this.gl;
    const target = { framebuffer: this._create('Framebuffer'), textures: [], depth: null, width, height };
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    try {
      const attachments = [];
      for (let i = 0; i < count; i++) {
        const texture = this._create('Texture');
        target.textures.push(texture);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const attachment = gl.COLOR_ATTACHMENT0 + i;
        gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, texture, 0);
        attachments.push(attachment);
      }
      gl.drawBuffers(attachments);
      if (withDepth) {
        target.depth = this._create('Renderbuffer');
        gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
      }
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error(`Incomplete WebGL framebuffer (${width}×${height}, 0x${status.toString(16)}).`);
      }
      return target;
    } catch (error) {
      this._deleteTarget(target);
      throw error;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    }
  }

  _deleteTarget(target) {
    if (!target) return;
    this._delete(target.framebuffer);
    for (const texture of target.textures) this._delete(texture);
    this._delete(target.depth);
  }

  _drawTo(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, target?.width ?? this.canvas.width, target?.height ?? this.canvas.height);
  }

  _texture(unit, texture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  }

  _initializeGL() {
    const gl = this.gl;
    const extFloat = gl.getExtension('EXT_color_buffer_float');
    this.gpu = Boolean(extFloat);
    this.stateA = null;
    this.stateB = null;
    this.scene = null;
    this.bloomA = null;
    this.bloomB = null;
    this.emptyVAO = this._create('VertexArray');
    gl.bindVertexArray(this.emptyVAO);
    if (this.gpu) {
      this.stateA = this._target(STATE_SIZE, STATE_SIZE, gl.RGBA32F, gl.NEAREST, 2);
      this.stateB = this._target(STATE_SIZE, STATE_SIZE, gl.RGBA32F, gl.NEAREST, 2);
      const seed = this._program(FULLSCREEN, SEED);
      this.simulation = this._program(FULLSCREEN, SIMULATE);
      this._drawTo(this.stateA);
      this._use(seed, {});
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(null);
      this._delete(seed.program);
    }
    this.particles = this._program(PARTICLE_VERTEX(this.gpu), PARTICLE_FRAGMENT);
    this.stars = this._program(STAR_VERTEX, STAR_FRAGMENT);
    this.core = this._program(CORE_VERTEX, CORE_FRAGMENT);
    this.extract = this._program(FULLSCREEN, EXTRACT);
    this.blur = this._program(FULLSCREEN, BLUR);
    this.composite = this._program(FULLSCREEN, COMPOSITE);
    const vertices = sphereVertices();
    this.sphereCount = vertices.length / 3;
    this.sphereVAO = this._create('VertexArray');
    gl.bindVertexArray(this.sphereVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._create('Buffer'));
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindVertexArray(this.emptyVAO);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    this.resize();
  }

  resize() {
    if (this.disposed || this.lost) return;
    const gl = this.gl;
    const dpr = Math.min(this.window.devicePixelRatio || 1, 2);
    const rect = this.container.getBoundingClientRect();
    const scale = Math.min(dpr, this.maxSize / Math.max(1, rect.width), this.maxSize / Math.max(1, rect.height));
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scale));
    if (this.scene?.width === width && this.scene.height === height) {
      this.pixelRatio = scale;
      return;
    }
    const format = this.gpu ? gl.RGBA16F : gl.RGBA8;
    const halfWidth = Math.max(1, Math.ceil(width / 2));
    const halfHeight = Math.max(1, Math.ceil(height / 2));
    const targets = [];
    try {
      targets.push(this._target(width, height, format, gl.LINEAR, 1, true));
      targets.push(this._target(halfWidth, halfHeight, format, gl.LINEAR));
      targets.push(this._target(halfWidth, halfHeight, format, gl.LINEAR));
    } catch (error) {
      for (const target of targets) this._deleteTarget(target);
      throw error;
    }
    for (const target of [this.scene, this.bloomA, this.bloomB]) this._deleteTarget(target);
    [this.scene, this.bloomA, this.bloomB] = targets;
    this.canvas.width = width;
    this.canvas.height = height;
    this.aspect = width / height;
    this.pixelRatio = scale;
    this._updateCamera();
  }

  _post(pass, target, source, values) {
    this._drawTo(target);
    this._texture(0, source.textures[0]);
    this._use(pass, { uImage: 0, ...values });
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  tick(dt, elapsed, audio = {}) {
    const delta = clamp(finite(dt), 0, 0.25);
    const step = Math.min(delta, 0.05);
    const time = Math.max(0, finite(elapsed));
    if (delta > 0) this.fps = mix(this.fps, 1 / delta, 1 - Math.exp(-delta * 3));
    const params = this.params;
    const target = this.targetParams;
    const rate = 1 - Math.exp(-delta * 5.2);
    for (const key of Object.keys(DEFAULTS)) {
      if (COLOR_KEYS.includes(key)) {
        const color = linearColor(target[key]);
        for (let i = 0; i < 3; i++) params[key][i] = mix(params[key][i], color[i], rate);
      } else if (key === 'autoOrbit') {
        params[key] = target[key];
      } else {
        params[key] = mix(params[key], target[key], rate);
      }
    }
    this.shockAge += delta;
    this.shockwaveCharge = Math.max(0, 1 - this.shockAge / SHOCK_DURATION);
    const activeParticles = clamp(Math.round(params.particleCount), 0, MAX_PARTICLES);
    const metrics = { fps: this.fps, activeParticles, shockwaveCharge: this.shockwaveCharge,
      gpgpuMode: this.gpu ? 'GPGPU (WebGL2 MRT)' : 'Analytical (WebGL2)' };
    if (this.disposed || this.lost || this.gl.isContextLost()) return metrics;

    this.orbitIdle = Math.max(0, this.orbitIdle - delta);
    if (params.autoOrbit && !this.drag && this.orbitIdle === 0) this.cameraTarget.yaw += delta * 0.085;
    for (const key of Object.keys(CAMERA)) {
      this.camera[key] = mix(this.camera[key], this.cameraTarget[key], 1 - Math.exp(-delta * 9.5));
    }
    this._updateCamera();
    if (this.pointer.active) this._project(this.pointer.x, this.pointer.y, this.pointerWorld);

    const sub = clamp(finite(audio.subBass), 0, 1);
    const bass = clamp(finite(audio.bass), 0, 1);
    const mid = clamp(finite(audio.mid), 0, 1);
    const treble = clamp(finite(audio.treble), 0, 1);
    const beat = clamp(finite(audio.beatImpulse), 0, 1);
    const force = {
      uTime: time, uTurbulence: params.turbulence, uNoiseScale: params.noiseScale,
      uGravity: params.gravity, uVortexSpin: params.vortexSpin, uAudioReactivity: params.audioReactivity,
      uAudioSubBass: sub, uAudioBass: bass, uAudioMid: mid, uBeatImpulse: beat,
      uPointerActive: Number(this.pointer.active && !this.drag?.orbit),
      uPointerPressed: Number(this.pointer.pressed), uPointerWorldPos: this.pointerWorld,
      uShockOrigin: this.shockOrigin, uShockRadius: (1 - this.shockwaveCharge) * 26,
      uShockStrength: this.shockStrength * Math.sqrt(this.shockwaveCharge),
    };
    const gl = this.gl;
    gl.bindVertexArray(this.emptyVAO);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    if (this.gpu && step > 0) {
      this._drawTo(this.stateB);
      this._texture(0, this.stateA.textures[0]);
      this._texture(1, this.stateA.textures[1]);
      this._use(this.simulation, { ...force, uPosTex: 0, uVelTex: 1, uDt: step,
        uDamping: clamp(params.damping, 0.01, 1) ** (step * 60) });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [this.stateA, this.stateB] = [this.stateB, this.stateA];
    }

    const view = { uViewProjection: this.matrix, uPixelRatio: this.pixelRatio };
    const palette = { uPrimary: params.primaryColor, uSecondary: params.secondaryColor, uAccent: params.accentColor };
    this._drawTo(this.scene);
    gl.depthMask(true);
    gl.clearColor(0.0012, 0.00145, 0.0036, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    this._use(this.stars, { ...view, uTime: time });
    gl.drawArrays(gl.POINTS, 0, STAR_COUNT);

    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.sphereVAO);
    this._use(this.core, { ...view, ...palette, uEye: this.eye, uTime: time,
      uCoreRadius: 1.05 + (sub * 0.145 + beat * 0.16) * params.audioReactivity,
      uCorePulse: sub * 0.48 + beat * 0.58 });
    gl.drawArrays(gl.TRIANGLES, 0, this.sphereCount);

    gl.bindVertexArray(this.emptyVAO);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const particleUniforms = { ...view, ...palette, uTreble: treble,
      uSparkTime: time, uParticleSize: Math.max(0, params.particleSize),
      uDensityGain: clamp(Math.sqrt(85000 / Math.max(1, activeParticles)), 0.86, 2.15) };
    if (this.gpu) {
      this._texture(0, this.stateA.textures[0]);
      this._texture(1, this.stateA.textures[1]);
      this._use(this.particles, { ...particleUniforms, uPosTex: 0, uVelTex: 1 });
    } else {
      this._use(this.particles, { ...force, ...particleUniforms, uDamping: clamp(params.damping, 0.01, 1) });
    }
    gl.drawArrays(gl.POINTS, 0, activeParticles);

    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const radius = Math.max(0, params.bloomRadius);
    this._post(this.extract, this.bloomA, this.scene, { uBloomThreshold: Math.max(0, params.bloomThreshold) });
    for (let i = 0; i < 2; i++) {
      this._post(this.blur, this.bloomB, this.bloomA, { uStep: [radius / this.bloomA.width, 0] });
      this._post(this.blur, this.bloomA, this.bloomB, { uStep: [0, radius / this.bloomA.height] });
    }
    this._texture(1, this.bloomA.textures[0]);
    this._post(this.composite, null, this.scene, { uBloom: 1, uBloomStrength: Math.max(0, params.bloomStrength) });
    return metrics;
  }

  captureScreenshot() {
    return this.canvas.toDataURL('image/png');
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const remove of this.listeners) remove();
    this.listeners.length = 0;
    this.resizeObserver?.disconnect();
    if (!this.gl.isContextLost()) {
      this.gl.useProgram(null);
      this.gl.bindVertexArray(null);
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
      for (const object of this.resources.keys()) this._delete(object);
    }
    this.resources.clear();
    this.canvas.remove();
  }
}

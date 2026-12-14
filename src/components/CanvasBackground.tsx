import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const KINETIC_SILK_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform float uScrollVel;
  uniform float uPhase;
  uniform float uWaveAmp;
  uniform vec2 uPointer;

  varying vec2 vUv;
  varying float vFacing;
  varying float vHighlight;

  void main() {
    vUv = uv;
    vec3 pos = position;
    vec3 norm = normal;

    // Smooth, pinch-free liquid silk undulation that surges dynamically with scroll velocity
    float surge = 1.0 + uScrollVel * 0.55;
    float w1 = sin(uv.x * 4.4 - uTime * 0.95 - uScroll * 7.2 + uPhase);
    float w2 = cos(uv.x * 2.4 + uv.y * 2.8 + uTime * 0.62 + uPhase * 1.4);
    float billow = sin(uv.y * 3.14159265);

    // Sculptural Z-depth wave + gentle lateral breathe (never flips ribbon edge-on or collides!)
    pos.z += (w1 * 0.36 + w2 * 0.18) * uWaveAmp * surge * (0.4 + 0.6 * billow);
    pos.x += sin(uv.x * 3.2 - uTime * 0.55 - uScroll * 4.2 + uPhase) * 0.14 * uWaveAmp;

    // Subtle 3D magnetic depth tilt toward desktop cursor
    pos.z += (uPointer.x * (uv.x - 0.5) * 0.42 + uPointer.y * (uv.y - 0.5) * 0.32);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    vec3 viewNormal = normalize(normalMatrix * norm);
    vec3 viewDir = normalize(-mvPosition.xyz);

    vFacing = clamp(abs(dot(viewNormal, viewDir)), 0.20, 1.0);
    vHighlight = clamp(0.5 + 0.5 * w1, 0.0, 1.0);

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const KINETIC_SILK_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uScroll;
  uniform float uFlow;
  uniform float uScrollVel;
  uniform float uLightMode;
  uniform float uOpacity;
  uniform float uStrandFreq;
  uniform float uSoftLeft;
  uniform float uSoftRight;
  uniform vec2 uPointer;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;

  varying vec2 vUv;
  varying float vFacing;
  varying float vHighlight;

  void main() {
    float u = vUv.x;
    float v = vUv.y;

    // Asymmetric Stripe-style silk edge: razor-crisp sculpted outer fold + soft luminous inner melt
    float leftEdge  = smoothstep(0.0, uSoftLeft, v);
    float rightEdge = smoothstep(1.0, 1.0 - uSoftRight, v);
    float endMask   = smoothstep(0.0, 0.03, u) * smoothstep(1.0, 0.97, u);
    float mask = leftEdge * rightEdge * endMask;

    if (mask < 0.004) discard;

    // Rich 3-stop jewel gradient sweeping smoothly across width + drifting along length
    float gradT = clamp(
      v * 0.92 + u * 0.24 - 0.10 + sin(u * 3.5 - uFlow * 0.48) * 0.05,
      0.0,
      1.0
    );
    vec3 baseColor = gradT < 0.5
      ? mix(uColorA, uColorB, smoothstep(0.0, 0.5, gradT))
      : mix(uColorB, uColorC, smoothstep(0.5, 1.0, gradT));

    // --- CRISP STRIPE-GRADE PARALLEL SILK FILAMENTS ---
    float drift = sin(u * 4.8 - uFlow * 0.72 + v * 4.2) * 0.15;
    float f1 = 0.5 + 0.5 * sin((v * uStrandFreq + drift) * 6.2831853);
    float f2 = 0.5 + 0.5 * sin((v * (uStrandFreq * 2.1) - drift * 0.5) * 6.2831853);

    float sharpRidge = pow(f1, 3.0) * 0.72 + pow(f2, 4.0) * 0.28;
    float troughTone = 0.91 + 0.09 * f1;

    // Kinetic running light streaks gliding cleanly along individual silk strands
    float trackId = floor(v * uStrandFreq);
    float trackSeed = fract(sin(trackId * 127.1 + 31.7) * 43758.5453);
    float trackSpeed = 1.15 + trackSeed * 0.85;
    float runningPulse = pow(
      0.5 + 0.5 * sin(u * 10.0 - uFlow * 2.15 * trackSpeed + trackSeed * 6.28318),
      5.0
    );

    // Subtle specular shimmer wave near pointer
    float pointerWave = pow(
      0.5 + 0.5 * sin((u - (uPointer.x * 0.5 + 0.5)) * 6.5 + (v - (uPointer.y * 0.5 + 0.5)) * 4.5),
      4.0
    );

    // Pure saturated 3D silk fold shading (zero muddy gray!)
    vec3 deepFold = baseColor * baseColor * 0.28 + baseColor * 0.78;
    vec3 brightSilk = mix(baseColor, vec3(1.0, 0.97, 0.92), 0.44);
    vec3 foldColor = mix(deepFold, baseColor, 0.52 + 0.48 * pow(vFacing, 0.8));

    vec3 color = foldColor * troughTone;
    color = mix(color, brightSilk, sharpRidge * mix(0.32, 0.36, uLightMode));

    float pulseIntensity = (0.30 + min(uScrollVel * 0.22, 0.26)) * mix(1.05, 0.85, uLightMode);
    color += mix(baseColor * 0.45 + vec3(0.55), vec3(1.0, 0.98, 0.95), 0.65) *
             runningPulse * (0.28 + 0.72 * sharpRidge) * pulseIntensity;

    color += brightSilk * (vHighlight * 0.07 + pointerWave * 0.08);

    // Razor-crisp optical rim glow along the sharp sculpted fold edge
    float crispRim = smoothstep(0.11, 0.015, v) * smoothstep(0.0, 0.02, v) +
                     smoothstep(0.89, 0.985, v) * smoothstep(1.0, 0.98, v);
    color += brightSilk * crispRim * 0.26;

    color *= mix(1.08, 1.0, uLightMode);
    color = clamp(color, 0.0, 1.0);

    float alpha = mask * uOpacity;
    gl_FragColor = vec4(color, alpha);
  }
`;

type ColorTriplet = [string, string, string];

interface RibbonLayerSpec {
  points: [number, number, number][];
  width: number;
  tiltAngle: number;
  strandFreq: number;
  softLeft: number;
  softRight: number;
  phase: number;
  waveAmp: number;
  flowSpeed: number;
  opacityDark: number;
  opacityLight: number;
  palettesDark: [ColorTriplet, ColorTriplet, ColorTriplet];
  palettesLight: [ColorTriplet, ColorTriplet, ColorTriplet];
  renderOrder: number;
}

interface RibbonSideSpec {
  anchorXFactor: number;
  baseY: number;
  baseZ: number;
  baseRot: [number, number, number];
  scrollShiftY: number;
  scrollDepthZ: number;
  scrollArcX: number;
  scrollRollZ: number;
  scrollYawY: number;
  scrollPitchX: number;
  phase: number;
  layers: RibbonLayerSpec[];
}

function createPinchFreeRibbonGeometry(
  rawPoints: [number, number, number][],
  maxWidth: number,
  maxBankRad: number,
  lengthSegments = 160,
  widthSegments = 18,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    rawPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'catmullrom',
    0.5,
  );

  const cols = widthSegments + 1;
  const rows = lengthSegments + 1;

  const positions = new Float32Array(rows * cols * 3);
  const normals = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const viewForward = new THREE.Vector3(0, 0, 1);
  const right = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const bankedRight = new THREE.Vector3();
  const bankedNormal = new THREE.Vector3();

  for (let i = 0; i <= lengthSegments; i++) {
    const u = i / lengthSegments;
    curve.getPointAt(u, pt);
    curve.getTangentAt(u, tangent).normalize();

    right.crossVectors(tangent, viewForward);
    if (right.lengthSq() < 1e-5) {
      right.set(1, 0, 0);
    } else {
      right.normalize();
    }
    normal.crossVectors(right, tangent).normalize();

    const bank = Math.sin((u - 0.5) * Math.PI) * maxBankRad;
    const cosB = Math.cos(bank);
    const sinB = Math.sin(bank);

    bankedRight
      .set(
        right.x * cosB + normal.x * sinB,
        right.y * cosB + normal.y * sinB,
        right.z * cosB + normal.z * sinB,
      )
      .normalize();

    bankedNormal
      .set(
        normal.x * cosB - right.x * sinB,
        normal.y * cosB - right.y * sinB,
        normal.z * cosB - right.z * sinB,
      )
      .normalize();

    const widthProfile = 0.8 + 0.2 * Math.sin(u * Math.PI);
    const halfWidth = maxWidth * 0.5 * widthProfile;

    for (let j = 0; j <= widthSegments; j++) {
      const v = j / widthSegments;
      const lateral = (v - 0.5) * 2 * halfWidth;
      const arch = Math.sin(v * Math.PI) * maxWidth * 0.14;

      const idx = i * cols + j;
      positions[idx * 3] = pt.x + bankedRight.x * lateral + bankedNormal.x * arch;
      positions[idx * 3 + 1] = pt.y + bankedRight.y * lateral + bankedNormal.y * arch;
      positions[idx * 3 + 2] = pt.z + bankedRight.z * lateral + bankedNormal.z * arch;

      normals[idx * 3] = bankedNormal.x;
      normals[idx * 3 + 1] = bankedNormal.y;
      normals[idx * 3 + 2] = bankedNormal.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let i = 0; i < lengthSegments; i++) {
    for (let j = 0; j < widthSegments; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Inspects software WebGL directly from an already-created context without
 * allocating a throwaway canvas or calling WEBGL_lose_context.loseContext()
 * (which can trigger Chrome's per-origin WebGL context-loss blocker).
 */
function isSoftwareWebGLContext(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * High-fidelity HTML5 2D Canvas fallback that renders matching sculpted
 * left/right Stripe-style silk ribbons with 3-stage scroll color morphing
 * whenever WebGL is unavailable, blocked by the browser, or loses context.
 */
function mountCanvas2DSilkFallback(
  container: HTMLDivElement,
  prefersReducedMotion: boolean,
): () => void {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) {
    if (canvas.parentNode === container) container.removeChild(canvas);
    return () => {};
  }

  const palettesRightDark: [ColorTriplet, ColorTriplet, ColorTriplet] = [
    ['#00d4ff', '#2563eb', '#6d28d9'],
    ['#00f5a0', '#06b6d4', '#4f46e5'],
    ['#f43f8e', '#ff6b2b', '#fbbf24'],
  ];
  const palettesRightLight: [ColorTriplet, ColorTriplet, ColorTriplet] = [
    ['#06b6d4', '#2563eb', '#7c3aed'],
    ['#10b981', '#0891b2', '#4f46e5'],
    ['#ec4899', '#f97316', '#f59e0b'],
  ];
  const palettesLeftDark: [ColorTriplet, ColorTriplet, ColorTriplet] = [
    ['#f43f8e', '#ff6b2b', '#fbbf24'],
    ['#6366f1', '#c026d3', '#38bdf8'],
    ['#00f5a0', '#00d4ff', '#fbbf24'],
  ];
  const palettesLeftLight: [ColorTriplet, ColorTriplet, ColorTriplet] = [
    ['#ec4899', '#f97316', '#f59e0b'],
    ['#4f46e5', '#c026d3', '#0ea5e9'],
    ['#10b981', '#06b6d4', '#f59e0b'],
  ];

  const parseRGB = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];

  const lerpRGB = (
    a: [number, number, number],
    b: [number, number, number],
    t: number,
  ): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];

  const sampleTriplet = (
    stagesDark: [ColorTriplet, ColorTriplet, ColorTriplet],
    stagesLight: [ColorTriplet, ColorTriplet, ColorTriplet],
    scroll: number,
    lightMode: number,
  ): [string, string, string] => {
    const idx = scroll <= 0.5 ? 0 : 1;
    const localT = scroll <= 0.5 ? scroll / 0.5 : (scroll - 0.5) / 0.5;
    const smoothT = localT * localT * (3 - 2 * localT);
    const result: [string, string, string] = ['', '', ''];
    for (let c = 0; c < 3; c++) {
      const d = lerpRGB(parseRGB(stagesDark[idx][c]), parseRGB(stagesDark[idx + 1][c]), smoothT);
      const l = lerpRGB(parseRGB(stagesLight[idx][c]), parseRGB(stagesLight[idx + 1][c]), smoothT);
      const m = lerpRGB(d, l, lightMode);
      result[c] = `rgb(${Math.round(m[0])}, ${Math.round(m[1])}, ${Math.round(m[2])})`;
    }
    return result;
  };

  let w = window.innerWidth;
  let h = Math.max(window.innerHeight, 1);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const resize = () => {
    w = window.innerWidth;
    h = Math.max(window.innerHeight, 1);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  let targetScroll = 0;
  let currentScroll = 0;
  let targetLight = document.body.classList.contains('light-mode') ? 1 : 0;
  let currentLight = targetLight;
  let elapsed = 0;
  let lastTime = performance.now();
  let frameId = 0;
  let disposed = false;

  const onScroll = () => {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const maxS = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
    targetScroll = Math.max(0, Math.min(1, y / maxS));
  };
  onScroll();

  const themeObserver = new MutationObserver(() => {
    targetLight = document.body.classList.contains('light-mode') ? 1 : 0;
  });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', resize, { passive: true });

  const drawSilkSide = (
    isRight: boolean,
    colors: [string, string, string],
    time: number,
    scroll: number,
    lightMode: number,
  ) => {
    const isMob = w < 768;
    const baseWidth = isMob ? Math.max(w * 0.14, 52) : Math.max(w * 0.12, 130);
    const anchorX = isRight ? w - baseWidth * 0.34 : baseWidth * 0.34;
    const waveAmp = isMob ? 18 : 42;
    const phase = isRight ? 0 : 2.3;
    const steps = 40;
    const strandCount = isMob ? 14 : 22;

    const grad = ctx.createLinearGradient(
      anchorX - baseWidth * 0.7,
      0,
      anchorX + baseWidth * 0.7,
      h,
    );
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(0.5, colors[1]);
    grad.addColorStop(1, colors[2]);

    // Soft sculpted base silk body
    ctx.save();
    ctx.globalAlpha = lightMode > 0.5 ? 0.62 : 0.48;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = -h * 0.1 + t * h * 1.2;
      const sway =
        Math.sin(t * 5.2 - time * 0.85 - scroll * 5.4 + phase) * waveAmp +
        Math.cos(t * 2.6 + time * 0.5 + phase) * (waveAmp * 0.45);
      const x = anchorX + sway - baseWidth * 0.55;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const y = -h * 0.1 + t * h * 1.2;
      const sway =
        Math.sin(t * 5.2 - time * 0.85 - scroll * 5.4 + phase) * waveAmp +
        Math.cos(t * 2.6 + time * 0.5 + phase) * (waveAmp * 0.45);
      const x = anchorX + sway + baseWidth * 0.55;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp parallel luminous silk strands
    ctx.lineCap = 'round';
    for (let s = 0; s < strandCount; s++) {
      const frac = s / (strandCount - 1) - 0.5;
      const offset = frac * baseWidth * 0.96;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const y = -h * 0.1 + t * h * 1.2;
        const sway =
          Math.sin(t * 5.2 - time * 0.85 - scroll * 5.4 + phase + frac * 0.4) * waveAmp +
          Math.cos(t * 2.6 + time * 0.5 + phase) * (waveAmp * 0.45);
        const x = anchorX + sway + offset;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const isHighlight = s % 4 === 0;
      ctx.strokeStyle = isHighlight ? 'rgba(255, 255, 255, 0.42)' : grad;
      ctx.lineWidth = isHighlight ? 1.15 : 1.75;
      ctx.globalAlpha = isHighlight
        ? lightMode > 0.5
          ? 0.48
          : 0.36
        : lightMode > 0.5
          ? 0.65
          : 0.55;
      ctx.stroke();
    }
    ctx.restore();
  };

  const renderFrame = (dt: number) => {
    elapsed += dt;
    const damp = 1 - Math.exp(-4.0 * dt);
    currentScroll += (targetScroll - currentScroll) * damp;
    currentLight += (targetLight - currentLight) * damp;

    ctx.clearRect(0, 0, w, h);

    const rightColors = sampleTriplet(
      palettesRightDark,
      palettesRightLight,
      currentScroll,
      currentLight,
    );
    const leftColors = sampleTriplet(
      palettesLeftDark,
      palettesLeftLight,
      currentScroll,
      currentLight,
    );

    drawSilkSide(true, rightColors, elapsed, currentScroll, currentLight);
    drawSilkSide(false, leftColors, elapsed, currentScroll, currentLight);
  };

  renderFrame(0.016);

  if (!prefersReducedMotion) {
    const loop = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      if (!document.hidden) {
        renderFrame(dt);
      }
      frameId = requestAnimationFrame(loop);
    };
    frameId = requestAnimationFrame(loop);
  }

  return () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    themeObserver.disconnect();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', resize);
    if (canvas.parentNode === container) {
      container.removeChild(canvas);
    }
  };
}

export default function CanvasBackground() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const isMobile = window.innerWidth < 768;

    // Acquire a single WebGL context cleanly BEFORE constructing THREE.WebGLRenderer.
    // Avoids throwaway probe canvases, avoids calling WEBGL_lose_context.loseContext(),
    // and guarantees zero THREE.WebGLRenderer console errors if Chrome blocked WebGL.
    const canvas = document.createElement('canvas');
    const contextAttrs: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      powerPreference: 'default',
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: false,
    };

    let gl: WebGL2RenderingContext | WebGLRenderingContext | null = null;
    try {
      gl =
        (canvas.getContext('webgl2', contextAttrs) as WebGL2RenderingContext | null) ||
        (canvas.getContext('webgl', contextAttrs) as WebGLRenderingContext | null);
    } catch {
      gl = null;
    }

    if (!gl || gl.isContextLost()) {
      return mountCanvas2DSilkFallback(container, prefersReducedMotion);
    }

    const activeGl = gl;
    const isSoftwareGl = isSoftwareWebGLContext(activeGl);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        context: activeGl,
        antialias: !isSoftwareGl,
        alpha: true,
        depth: false,
        stencil: false,
        powerPreference: 'default',
      });
    } catch {
      return mountCanvas2DSilkFallback(container, prefersReducedMotion);
    }

    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const fov = 45;
    const camera = new THREE.PerspectiveCamera(
      fov,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.1,
      100,
    );
    const getBaseCamZ = (w: number) => (w < 768 ? 11.8 : 9.8);
    camera.position.set(0, 0, getBaseCamZ(window.innerWidth));

    const getVisibleHalfWidth = (w: number, h: number, planeZ = -1.5) => {
      const dist = getBaseCamZ(w) - planeZ;
      const halfH = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * dist;
      return halfH * (w / Math.max(h, 1));
    };

    const initialLight = document.body.classList.contains('light-mode') ? 1 : 0;
    const sw = isMobile ? 0.68 : 0.92;

    const sideSpecs: RibbonSideSpec[] = [
      // RIGHT STRIP (Locked cleanly to far-right margin)
      {
        anchorXFactor: isMobile ? 0.9 : 0.91,
        baseY: 0.0,
        baseZ: -1.4,
        baseRot: [0.03, -0.14, -0.04],
        scrollShiftY: 1.1,
        scrollDepthZ: 1.1,
        scrollArcX: isMobile ? -0.03 : -0.025,
        scrollRollZ: -0.1,
        scrollYawY: 0.32,
        scrollPitchX: 0.14,
        phase: 0.0,
        layers: [
          {
            points: [
              [-0.45, 13.5, -0.8],
              [0.45, 9.0, -0.2],
              [-0.45, 4.5, 0.2],
              [0.45, 0.0, 0.4],
              [-0.45, -4.5, 0.1],
              [0.45, -9.0, -0.3],
              [-0.45, -13.5, -0.9],
            ],
            width: 2.05 * sw,
            tiltAngle: 0.24,
            strandFreq: 30.0,
            softLeft: 0.22,
            softRight: 0.028,
            phase: 0.0,
            waveAmp: 0.88,
            flowSpeed: 0.8,
            opacityDark: 0.62,
            opacityLight: 0.8,
            palettesDark: [
              ['#00d4ff', '#2563eb', '#6d28d9'],
              ['#00f5a0', '#06b6d4', '#4f46e5'],
              ['#f43f8e', '#ff6b2b', '#fbbf24'],
            ],
            palettesLight: [
              ['#06b6d4', '#2563eb', '#7c3aed'],
              ['#10b981', '#0891b2', '#4f46e5'],
              ['#ec4899', '#f97316', '#f59e0b'],
            ],
            renderOrder: 1,
          },
          {
            points: [
              [0.1, 13.5, -0.2],
              [0.9, 9.0, 0.4],
              [0.05, 4.5, 0.7],
              [0.9, 0.0, 0.8],
              [0.0, -4.5, 0.5],
              [0.9, -9.0, 0.1],
              [0.1, -13.5, -0.4],
            ],
            width: 1.55 * sw,
            tiltAngle: 0.3,
            strandFreq: 42.0,
            softLeft: 0.032,
            softRight: 0.024,
            phase: 1.2,
            waveAmp: 0.96,
            flowSpeed: 0.98,
            opacityDark: 0.78,
            opacityLight: 0.94,
            palettesDark: [
              ['#38bdf8', '#4f46e5', '#a855f7'],
              ['#34d399', '#22d3ee', '#818cf8'],
              ['#ff4fa3', '#ff7b00', '#ffd000'],
            ],
            palettesLight: [
              ['#0ea5e9', '#4f46e5', '#9333ea'],
              ['#059669', '#06b6d4', '#6366f1'],
              ['#ff2e93', '#ff6a00', '#ffb800'],
            ],
            renderOrder: 2,
          },
        ],
      },

      // LEFT STRIP (Locked cleanly to far-left margin)
      {
        anchorXFactor: isMobile ? -0.96 : -0.91,
        baseY: 0.0,
        baseZ: -1.6,
        baseRot: [-0.03, 0.14, 0.04],
        scrollShiftY: -1.1,
        scrollDepthZ: 1.15,
        scrollArcX: isMobile ? 0.03 : 0.025,
        scrollRollZ: 0.1,
        scrollYawY: -0.34,
        scrollPitchX: -0.14,
        phase: 2.3,
        layers: [
          {
            points: [
              [0.45, 13.5, -0.8],
              [-0.45, 9.0, -0.2],
              [0.45, 4.5, 0.2],
              [-0.45, 0.0, 0.4],
              [0.45, -4.5, 0.1],
              [-0.45, -9.0, -0.3],
              [0.45, -13.5, -0.9],
            ],
            width: 2.0 * sw,
            tiltAngle: -0.24,
            strandFreq: 28.0,
            softLeft: 0.028,
            softRight: 0.22,
            phase: 2.2,
            waveAmp: 0.9,
            flowSpeed: 0.76,
            opacityDark: 0.6,
            opacityLight: 0.8,
            palettesDark: [
              ['#f43f8e', '#ff6b2b', '#fbbf24'],
              ['#6366f1', '#c026d3', '#38bdf8'],
              ['#00f5a0', '#00d4ff', '#fbbf24'],
            ],
            palettesLight: [
              ['#ec4899', '#f97316', '#f59e0b'],
              ['#4f46e5', '#c026d3', '#0ea5e9'],
              ['#10b981', '#06b6d4', '#f59e0b'],
            ],
            renderOrder: 3,
          },
          {
            points: [
              [-0.1, 13.5, -0.2],
              [-0.9, 9.0, 0.4],
              [-0.05, 4.5, 0.7],
              [-0.9, 0.0, 0.8],
              [0.0, -4.5, 0.5],
              [-0.9, -9.0, 0.1],
              [-0.1, -13.5, -0.4],
            ],
            width: 1.5 * sw,
            tiltAngle: -0.3,
            strandFreq: 40.0,
            softLeft: 0.024,
            softRight: 0.032,
            phase: 3.4,
            waveAmp: 0.98,
            flowSpeed: 0.94,
            opacityDark: 0.78,
            opacityLight: 0.94,
            palettesDark: [
              ['#ff4fa3', '#ff7b00', '#ffd000'],
              ['#818cf8', '#e879f9', '#22d3ee'],
              ['#34d399', '#38bdf8', '#fde047'],
            ],
            palettesLight: [
              ['#ff2e93', '#ff6a00', '#ffb800'],
              ['#6366f1', '#d946ef', '#0284c7'],
              ['#059669', '#0ea5e9', '#eab308'],
            ],
            renderOrder: 4,
          },
        ],
      },
    ];

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    type PaletteStageColors = [THREE.Color, THREE.Color, THREE.Color];

    interface ActiveLayer {
      spec: RibbonLayerSpec;
      geometry: THREE.BufferGeometry;
      material: THREE.ShaderMaterial;
      darkStages: [PaletteStageColors, PaletteStageColors, PaletteStageColors];
      lightStages: [PaletteStageColors, PaletteStageColors, PaletteStageColors];
      flowAccum: number;
    }

    interface ActiveSide {
      spec: RibbonSideSpec;
      group: THREE.Group;
      layers: ActiveLayer[];
    }

    const parseStages = (
      stages: [ColorTriplet, ColorTriplet, ColorTriplet],
    ): [PaletteStageColors, PaletteStageColors, PaletteStageColors] =>
      stages.map((trip) => trip.map((hex) => new THREE.Color(hex)) as PaletteStageColors) as [
        PaletteStageColors,
        PaletteStageColors,
        PaletteStageColors,
      ];

    const activeSides: ActiveSide[] = sideSpecs.map((sideSpec) => {
      const group = new THREE.Group();
      stageGroup.add(group);

      const layers: ActiveLayer[] = sideSpec.layers.map((layerSpec) => {
        const geometry = createPinchFreeRibbonGeometry(
          layerSpec.points,
          layerSpec.width,
          layerSpec.tiltAngle,
          isMobile ? 128 : 176,
          isMobile ? 14 : 20,
        );

        const darkStages = parseStages(layerSpec.palettesDark);
        const lightStages = parseStages(layerSpec.palettesLight);

        const colorA = new THREE.Color().lerpColors(
          darkStages[0][0],
          lightStages[0][0],
          initialLight,
        );
        const colorB = new THREE.Color().lerpColors(
          darkStages[0][1],
          lightStages[0][1],
          initialLight,
        );
        const colorC = new THREE.Color().lerpColors(
          darkStages[0][2],
          lightStages[0][2],
          initialLight,
        );

        const material = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uScroll: { value: 0 },
            uFlow: { value: 0 },
            uScrollVel: { value: 0 },
            uLightMode: { value: initialLight },
            uOpacity: { value: initialLight ? layerSpec.opacityLight : layerSpec.opacityDark },
            uStrandFreq: { value: layerSpec.strandFreq },
            uSoftLeft: { value: layerSpec.softLeft },
            uSoftRight: { value: layerSpec.softRight },
            uPhase: { value: layerSpec.phase },
            uWaveAmp: { value: layerSpec.waveAmp },
            uPointer: { value: new THREE.Vector2(0, 0) },
            uColorA: { value: colorA },
            uColorB: { value: colorB },
            uColorC: { value: colorC },
          },
          vertexShader: KINETIC_SILK_VERTEX_SHADER,
          fragmentShader: KINETIC_SILK_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = layerSpec.renderOrder;
        group.add(mesh);

        return {
          spec: layerSpec,
          geometry,
          material,
          darkStages,
          lightStages,
          flowAccum: 0,
        };
      });

      return { spec: sideSpec, group, layers };
    });

    if (!isSoftwareGl && !activeGl.isContextLost()) {
      renderer.compile(scene, camera);
    }

    const tmpDark = new THREE.Color();
    const tmpLight = new THREE.Color();

    const sampleStageColor = (
      out: THREE.Color,
      stages: [PaletteStageColors, PaletteStageColors, PaletteStageColors],
      channelIdx: 0 | 1 | 2,
      scrollProgress: number,
    ) => {
      if (scrollProgress <= 0.5) {
        const t = THREE.MathUtils.smoothstep(scrollProgress, 0.0, 0.5);
        out.lerpColors(stages[0][channelIdx], stages[1][channelIdx], t);
      } else {
        const t = THREE.MathUtils.smoothstep(scrollProgress, 0.5, 1.0);
        out.lerpColors(stages[1][channelIdx], stages[2][channelIdx], t);
      }
    };

    let viewportW = window.innerWidth;
    let viewportH = Math.max(window.innerHeight, 1);

    let targetScroll = 0;
    let currentScroll = 0;
    let lastScrollY = window.scrollY || 0;
    let scrollVelocity = 0;

    let targetPointerX = 0;
    let targetPointerY = 0;
    let currentPointerX = 0;
    let currentPointerY = 0;

    let targetLightMode = initialLight;
    let currentLightMode = initialLight;

    const updateScrollMetrics = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const maxScroll = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
      targetScroll = THREE.MathUtils.clamp(y / maxScroll, 0, 1);
      const deltaY = Math.abs(y - lastScrollY);
      lastScrollY = y;
      scrollVelocity = Math.min(scrollVelocity + deltaY * 0.0052, 2.6);
    };
    updateScrollMetrics();

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      targetPointerX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      targetPointerY = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    };

    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      targetPointerX = (t.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      targetPointerY = (t.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    };

    let contextLost = false;
    let fallbackCleanup: (() => void) | null = null;
    let fallbackTimer = 0;

    const onResize = () => {
      viewportW = window.innerWidth;
      viewportH = Math.max(window.innerHeight, 1);
      camera.aspect = viewportW / viewportH;
      camera.position.z = getBaseCamZ(viewportW);
      camera.updateProjectionMatrix();
      if (!contextLost && !activeGl.isContextLost()) {
        renderer.setSize(viewportW, viewportH);
      }
    };

    const syncTheme = () => {
      targetLightMode = document.body.classList.contains('light-mode') ? 1 : 0;
    };

    const themeObserver = new MutationObserver(syncTheme);
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

    window.addEventListener('scroll', updateScrollMetrics, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;

    function afterDraw(cb: () => void) {
      if (disposed || contextLost || activeGl.isContextLost()) return;
      const gl2 = activeGl as WebGL2RenderingContext;
      if (typeof gl2.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl2.flush();
      const poll = () => {
        if (disposed || contextLost || activeGl.isContextLost()) {
          if (sync) gl2.deleteSync(sync);
          return;
        }
        const state = sync && gl2.getSyncParameter(sync, gl2.SYNC_STATUS);
        if (state === gl2.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl2.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateScene(dt: number) {
      elapsed += dt;

      currentScroll = THREE.MathUtils.damp(currentScroll, targetScroll, 4.0, dt);
      scrollVelocity = THREE.MathUtils.damp(scrollVelocity, 0, 3.4, dt);
      currentPointerX = THREE.MathUtils.damp(currentPointerX, targetPointerX, 3.2, dt);
      currentPointerY = THREE.MathUtils.damp(currentPointerY, targetPointerY, 3.2, dt);
      currentLightMode = THREE.MathUtils.damp(currentLightMode, targetLightMode, 4.5, dt);

      const flowBoost = 1 + scrollVelocity * 1.65;
      const baseCamZ = getBaseCamZ(viewportW);

      camera.position.z =
        baseCamZ - Math.sin(currentScroll * Math.PI) * 0.85 - scrollVelocity * 0.14;
      camera.position.x = currentPointerX * 0.24;
      camera.position.y = currentPointerY * -0.18;
      camera.lookAt(0, 0, -2.0);

      for (const side of activeSides) {
        const { spec, group, layers } = side;

        const theta = currentScroll * Math.PI * 2 + spec.phase;
        const idleBreath = Math.sin(elapsed * 0.45 + spec.phase);

        const dynamicZ =
          spec.baseZ +
          Math.sin(currentScroll * Math.PI * 1.4 + spec.phase * 0.4) * spec.scrollDepthZ;
        const planeHalfW = getVisibleHalfWidth(viewportW, viewportH, dynamicZ);

        const anchorX = planeHalfW * spec.anchorXFactor;
        group.position.x =
          anchorX + Math.sin(currentScroll * Math.PI) * planeHalfW * spec.scrollArcX;
        group.position.y =
          spec.baseY + Math.sin(theta * 0.75) * spec.scrollShiftY + idleBreath * 0.18;
        group.position.z = dynamicZ;

        group.rotation.x =
          spec.baseRot[0] + Math.sin(theta * 0.65) * spec.scrollPitchX + currentPointerY * -0.08;
        group.rotation.y =
          spec.baseRot[1] +
          Math.sin(currentScroll * Math.PI * 1.4 + spec.phase * 0.5) * spec.scrollYawY +
          currentPointerX * 0.12;
        group.rotation.z =
          spec.baseRot[2] +
          Math.sin(currentScroll * Math.PI + spec.phase * 0.3) * spec.scrollRollZ +
          Math.sin(elapsed * 0.28 + spec.phase) * 0.025;

        const scalePulse = 1.0 + Math.sin(theta * 0.6) * 0.035 + scrollVelocity * 0.018;
        group.scale.setScalar(scalePulse);

        for (const layer of layers) {
          layer.flowAccum += dt * layer.spec.flowSpeed * flowBoost;
          const u = layer.material.uniforms;

          u.uTime.value = elapsed;
          u.uScroll.value = currentScroll;
          u.uFlow.value = layer.flowAccum;
          u.uScrollVel.value = scrollVelocity;
          u.uLightMode.value = currentLightMode;
          u.uPointer.value.set(currentPointerX, currentPointerY);
          u.uOpacity.value = THREE.MathUtils.lerp(
            layer.spec.opacityDark,
            layer.spec.opacityLight,
            currentLightMode,
          );

          sampleStageColor(tmpDark, layer.darkStages, 0, currentScroll);
          sampleStageColor(tmpLight, layer.lightStages, 0, currentScroll);
          u.uColorA.value.lerpColors(tmpDark, tmpLight, currentLightMode);

          sampleStageColor(tmpDark, layer.darkStages, 1, currentScroll);
          sampleStageColor(tmpLight, layer.lightStages, 1, currentScroll);
          u.uColorB.value.lerpColors(tmpDark, tmpLight, currentLightMode);

          sampleStageColor(tmpDark, layer.darkStages, 2, currentScroll);
          sampleStageColor(tmpLight, layer.lightStages, 2, currentScroll);
          u.uColorC.value.lerpColors(tmpDark, tmpLight, currentLightMode);
        }
      }
    }

    const tick = () => {
      if (disposed || contextLost || activeGl.isContextLost()) return;

      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (!document.hidden) {
        updateScene(dt);
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      if (prefersReducedMotion || disposed || contextLost) return;
      lastTime = performance.now();
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      clearTimeout(fallbackTimer);

      // If WebGL doesn't restore quickly, seamlessly activate the 2D silk fallback
      fallbackTimer = window.setTimeout(() => {
        if (!disposed && contextLost && !fallbackCleanup) {
          renderer.domElement.style.display = 'none';
          fallbackCleanup = mountCanvas2DSilkFallback(container, prefersReducedMotion);
        }
      }, 900);
    };

    const onContextRestored = () => {
      if (disposed) return;
      clearTimeout(fallbackTimer);
      if (fallbackCleanup) {
        fallbackCleanup();
        fallbackCleanup = null;
      }
      renderer.domElement.style.display = 'block';
      contextLost = false;
      renderer.setSize(viewportW, viewportH);
      updateScene(0.016);
      renderer.render(scene, camera);
      startLoop();
    };

    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    updateScene(0.016);
    renderer.render(scene, camera);
    startLoop();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      clearTimeout(fallbackTimer);
      if (fallbackCleanup) {
        fallbackCleanup();
        fallbackCleanup = null;
      }
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored, false);
      themeObserver.disconnect();
      window.removeEventListener('scroll', updateScrollMetrics);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('resize', onResize);

      for (const side of activeSides) {
        for (const layer of side.layers) {
          layer.geometry.dispose();
          layer.material.dispose();
        }
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="absolute inset-0 z-0 pointer-events-none" aria-hidden="true" />;
}

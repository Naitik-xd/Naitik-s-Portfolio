import { useEffect, useRef } from 'react';

type DepthLayer = 'far' | 'mid' | 'near';

interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  aspect: number;
  layer: DepthLayer;
  rotation: number;
  rotationSpeed: number;
  flipPhase: number;
  flipSpeed: number;
  tiltPhase: number;
  tiltSpeed: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmplitude: number;
  baseAlpha: number;
  shadeIndex: number;
  notchDepth: number;
  ephemeral: boolean;
}

interface PaletteShade {
  tip: string;
  mid: string;
  base: string;
  vein: string;
  glow: string;
}

const DARK_SHADES: PaletteShade[] = [
  {
    tip: '#ffb7d0',
    mid: '#ffd1e3',
    base: '#fff4f8',
    vein: 'rgba(255, 255, 255, 0.35)',
    glow: 'rgba(255, 183, 208, 0.42)',
  },
  {
    tip: '#ffa3c4',
    mid: '#ffc6db',
    base: '#fff0f6',
    vein: 'rgba(255, 255, 255, 0.3)',
    glow: 'rgba(255, 163, 196, 0.38)',
  },
  {
    tip: '#ffc8dd',
    mid: '#ffe2ee',
    base: '#ffffff',
    vein: 'rgba(255, 255, 255, 0.4)',
    glow: 'rgba(255, 200, 221, 0.35)',
  },
];

const LIGHT_SHADES: PaletteShade[] = [
  {
    tip: '#ec6b99',
    mid: '#f79bbf',
    base: '#ffe3ee',
    vein: 'rgba(255, 255, 255, 0.45)',
    glow: 'rgba(236, 107, 153, 0.25)',
  },
  {
    tip: '#f27aa5',
    mid: '#fbaec9',
    base: '#ffedf4',
    vein: 'rgba(255, 255, 255, 0.4)',
    glow: 'rgba(242, 122, 165, 0.22)',
  },
  {
    tip: '#e85d8e',
    mid: '#f58fb4',
    base: '#ffd9e8',
    vein: 'rgba(255, 255, 255, 0.38)',
    glow: 'rgba(232, 93, 142, 0.2)',
  },
];

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function getBasePetalCount(width: number): number {
  if (width < 640) return 16;
  if (width < 1024) return 24;
  return 34;
}

function getMaxBurstCount(width: number): number {
  if (width < 640) return 10;
  if (width < 1024) return 12;
  return 16;
}

function pickLayer(): DepthLayer {
  const r = Math.random();
  if (r < 0.4) return 'far';
  if (r < 0.85) return 'mid';
  return 'near';
}

function createPetal(
  width: number,
  height: number,
  spawnAtEdge: boolean,
  ephemeral = false,
): Petal {
  const layer = ephemeral && Math.random() < 0.65 ? 'mid' : pickLayer();
  let size: number;
  let speedY: number;
  let speedX: number;
  let baseAlpha: number;
  let swayAmplitude: number;

  if (layer === 'far') {
    size = rand(7.5, 11);
    speedY = rand(22, 38);
    speedX = rand(10, 22);
    baseAlpha = rand(0.24, 0.44);
    swayAmplitude = rand(12, 24);
  } else if (layer === 'mid') {
    size = rand(11.5, 17);
    speedY = rand(38, 62);
    speedX = rand(18, 34);
    baseAlpha = rand(0.46, 0.72);
    swayAmplitude = rand(22, 42);
  } else {
    size = rand(18.5, 25);
    speedY = rand(56, 84);
    speedX = rand(26, 46);
    baseAlpha = rand(0.28, 0.46);
    swayAmplitude = rand(30, 52);
  }

  let x: number;
  let y: number;

  if (ephemeral) {
    // Shaken loose from the upper canopy across the viewport width
    x = rand(-width * 0.08, width * 1.02);
    y = -size * 1.6 - rand(0, 32);
    speedY *= rand(1.12, 1.35);
    speedX *= rand(1.05, 1.3);
  } else if (spawnAtEdge) {
    // Spawn mostly along the top edge and occasionally from the upper-left edge for natural diagonal breeze
    if (Math.random() < 0.78) {
      x = rand(-width * 0.15, width * 1.05);
      y = -size * 2.5 - rand(0, 60);
    } else {
      x = -size * 2.5 - rand(0, 40);
      y = rand(-height * 0.1, height * 0.65);
    }
  } else {
    x = rand(-40, width + 40);
    y = rand(-40, height + 40);
  }

  return {
    x,
    y,
    vx: speedX,
    vy: speedY,
    size,
    aspect: rand(0.62, 0.78),
    layer,
    rotation: rand(0, Math.PI * 2),
    rotationSpeed: rand(-0.9, 0.9) * (ephemeral ? 1.35 : 1),
    flipPhase: rand(0, Math.PI * 2),
    flipSpeed: rand(1.1, 2.5) * (ephemeral ? 1.25 : 1),
    tiltPhase: rand(0, Math.PI * 2),
    tiltSpeed: rand(0.7, 1.8),
    swayPhase: rand(0, Math.PI * 2),
    swaySpeed: rand(0.65, 1.45),
    swayAmplitude,
    baseAlpha,
    shadeIndex: Math.floor(Math.random() * DARK_SHADES.length),
    notchDepth: rand(0.16, 0.26),
    ephemeral,
  };
}

function drawSakuraPetal(
  ctx: CanvasRenderingContext2D,
  petal: Petal,
  shade: PaletteShade,
  isLightMode: boolean,
) {
  const h = petal.size;
  const w = petal.size * petal.aspect;

  // 3D tumble illusion: scaleX oscillates through zero as the petal turns edge-on
  const flipCos = Math.cos(petal.flipPhase);
  const scaleX = (flipCos >= 0 ? 1 : -1) * (0.2 + 0.8 * Math.abs(flipCos));
  const scaleY = 0.62 + 0.38 * Math.abs(Math.sin(petal.tiltPhase));

  // Subtle light-catching modulation as the flat face turns toward the viewer
  const sheen = 0.78 + 0.22 * Math.abs(flipCos);
  const alpha = Math.min(0.85, petal.baseAlpha * sheen * (isLightMode ? 1.05 : 1));

  ctx.save();
  ctx.translate(petal.x, petal.y);
  ctx.rotate(petal.rotation);
  ctx.scale(scaleX, scaleY);
  ctx.globalAlpha = alpha;

  if (petal.layer === 'near') {
    ctx.shadowColor = shade.glow;
    ctx.shadowBlur = isLightMode ? 8 : 14;
  } else if (petal.layer === 'mid' && !isLightMode) {
    ctx.shadowColor = shade.glow;
    ctx.shadowBlur = 5;
  }

  const grad = ctx.createLinearGradient(0, -h * 0.55, 0, h * 0.55);
  grad.addColorStop(0, shade.tip);
  grad.addColorStop(0.58, shade.mid);
  grad.addColorStop(1, shade.base);

  const notchY = -h * (0.5 - petal.notchDepth);

  // Organic classic cherry blossom petal silhouette with delicate apical cleft
  ctx.beginPath();
  ctx.moveTo(0, h * 0.52);
  ctx.bezierCurveTo(
    -w * 0.78,
    h * 0.32,
    -w * 0.92,
    -h * 0.24,
    -w * 0.26,
    -h * 0.5,
  );
  ctx.quadraticCurveTo(-w * 0.08, -h * 0.52, 0, notchY);
  ctx.quadraticCurveTo(w * 0.08, -h * 0.52, w * 0.26, -h * 0.5);
  ctx.bezierCurveTo(
    w * 0.92,
    -h * 0.24,
    w * 0.78,
    h * 0.32,
    0,
    h * 0.52,
  );
  ctx.closePath();

  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle central vein highlight on mid & near petals
  if (petal.layer !== 'far') {
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.42);
    ctx.quadraticCurveTo(w * 0.05, 0, 0, notchY + h * 0.06);
    ctx.strokeStyle = shade.vein;
    ctx.lineWidth = Math.max(0.5, h * 0.035);
    ctx.stroke();
  }

  ctx.restore();
}

export default function SakuraRain() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isLightMode = document.body.classList.contains('light-mode');

    const resizeCanvas = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeCanvas();

    let petals: Petal[] = Array.from({ length: getBasePetalCount(width) }, () =>
      createPetal(width, height, false, false),
    );
    let ephemeralCount = 0;

    // Pointer breeze state (supports desktop mouse + mobile touch swipe)
    const pointer = {
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      active: false,
    };

    // Scroll-triggered "shaken branch" physics state
    let lastScrollY = window.scrollY;
    let targetScrollEnergy = 0;
    let scrollEnergy = 0;
    let scrollDir = 1; // +1 down, -1 up
    let burstAccumulator = 0;
    let lastTouchY: number | null = null;
    let lastTouchX: number | null = null;

    const addScrollImpulse = (deltaY: number) => {
      const absDelta = Math.abs(deltaY);
      if (absDelta < 0.5) return;

      const clampedDelta = Math.min(absDelta, 140);
      scrollDir = deltaY >= 0 ? 1 : -1;

      // Smoothly ramp up branch-shake energy (0..1)
      targetScrollEnergy = Math.min(1, targetScrollEnergy + clampedDelta / 150);

      // Accumulate scroll distance to shake loose temporary burst petals from the top canopy
      burstAccumulator += clampedDelta;
      const burstStep = width < 640 ? 58 : 72;
      const maxBurst = getMaxBurstCount(width);

      while (burstAccumulator >= burstStep) {
        burstAccumulator -= burstStep;
        if (ephemeralCount < maxBurst) {
          petals.push(createPetal(width, height, true, true));
          ephemeralCount++;
        } else {
          burstAccumulator = 0;
          break;
        }
      }
    };

    const handleScroll = () => {
      const currentY = window.scrollY;
      const delta = currentY - lastScrollY;
      lastScrollY = currentY;
      addScrollImpulse(delta);
    };

    const handleWheel = (e: WheelEvent) => {
      // Adds instant tactile feel even near top/bottom edge bounce
      addScrollImpulse(e.deltaY * 0.45);
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (pointer.active) {
        pointer.vx = Math.max(-40, Math.min(40, e.clientX - pointer.x));
        pointer.vy = Math.max(-40, Math.min(40, e.clientY - pointer.y));
      }
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const handleMouseLeave = () => {
      pointer.active = false;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        const touch = e.touches[0];
        lastTouchX = touch.clientX;
        lastTouchY = touch.clientY;
        pointer.x = touch.clientX;
        pointer.y = touch.clientY;
        pointer.vx = 0;
        pointer.vy = 0;
        pointer.active = true;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        const touch = e.touches[0];
        if (lastTouchY !== null && lastTouchX !== null) {
          const dy = lastTouchY - touch.clientY; // positive when swiping up (scrolling down)
          const dx = touch.clientX - lastTouchX;
          pointer.vx = Math.max(-40, Math.min(40, dx));
          pointer.vy = Math.max(-40, Math.min(40, touch.clientY - lastTouchY));
          // Slightly stronger sensitivity on touch so swiping feels responsive on mobile
          addScrollImpulse(dy * 0.75);
        }
        lastTouchX = touch.clientX;
        lastTouchY = touch.clientY;
        pointer.x = touch.clientX;
        pointer.y = touch.clientY;
        pointer.active = true;
      }
    };

    const handleTouchEnd = () => {
      lastTouchX = null;
      lastTouchY = null;
      pointer.active = false;
    };

    let resizeTimer: number | null = null;
    const handleResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeCanvas();
        const targetBase = getBasePetalCount(width);
        const basePetals = petals.filter((p) => !p.ephemeral);
        const burstPetals = petals
          .filter((p) => p.ephemeral)
          .slice(0, getMaxBurstCount(width));

        if (basePetals.length < targetBase) {
          while (basePetals.length < targetBase) {
            basePetals.push(createPetal(width, height, false, false));
          }
        } else if (basePetals.length > targetBase) {
          basePetals.length = targetBase;
        }

        ephemeralCount = burstPetals.length;
        petals = [...basePetals, ...burstPetals];
      }, 150);
    };

    const themeObserver = new MutationObserver(() => {
      isLightMode = document.body.classList.contains('light-mode');
    });
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
    });

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);

      if (document.hidden) {
        lastTime = now;
        return;
      }

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      // Smoothly ramp and decay branch-shake scroll energy
      scrollEnergy += (targetScrollEnergy - scrollEnergy) * Math.min(1, dt * 7.5);
      targetScrollEnergy *= Math.pow(0.24, dt);
      if (targetScrollEnergy < 0.004) targetScrollEnergy = 0;
      if (scrollEnergy < 0.002) scrollEnergy = 0;

      // Natural layered ambient wind gusts + scroll-triggered breeze surge
      const ambientWind =
        Math.sin(elapsed * 0.38) * 14 +
        Math.sin(elapsed * 0.92 + 1.4) * 7 +
        Math.cos(elapsed * 0.17) * 6;
      const scrollBreeze = scrollEnergy * 46 * (scrollDir >= 0 ? 1 : 0.72);
      const totalWind = ambientWind + scrollBreeze;

      // Decay pointer velocity gently
      pointer.vx *= 0.9;
      pointer.vy *= 0.9;

      ctx.clearRect(0, 0, width, height);
      const shades = isLightMode ? LIGHT_SHADES : DARK_SHADES;

      for (let i = petals.length - 1; i >= 0; i--) {
        const p = petals[i];
        const depthFactor = p.layer === 'far' ? 0.48 : p.layer === 'mid' ? 0.88 : 1.28;

        // Scroll energy boosts fall speed, breeze drift, and 3D flutter spin naturally
        const speedMultiplier = 1 + scrollEnergy * 1.45 * depthFactor;
        const spinMultiplier = 1 + scrollEnergy * 1.55;

        p.swayPhase += p.swaySpeed * spinMultiplier * dt;
        p.flipPhase += p.flipSpeed * spinMultiplier * dt;
        p.tiltPhase += p.tiltSpeed * spinMultiplier * dt;
        p.rotation += (p.rotationSpeed * spinMultiplier + totalWind * 0.012) * dt;

        const swayX =
          Math.cos(p.swayPhase) * p.swayAmplitude * (1 + scrollEnergy * 0.45);
        // Scrolling up adds a gentle fluttering swirl while still accelerating blossoms downward
        const flutterLift =
          Math.sin(p.swayPhase * 1.45) *
          (7 + scrollEnergy * (scrollDir < 0 ? 18 : 9)) *
          depthFactor;

        p.x += (p.vx * (1 + scrollEnergy * 0.5) + totalWind * depthFactor + swayX * 0.55) * dt;
        p.y += (p.vy * speedMultiplier + flutterLift) * dt;

        // Gentle interactive cursor / touch breeze
        if (pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          const radius = 135;
          if (distSq > 1 && distSq < radius * radius) {
            const dist = Math.sqrt(distSq);
            const force = (1 - dist / radius) * depthFactor;
            p.x += ((dx / dist) * 28 * force + pointer.vx * 0.28 * force) * dt * 3;
            p.y += ((dy / dist) * 18 * force + pointer.vy * 0.2 * force) * dt * 3;
            p.rotation += force * 1.4 * dt;
          }
        }

        // Handle off-screen petals: burst petals retire naturally, base petals respawn
        const margin = p.size * 3 + 30;
        if (p.y > height + margin || p.x > width + margin || p.x < -margin * 2.5) {
          if (p.ephemeral) {
            petals.splice(i, 1);
            ephemeralCount = Math.max(0, ephemeralCount - 1);
          } else {
            petals[i] = createPetal(width, height, true, false);
          }
          continue;
        }

        drawSakuraPetal(ctx, p, shades[p.shadeIndex], isLightMode);
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        lastTime = performance.now();
        lastScrollY = window.scrollY;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('wheel', handleWheel, { passive: true });
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      themeObserver.disconnect();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none select-none"
    />
  );
}

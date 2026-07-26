/**
 * effects.js — Procedural FX engine (canvas 2D, deterministic).
 * Two effect targets:
 *   camera  → returns a virtual-camera transform {zoom,dx,dy,rot} applied to the WHOLE frame
 *   overlay → draws fullscreen visuals (particles, flash, speed lines, glow…)
 * Determinism: all randomness is seeded from (clip.id, particle index) so the
 * offline exporter renders EXACTLY what the preview shows — no flicker between runs.
 */
import { VIDEO, COLOR_GRADES } from '../config.js';

/* ---------------- seeded pseudo-random ---------------- */
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** n deterministic randoms for a clip (cached) */
const randCache = new Map();
function clipRands(clip, n) {
  const key = clip.id + ':' + n;
  let r = randCache.get(key);
  if (!r) {
    const rng = mulberry(hashStr(clip.id));
    r = Array.from({ length: n }, () => rng());
    randCache.set(key, r);
    if (randCache.size > 400) randCache.delete(randCache.keys().next().value);
  }
  return r;
}

const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

/* ============================================================
 * CAMERA DIRECTOR — virtual camera transform
 * Combines all active camera fx clips at time t.
 * intensity: clip.intensity 0..100 (default 60)
 * ============================================================ */
export function cameraState(fxClips, t) {
  let zoom = 1, dx = 0, dy = 0, rot = 0;
  for (const clip of fxClips) {
    if (t < clip.start || t >= clip.start + clip.duration) continue;
    const k = (t - clip.start) / Math.max(clip.duration, 0.01); // 0..1
    const I = (clip.intensity ?? 60) / 100;
    switch (clip.fx) {
      case 'shake': {
        // decaying deterministic shake (sin mix ≈ noise, stable per time)
        const seed = hashStr(clip.id) % 997;
        const decay = 1 - easeOut(k);
        const amp = 26 * I * decay;
        dx += Math.sin(t * 61 + seed) * amp + Math.sin(t * 127 + seed * 2) * amp * 0.5;
        dy += Math.cos(t * 53 + seed) * amp + Math.cos(t * 113 + seed * 3) * amp * 0.5;
        rot += Math.sin(t * 47 + seed) * 0.6 * I * decay;
        break;
      }
      case 'zoomPunch': zoom *= 1 + 0.18 * I * (1 - easeOut(k)); break;
      case 'zoomIn':    zoom *= 1 + 0.25 * I * easeInOut(k); break;
      case 'zoomOut':   zoom *= 1 + 0.25 * I * (1 - easeInOut(k)); break;
      case 'pushIn':    zoom *= 1 + 0.12 * I * k; break;
      case 'pullBack':  zoom *= 1 + 0.12 * I * (1 - k); break;
      case 'panLeft':   dx += VIDEO.width * 0.06 * I * easeInOut(k); zoom *= 1 + 0.08 * I; break;
      case 'panRight':  dx -= VIDEO.width * 0.06 * I * easeInOut(k); zoom *= 1 + 0.08 * I; break;
      case 'whipPan': {
        const w = Math.sin(k * Math.PI);
        dx += VIDEO.width * 0.4 * I * w * (hashStr(clip.id) % 2 ? 1 : -1);
        break;
      }
      case 'dutch': rot += 6 * I * Math.sin(k * Math.PI); zoom *= 1 + 0.06 * I; break;
    }
  }
  return { zoom, dx, dy, rot };
}

export function isCameraFx(fxId) {
  return ['shake','zoomPunch','zoomIn','zoomOut','pushIn','pullBack','panLeft','panRight','whipPan','dutch'].includes(fxId);
}

/* ============================================================
 * OVERLAY EFFECTS — fullscreen procedural visuals
 * ============================================================ */
export function drawOverlayFx(ctx, clip, t) {
  const W = VIDEO.width, H = VIDEO.height;
  const k = (t - clip.start) / Math.max(clip.duration, 0.01);
  if (k < 0 || k >= 1) return;
  const I = (clip.intensity ?? 60) / 100;
  const alphaMul = (clip.opacity ?? 100) / 100;
  ctx.save();
  switch (clip.fx) {
    case 'flash': {
      ctx.globalAlpha = Math.max(0, 1 - Math.abs(k - 0.15) * 3) * I * alphaMul;
      ctx.fillStyle = clip.color || '#ffffff';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'impactFrame': {
      // white flash + radial black slashes (anime impact)
      if (k < 0.5) {
        ctx.globalAlpha = (1 - k * 2) * alphaMul;
        ctx.fillStyle = k * clip.duration % 0.12 < 0.06 ? '#fff' : '#000';
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = k * clip.duration % 0.12 < 0.06 ? '#000' : '#fff';
        ctx.lineWidth = 6;
        const rands = clipRands(clip, 48);
        for (let i = 0; i < 24; i++) {
          const ang = rands[i] * Math.PI * 2;
          const r1 = Math.min(W, H) * (0.18 + rands[i + 24] * 0.1);
          ctx.beginPath();
          ctx.moveTo(W / 2 + Math.cos(ang) * r1, H / 2 + Math.sin(ang) * r1);
          ctx.lineTo(W / 2 + Math.cos(ang) * W, H / 2 + Math.sin(ang) * W);
          ctx.stroke();
        }
      }
      break;
    }
    case 'speedLines': {
      const rands = clipRands(clip, 120);
      ctx.globalAlpha = 0.75 * I * alphaMul * Math.sin(Math.min(k * 4, 1) * Math.PI / 2) * (k > 0.75 ? (1 - k) * 4 : 1);
      ctx.strokeStyle = clip.color || '#ffffff';
      for (let i = 0; i < 40; i++) {
        const ang = rands[i] * Math.PI * 2;
        const inner = Math.min(W, H) * (0.22 + rands[i + 40] * 0.18);
        const len = Math.min(W, H) * (0.25 + rands[i + 80] * 0.45) * (0.7 + 0.3 * Math.sin(t * 30 + i));
        ctx.lineWidth = 2 + rands[i + 40] * 5;
        ctx.beginPath();
        ctx.moveTo(W / 2 + Math.cos(ang) * inner, H / 2 + Math.sin(ang) * inner);
        ctx.lineTo(W / 2 + Math.cos(ang) * (inner + len), H / 2 + Math.sin(ang) * (inner + len));
        ctx.stroke();
      }
      break;
    }
    case 'shockwave': {
      const r = easeOut(k) * Math.max(W, H) * 0.75;
      ctx.globalAlpha = (1 - k) * I * alphaMul;
      ctx.strokeStyle = clip.color || '#aee6ff';
      ctx.lineWidth = 26 * (1 - k) + 4;
      ctx.beginPath();
      ctx.arc(clip.fxX ?? W / 2, clip.fxY ?? H / 2, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 8 * (1 - k) + 2;
      ctx.globalAlpha *= 0.6;
      ctx.beginPath();
      ctx.arc(clip.fxX ?? W / 2, clip.fxY ?? H / 2, r * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'glowPulse': {
      const pulse = 0.5 + 0.5 * Math.sin(t * 6 * Math.PI);
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, hexA(clip.color || '#ffd97a', 0.55 * I * pulse * alphaMul));
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'vignette': {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${0.7 * I * alphaMul})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'glitch': {
      const rands = clipRands(clip, 60);
      const step = Math.floor(t * 20);
      ctx.globalAlpha = 0.5 * I * alphaMul;
      for (let i = 0; i < 8; i++) {
        const rr = rands[(i + step) % 60];
        ctx.fillStyle = ['#f0f', '#0ff', '#ff0'][i % 3];
        ctx.fillRect(rr * W, ((rands[(i + step + 7) % 60])) * H, 80 + rr * 340, 4 + rr * 16);
      }
      break;
    }
    case 'sparkBurst': {
      const rands = clipRands(clip, 180);
      const cx = clip.fxX ?? W / 2, cy = clip.fxY ?? H / 2;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 60; i++) {
        const ang = rands[i] * Math.PI * 2;
        const speed = (0.4 + rands[i + 60] * 0.6) * Math.min(W, H) * 0.65 * I;
        const px = cx + Math.cos(ang) * speed * easeOut(k);
        const py = cy + Math.sin(ang) * speed * easeOut(k) + 260 * k * k; // gravity
        ctx.globalAlpha = (1 - k) * alphaMul;
        ctx.fillStyle = rands[i + 120] > 0.5 ? (clip.color || '#ffcf5c') : '#fff';
        const sz = (1 - k) * (3 + rands[i + 120] * 6);
        ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
      }
      break;
    }
    case 'energyAura': {
      const cx = clip.fxX ?? W / 2, cy = clip.fxY ?? H * 0.6;
      ctx.globalCompositeOperation = 'lighter';
      const rands = clipRands(clip, 90);
      for (let i = 0; i < 30; i++) {
        const ph = (t * (0.6 + rands[i] * 0.8) + rands[i + 30]) % 1;
        const px = cx + (rands[i + 60] - 0.5) * Math.min(W, H) * 0.5;
        const py = cy - ph * Math.min(W, H) * 0.5;
        ctx.globalAlpha = (1 - ph) * 0.6 * I * alphaMul * Math.min(k * 4, 1, (1 - k) * 4);
        ctx.fillStyle = clip.color || '#8a6bff';
        ctx.beginPath();
        ctx.arc(px, py, (1 - ph) * (6 + rands[i] * 14), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'lightning': {
      const step = Math.floor(t * 16);
      const rng = mulberry(hashStr(clip.id) + step);
      if (rng() < 0.55) {
        ctx.globalAlpha = (0.5 + rng() * 0.5) * I * alphaMul;
        ctx.strokeStyle = clip.color || '#dcefff';
        ctx.lineWidth = 3 + rng() * 5;
        ctx.shadowColor = '#9cd0ff'; ctx.shadowBlur = 22;
        let x = W * (0.2 + rng() * 0.6), y = 0;
        ctx.beginPath(); ctx.moveTo(x, y);
        while (y < H * (0.55 + rng() * 0.4)) {
          x += (rng() - 0.5) * 160; y += 40 + rng() * 90;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
        // sky flash
        ctx.globalAlpha *= 0.25;
        ctx.fillStyle = '#cfe6ff';
        ctx.fillRect(0, 0, W, H);
      }
      break;
    }
    case 'rain': {
      const rands = clipRands(clip, 240);
      ctx.globalAlpha = 0.5 * I * alphaMul;
      ctx.strokeStyle = clip.color || '#9fc4e0';
      ctx.lineWidth = 2;
      for (let i = 0; i < 80; i++) {
        const spd = 1.6 + rands[i + 160] * 1.2;
        const px = ((rands[i] + t * 0.18) % 1) * W;
        const py = ((rands[i + 80] + t * spd) % 1) * H;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 8, py + 26 + rands[i + 160] * 16); ctx.stroke();
      }
      break;
    }
    case 'snow': {
      const rands = clipRands(clip, 240);
      ctx.globalAlpha = 0.8 * I * alphaMul;
      ctx.fillStyle = clip.color || '#f2f8ff';
      for (let i = 0; i < 70; i++) {
        const px = ((rands[i] + Math.sin(t * (0.4 + rands[i + 160] * 0.5) + i) * 0.04 + t * 0.02) % 1) * W;
        const py = ((rands[i + 80] + t * (0.06 + rands[i + 160] * 0.09)) % 1) * H;
        ctx.beginPath(); ctx.arc(px, py, 2 + rands[i + 160] * 4, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'dust': {
      const rands = clipRands(clip, 240);
      ctx.globalAlpha = 0.35 * I * alphaMul;
      ctx.fillStyle = clip.color || '#d8c8a8';
      for (let i = 0; i < 50; i++) {
        const px = ((rands[i] + t * (0.01 + rands[i + 160] * 0.03)) % 1) * W;
        const py = ((rands[i + 80] + Math.sin(t * 0.3 + i) * 0.02) % 1) * H;
        ctx.beginPath(); ctx.arc(px, py, 1.5 + rands[i + 160] * 3, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'lensFlare': {
      const cx = clip.fxX ?? W * 0.72, cy = clip.fxY ?? H * 0.2;
      const inten = Math.sin(Math.min(k * 3, 1, (1 - k) * 3) * Math.PI / 2) * I * alphaMul;
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(W, H) * 0.4);
      g.addColorStop(0, hexA('#fff8dd', 0.9 * inten));
      g.addColorStop(0.25, hexA(clip.color || '#ffe9a0', 0.4 * inten));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // streak
      ctx.globalAlpha = 0.5 * inten;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, cy - 2, W, 4);
      // ghost circles along the diagonal
      for (let i = 1; i <= 4; i++) {
        const gx = cx + (W / 2 - cx) * i * 0.55, gy = cy + (H / 2 - cy) * i * 0.55;
        ctx.globalAlpha = 0.2 * inten;
        ctx.beginPath(); ctx.arc(gx, gy, 14 + i * 12, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'lightRays': {
      ctx.globalCompositeOperation = 'lighter';
      const cx = clip.fxX ?? W / 2, cy = clip.fxY ?? -H * 0.1;
      const rands = clipRands(clip, 24);
      for (let i = 0; i < 12; i++) {
        const ang = Math.PI * (0.25 + rands[i] * 0.5) + Math.sin(t * 0.3 + i) * 0.03;
        const wdt = 30 + rands[i + 12] * 90;
        ctx.globalAlpha = 0.10 * I * alphaMul * (0.6 + 0.4 * Math.sin(t * 0.8 + i * 2));
        ctx.fillStyle = clip.color || '#fff3c4';
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate(ang - Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(-wdt / 4, 0); ctx.lineTo(wdt / 4, 0);
        ctx.lineTo(wdt, H * 1.6); ctx.lineTo(-wdt, H * 1.6);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'comicPop': {
      // comic star burst behind center
      const cx = clip.fxX ?? W / 2, cy = clip.fxY ?? H / 2;
      const s = popOvershoot(Math.min(k * 2.2, 1)) * Math.min(W, H) * 0.3 * (0.5 + I * 0.5);
      ctx.globalAlpha = alphaMul * (k > 0.7 ? (1 - k) / 0.3 : 1);
      ctx.translate(cx, cy);
      ctx.rotate(Math.sin(t * 2) * 0.06);
      ctx.fillStyle = clip.color || '#ffd400';
      starPath(ctx, 12, s, s * 0.62);
      ctx.fill();
      ctx.fillStyle = '#fff';
      starPath(ctx, 12, s * 0.75, s * 0.47);
      ctx.fill();
      break;
    }
    case 'filmBurn': {
      const g = ctx.createLinearGradient(0, 0, W, 0);
      const ph = Math.sin(Math.min(k * 2, 1, (1 - k) * 2) * Math.PI / 2);
      g.addColorStop(0, hexA('#ff5a1f', 0.55 * ph * I * alphaMul));
      g.addColorStop(0.5, hexA('#ffb35c', 0.2 * ph * I * alphaMul));
      g.addColorStop(1, hexA('#ff5a1f', 0.5 * ph * I * alphaMul));
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'motionBlur': {
      // fake directional blur: semi-transparent horizontal streaks of the frame edges
      ctx.globalAlpha = 0.4 * I * alphaMul;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      for (let i = 0; i < 14; i++) ctx.fillRect(0, (i / 14) * H, W, 2);
      break;
    }
  }
  ctx.restore();
}

export function isOverlayFx(fxId) { return !isCameraFx(fxId); }

/** Apply project color grade filter string (empty = none) */
export function gradeFilter(project) {
  const g = COLOR_GRADES[project?.colorGrade || 'none'];
  return g?.filter || '';
}

/* ---------------- helpers ---------------- */
function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}
function starPath(ctx, points, outer, inner) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}
function popOvershoot(k) {
  const c = 1.70158 * 1.3;
  return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2);
}

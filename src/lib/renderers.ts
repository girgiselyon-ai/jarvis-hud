import { runtime, resizeCanvasToDisplaySize } from './runtime';

/**
 * CANVAS 1: audio-reactive central Arc / AI core.
 * Ported 1:1 from the original single-file HUD, reading the shared runtime
 * instead of a global HUD_STATE object.
 */
export function renderArcCore(canvas: HTMLCanvasElement, timeMs: number): number {
  const ctx = canvas.getContext('2d');
  if (!ctx) return 0;
  const { width, height, dpr } = resizeCanvasToDisplaySize(canvas);
  const cx = width / 2;
  const cy = height / 2;
  const baseRadius = Math.min(width, height) * 0.31;
  const t = timeMs * 0.001;

  ctx.clearRect(0, 0, width, height);

  const binCount = 64;
  let energySum = 0;
  const freqData = runtime.freqData;

  if (runtime.audioMode === 'live' && runtime.analyser) {
    runtime.analyser.getByteFrequencyData(freqData);
    for (let i = 0; i < binCount; i++) energySum += freqData[i] / 255;
  } else {
    // Synthetic J.A.R.V.I.S. speech cadence bursts
    const speechEnvelope = runtime.isSpeaking
      ? 0.55 + 0.45 * Math.sin(t * 14) * Math.cos(t * 9.3)
      : 0.18 + 0.14 * Math.max(0, Math.sin(t * 2.1) * Math.sin(t * 5.7));

    for (let i = 0; i < binCount; i++) {
      const wave = Math.sin(i * 0.32 + t * 6.5) * Math.cos(i * 0.15 - t * 4.2);
      const val = Math.max(0.05, Math.min(1, Math.abs(wave) * speechEnvelope + runtime.manualPulse * 0.45));
      freqData[i] = Math.floor(val * 255);
      energySum += val;
    }
  }

  runtime.manualPulse *= 0.92;
  const avgEnergy = Math.min(1.2, energySum / binCount + runtime.manualPulse * 0.4);

  const { primary, primaryRgb, secondary, accent } = runtime.colors;

  ctx.save();
  ctx.translate(cx, cy);

  // 2. Ambient radial glow backdrop
  const pulseRadius = baseRadius * (1 + avgEnergy * 0.22);
  const bgGrad = ctx.createRadialGradient(0, 0, baseRadius * 0.15, 0, 0, pulseRadius * 1.45);
  bgGrad.addColorStop(0, `rgba(${primaryRgb}, ${0.28 + avgEnergy * 0.25})`);
  bgGrad.addColorStop(0.55, `rgba(${primaryRgb}, 0.07)`);
  bgGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.arc(0, 0, pulseRadius * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // 3. Orbiting holographic particle field
  runtime.particles.forEach((p) => {
    p.angle += p.speed * (1 + avgEnergy * 2.2);
    const r = baseRadius * p.radiusOffset * (1 + avgEnergy * 0.12);
    const px = Math.cos(p.angle) * r;
    const py = Math.sin(p.angle) * r;
    ctx.fillStyle = `rgba(${primaryRgb}, ${p.alpha})`;
    ctx.beginPath();
    ctx.arc(px, py, p.size * dpr, 0, Math.PI * 2);
    ctx.fill();
  });

  // 4. Outer segmented rotating telemetry ring
  ctx.save();
  ctx.rotate(t * 0.28);
  ctx.strokeStyle = `rgba(${primaryRgb}, 0.45)`;
  ctx.lineWidth = 2 * dpr;
  const outerR = baseRadius * 1.24;
  for (let i = 0; i < 6; i++) {
    const startA = (i * Math.PI) / 3 + 0.08;
    const endA = ((i + 1) * Math.PI) / 3 - 0.08;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, startA, endA);
    ctx.stroke();
  }
  ctx.restore();

  // 5. Counter-rotating precision tick ring
  ctx.save();
  ctx.rotate(-t * 0.45);
  const tickR = baseRadius * 1.1;
  const totalTicks = 48;
  for (let i = 0; i < totalTicks; i++) {
    const a = (i / totalTicks) * Math.PI * 2;
    const isMajor = i % 4 === 0;
    const len = (isMajor ? 9 : 4) * dpr;
    ctx.strokeStyle = isMajor ? primary : `rgba(${primaryRgb}, 0.35)`;
    ctx.lineWidth = (isMajor ? 2 : 1) * dpr;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (tickR - len), Math.sin(a) * (tickR - len));
    ctx.lineTo(Math.cos(a) * tickR, Math.sin(a) * tickR);
    ctx.stroke();
  }
  ctx.restore();

  // 5b. Six telemetry rings (each gets a different dash and speed) on a 3-6-9 rhythm
  for (let k = 0; k < 6; k++) {
    ctx.save();
    ctx.rotate((k % 2 === 0 ? 1 : -1) * t * (0.06 + k * 0.025));
    ctx.strokeStyle = `rgba(${primaryRgb}, ${0.10 + (k % 3) * 0.04})`;
    ctx.lineWidth = 1 * dpr;
    ctx.setLineDash([(3 + k) * dpr, (9 - k) * dpr]);
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius * (0.52 + k * 0.1), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.setLineDash([]);

  // 5c. Nine orbital nodes, 40 degrees apart; every third one is gold
  ctx.save();
  ctx.rotate(t * 0.12);
  const nodeR = baseRadius * 1.38;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const nx = Math.cos(a) * nodeR;
    const ny = Math.sin(a) * nodeR;
    const gold = i % 3 === 0;
    ctx.fillStyle = gold ? accent : `rgba(${primaryRgb}, 0.85)`;
    ctx.shadowColor = gold ? accent : primary;
    ctx.shadowBlur = 10 * dpr;
    ctx.beginPath();
    ctx.arc(nx, ny, (gold ? 4.5 : 3) * dpr * (1 + avgEnergy * 0.25), 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(${primaryRgb}, 0.12)`;
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * baseRadius * 1.27, Math.sin(a) * baseRadius * 1.27);
    ctx.lineTo(nx, ny);
    ctx.stroke();
  }
  ctx.restore();

  // 6. Audio-reactive radial frequency spectrum bars
  const specInnerR = baseRadius * 0.74;
  const maxBarLen = baseRadius * 0.36;
  for (let i = 0; i < binCount; i++) {
    const angle = (i / binCount) * Math.PI * 2 - Math.PI / 2;
    const norm = freqData[i] / 255;
    const barLen = 4 * dpr + norm * maxBarLen;
    const x1 = Math.cos(angle) * specInnerR;
    const y1 = Math.sin(angle) * specInnerR;
    const x2 = Math.cos(angle) * (specInnerR + barLen);
    const y2 = Math.sin(angle) * (specInnerR + barLen);
    ctx.strokeStyle = norm > 0.75 ? accent : primary;
    ctx.lineWidth = 2.4 * dpr;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // 7. Inner arc reactor core ring & harmonic pulse circle
  const coreR = baseRadius * (0.56 + avgEnergy * 0.08);
  ctx.strokeStyle = primary;
  ctx.lineWidth = 3 * dpr;
  ctx.shadowColor = primary;
  ctx.shadowBlur = 14 * dpr;
  ctx.beginPath();
  ctx.arc(0, 0, coreR, 0, Math.PI * 2);
  ctx.stroke();

  // Inner dark medallion backing for text contrast
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(3, 10, 18, 0.82)';
  ctx.beginPath();
  ctx.arc(0, 0, coreR * 0.92, 0, Math.PI * 2);
  ctx.fill();

  // Secondary inner dashed ring
  ctx.save();
  ctx.rotate(t * 0.9);
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 1.5 * dpr;
  ctx.setLineDash([6 * dpr, 5 * dpr]);
  ctx.beginPath();
  ctx.arc(0, 0, coreR * 0.84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  return avgEnergy;
}

/** CANVAS 2: mini tactical radar sweep. */
export interface RadarBlip { angle: number; dist: number; hot?: boolean; label?: string }
export function renderRadar(canvas: HTMLCanvasElement, timeMs: number, radarActive: boolean, blips?: RadarBlip[]): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height, dpr } = resizeCanvasToDisplaySize(canvas);
  const cx = width / 2;
  const cy = height / 2;
  const r = Math.min(cx, cy) - 3 * dpr;
  const sweepAngle = ((timeMs * 0.0022) % (Math.PI * 2)) as number;
  const { primary, primaryRgb, accent } = runtime.colors;

  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(0, 12, 20, 0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(${primaryRgb}, 0.28)`;
  ctx.lineWidth = 1 * dpr;
  [0.33, 0.66, 1].forEach((mult) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r * mult, 0, Math.PI * 2);
    ctx.stroke();
  });

  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  ctx.stroke();

  if (!radarActive) return;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(sweepAngle);
  const grad = ctx.createLinearGradient(0, 0, r, 0);
  grad.addColorStop(0, `rgba(${primaryRgb}, 0.45)`);
  grad.addColorStop(1, `rgba(${primaryRgb}, 0.02)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r, -0.45, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = primary;
  ctx.lineWidth = 1.5 * dpr;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(r, 0);
  ctx.stroke();
  ctx.restore();

  (blips ?? runtime.radarContacts).forEach((contact) => {
    const bx = cx + Math.cos(contact.angle) * (r * contact.dist);
    const by = cy + Math.sin(contact.angle) * (r * contact.dist);
    const diff = Math.abs(((sweepAngle - contact.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    const highlight = diff > 2.4 ? 1 : 0.45;
    ctx.fillStyle = highlight > 0.8 ? accent : primary;
    ctx.beginPath();
    ctx.arc(bx, by, 2.5 * dpr, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Sparkline renderer used by the FPS and heap telemetry cards. */
export function drawSparkline(canvas: HTMLCanvasElement, dataPoints: number[], maxVal: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height, dpr } = resizeCanvasToDisplaySize(canvas);
  const { primary, primaryRgb } = runtime.colors;

  ctx.clearRect(0, 0, width, height);
  if (dataPoints.length < 2) return;

  const stepX = width / (dataPoints.length - 1);
  ctx.beginPath();
  dataPoints.forEach((val, idx) => {
    const x = idx * stepX;
    const y = height - (Math.min(maxVal, Math.max(0, val)) / maxVal) * (height - 6 * dpr) - 3 * dpr;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });

  ctx.strokeStyle = primary;
  ctx.lineWidth = 1.6 * dpr;
  ctx.stroke();

  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
  fillGrad.addColorStop(0, `rgba(${primaryRgb}, 0.28)`);
  fillGrad.addColorStop(1, `rgba(${primaryRgb}, 0.0)`);
  ctx.fillStyle = fillGrad;
  ctx.fill();
}

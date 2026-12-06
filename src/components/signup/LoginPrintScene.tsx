import React, { useEffect, useRef } from 'react';

const CAPTIONS = [
  '9:00 AM · Customer uploads file & pays ₹40 online from home',
  'At the shop · Printout taken & kept safely on the Ready shelf',
  '12:30 PM · Boy walks into the shop at noon',
  'Instant handover · Picked from shelf with zero waiting!',
] as const;

const STEP_SHORT_LABELS = ['9 AM Home', 'Print & Store', 'Noon Arrive', 'Pickup'] as const;

const VIEW_W = 480;
const VIEW_H = 260;

interface LoginPrintSceneProps {
  step: number;
  onSelectStep?: (step: number) => void;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function solveTwoBoneIK(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  l1: number,
  l2: number,
  bendSign: number
): [number, number] {
  const dx = tx - sx;
  const dy = ty - sy;
  const dist = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.5);
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const baseAngle = Math.atan2(dy, dx);
  const angleOffset = Math.acos(cosA) * bendSign;
  return [
    sx + Math.cos(baseAngle + angleOffset) * l1,
    sy + Math.sin(baseAngle + angleOffset) * l1,
  ];
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawLimb(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  jx: number,
  jy: number,
  ex: number,
  ey: number,
  w1: number,
  w2: number,
  c1: string,
  c2: string
) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = c1;
  ctx.lineWidth = w1;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(jx, jy);
  ctx.stroke();

  ctx.strokeStyle = c2;
  ctx.lineWidth = w2;
  ctx.beginPath();
  ctx.moveTo(jx, jy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
}

function drawSneaker(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip ? -1 : 1, 1);
  ctx.rotate(angle);
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(-5, -3);
  ctx.quadraticCurveTo(3, -5, 11, -1);
  ctx.quadraticCurveTo(13, 2, 11, 4);
  ctx.lineTo(-5, 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  roundRectPath(ctx, -5.5, 2.6, 17, 2.4, 1.2);
  ctx.fill();
  ctx.restore();
}

function drawBundle(ctx: CanvasRenderingContext2D, x: number, y: number, rot = 0, scale = 1, showCheck = true) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.shadowColor = 'rgba(15,23,42,0.16)';
  ctx.shadowBlur = 5;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 0.9;
  roundRectPath(ctx, -14, -9, 28, 17, 2.2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(-13, -3);
  ctx.lineTo(13, -3);
  ctx.moveTo(-13, 2);
  ctx.lineTo(13, 2);
  ctx.stroke();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-4, -9);
  ctx.lineTo(-4, 8);
  ctx.moveTo(4, -9);
  ctx.lineTo(4, 8);
  ctx.stroke();
  if (showCheck) {
    ctx.fillStyle = '#2563eb';
    roundRectPath(ctx, -5, -6, 10, 10, 2.5);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-2.5, -1);
    ctx.lineTo(-0.5, 1.2);
    ctx.lineTo(2.8, -2.5);
    ctx.stroke();
  }
  ctx.restore();
}

/** 60fps panoramic HTML5 Canvas story: 9 AM Home Upload & ₹40 Pay -> Shop Print & Shelf -> Noon Instant Pickup */
const LoginPrintScene: React.FC<LoginPrintSceneProps> = ({ step, onSelectStep }) => {
  const safeStep = Math.min(3, Math.max(0, step));
  const caption = CAPTIONS[safeStep];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetStepRef = useRef(safeStep);

  useEffect(() => {
    targetStepRef.current = safeStep;
  }, [safeStep]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastTime = performance.now();
    let activeStep = targetStepRef.current;
    let stepElapsed = 0;

    const state = {
      camX: 210,
      camZoom: 1.03,
      noonMix: 0,
      keeperX: 640,
      keeperLeftHandX: 610,
      keeperLeftHandY: 160,
      keeperRightHandX: 665,
      keeperRightHandY: 160,
      keeperHeadRot: 0,
      bundleX: 735,
      bundleY: 148,
      shopBoyX: 915,
      shopBoyWalk: 0,
      shopBoyHandX: 875,
      shopBoyHandY: 168,
      homePaidPop: 0,
      handoverPop: 0,
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (targetStepRef.current !== activeStep) {
        activeStep = targetStepRef.current;
        stepElapsed = 0;
      } else {
        stepElapsed += dt;
      }

      const tSec = now / 1000;
      const camSmooth = prefersReduced ? 1 : 1 - Math.exp(-dt * 4.2);
      const limbSmooth = prefersReduced ? 1 : 1 - Math.exp(-dt * 7.5);

      let tCamX = 210;
      let tZoom = 1.03;
      let tNoon = 0;
      let tKeeperX = 640;
      let tKLX = 610;
      let tKLY = 160;
      let tKRX = 665;
      let tKRY = 160;
      let tKHead = 0;
      let tBundleX = 735;
      let tBundleY = 148;
      let tBoyX = 915;
      let tBoyWalk = 0;
      let tBoyHandX = 875;
      let tBoyHandY = 168;
      let tHomePaid = 0;
      let tHandoverPop = 0;

      if (activeStep === 0) {
        tCamX = 210;
        tZoom = 1.03;
        tNoon = 0;
        tHomePaid = prefersReduced ? 1 : clamp((stepElapsed - 0.5) / 0.6, 0, 1);
      } else if (activeStep === 1) {
        tCamX = 665;
        tZoom = 1.02;
        tNoon = 0.1;
        const p = prefersReduced ? 1 : clamp(stepElapsed / 2.2, 0, 1);
        if (p < 0.35) {
          tKeeperX = 675;
          tKRX = 720;
          tKRY = 148;
          tKLX = 650;
          tKLY = 162;
          tKHead = 0.08;
          tBundleX = 726;
          tBundleY = 146;
        } else {
          const lift = easeInOutCubic(clamp((p - 0.35) / 0.55, 0, 1));
          tKeeperX = lerp(675, 610, lift);
          tKLX = lerp(640, 560, lift);
          tKLY = lerp(148, 92, lift);
          tKRX = lerp(710, 568, lift);
          tKRY = lerp(148, 98, lift);
          tKHead = lerp(0.05, -0.08, lift);
          tBundleX = lerp(718, 535, lift);
          tBundleY = lerp(146, 86, lift) - Math.sin(lift * Math.PI) * 10;
        }
      } else if (activeStep === 2) {
        tCamX = 678;
        tZoom = 1.0;
        tNoon = 1;
        const wp = prefersReduced ? 1 : clamp(stepElapsed / 1.35, 0, 1);
        tKeeperX = 615;
        tKLX = 595;
        tKLY = 162;
        tKRX = 635;
        tKRY = 162;
        tKHead = 0.06;
        tBundleX = 535;
        tBundleY = 86;
        tBoyX = lerp(890, 725, easeInOutCubic(wp));
        tBoyWalk = wp < 0.96 && !prefersReduced ? 1 : 0;
        tBoyHandX = tBoyX - 24;
        tBoyHandY = 165;
      } else if (activeStep === 3) {
        tCamX = 648;
        tZoom = 1.04;
        tNoon = 1;
        tBoyX = 720;
        const hp = prefersReduced ? 1 : clamp(stepElapsed / 1.45, 0, 1);
        if (hp < 0.42) {
          const r = easeInOutCubic(hp / 0.42);
          tKeeperX = lerp(615, 608, r);
          tKLX = lerp(595, 558, r);
          tKLY = lerp(162, 92, r);
          tKRX = lerp(635, 566, r);
          tKRY = lerp(162, 96, r);
          tKHead = -0.08;
          tBundleX = 535;
          tBundleY = 86;
          tBoyHandX = tBoyX - 26;
          tBoyHandY = 164;
        } else {
          const h = easeInOutCubic((hp - 0.42) / 0.58);
          tKeeperX = lerp(608, 632, h);
          tKLX = lerp(558, 668, h);
          tKLY = lerp(92, 152, h);
          tKRX = lerp(566, 675, h);
          tKRY = lerp(96, 155, h);
          tKHead = 0.05;
          tBoyHandX = lerp(tBoyX - 26, 686, h);
          tBoyHandY = lerp(164, 154, h);
          tBundleX = lerp(542, 681, h);
          tBundleY = lerp(88, 150, h) - Math.sin(h * Math.PI) * 14;
          if (h > 0.72) tHandoverPop = clamp((h - 0.72) / 0.28, 0, 1);
        }
      }

      state.camX = lerp(state.camX, tCamX, camSmooth);
      state.camZoom = lerp(state.camZoom, tZoom, camSmooth);
      state.noonMix = lerp(state.noonMix, tNoon, camSmooth);
      state.keeperX = lerp(state.keeperX, tKeeperX, limbSmooth);
      state.keeperLeftHandX = lerp(state.keeperLeftHandX, tKLX, limbSmooth);
      state.keeperLeftHandY = lerp(state.keeperLeftHandY, tKLY, limbSmooth);
      state.keeperRightHandX = lerp(state.keeperRightHandX, tKRX, limbSmooth);
      state.keeperRightHandY = lerp(state.keeperRightHandY, tKRY, limbSmooth);
      state.keeperHeadRot = lerp(state.keeperHeadRot, tKHead, limbSmooth);
      state.bundleX = lerp(state.bundleX, tBundleX, limbSmooth);
      state.bundleY = lerp(state.bundleY, tBundleY, limbSmooth);
      state.shopBoyX = lerp(state.shopBoyX, tBoyX, limbSmooth);
      state.shopBoyWalk = lerp(state.shopBoyWalk, tBoyWalk, limbSmooth);
      state.shopBoyHandX = lerp(state.shopBoyHandX, tBoyHandX, limbSmooth);
      state.shopBoyHandY = lerp(state.shopBoyHandY, tBoyHandY, limbSmooth);
      state.homePaidPop = lerp(state.homePaidPop, tHomePaid, limbSmooth);
      state.handoverPop = lerp(state.handoverPop, tHandoverPop, limbSmooth);

      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const pxW = Math.round((canvas.clientWidth || VIEW_W) * dpr);
      const pxH = Math.round((canvas.clientHeight || VIEW_H) * dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      ctx.setTransform(pxW / VIEW_W, 0, 0, pxH / VIEW_H, 0, 0);
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);

      const blinkCycle = tSec % 4.0;
      const eyeScaleY = blinkCycle > 3.84 && blinkCycle < 3.96 ? 0.14 : 1;

      ctx.save();
      ctx.translate(VIEW_W / 2, VIEW_H / 2);
      ctx.scale(state.camZoom, state.camZoom);
      ctx.translate(-state.camX, -130);

      // ═══ HOME SCENE (x = 0 .. 424) — Transparent floating vignette ═══
      // Soft ambient floor shadow beneath sofa, boy, and side table
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      ctx.ellipse(250, 215, 165, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      // Floating soft sunlit wall silhouette behind window & sofa
      const homeBackdrop = ctx.createRadialGradient(195, 120, 20, 205, 125, 195);
      homeBackdrop.addColorStop(0, 'rgba(254, 243, 199, 0.42)');
      homeBackdrop.addColorStop(0.75, 'rgba(254, 249, 195, 0.14)');
      homeBackdrop.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = homeBackdrop;
      ctx.beginPath();
      ctx.arc(205, 125, 195, 0, Math.PI * 2);
      ctx.fill();

      roundRectPath(ctx, 34, 28, 86, 108, 7);
      const skyGrad = ctx.createLinearGradient(34, 28, 120, 136);
      skyGrad.addColorStop(0, '#bae6fd');
      skyGrad.addColorStop(1, '#fef9c3');
      ctx.fillStyle = skyGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.65)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(77, 28);
      ctx.lineTo(77, 136);
      ctx.moveTo(34, 82);
      ctx.lineTo(120, 82);
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(98, 52, 11, 0, Math.PI * 2);
      ctx.fill();

      const rayGrad = ctx.createLinearGradient(34, 136, 210, 225);
      rayGrad.addColorStop(0, 'rgba(254, 240, 138, 0.35)');
      rayGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(34, 136);
      ctx.lineTo(120, 136);
      ctx.lineTo(245, 218);
      ctx.lineTo(20, 218);
      ctx.closePath();
      ctx.fill();

      // Home Wall Clock (9 AM)
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(165, 52, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(165, 52);
      ctx.lineTo(165, 41);
      ctx.moveTo(165, 52);
      ctx.lineTo(156, 52);
      ctx.stroke();

      // Cozy Sofa
      ctx.fillStyle = '#d97706';
      roundRectPath(ctx, 122, 142, 155, 68, 12);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      roundRectPath(ctx, 136, 174, 128, 28, 8);
      ctx.fill();
      roundRectPath(ctx, 112, 164, 24, 48, 8);
      ctx.fill();
      roundRectPath(ctx, 262, 164, 24, 48, 8);
      ctx.fill();

      // Side Table + Coffee Mug + Books
      ctx.fillStyle = '#92400e';
      roundRectPath(ctx, 294, 174, 92, 8, 3);
      ctx.fill();
      ctx.fillRect(306, 182, 6, 36);
      ctx.fillRect(368, 182, 6, 36);
      ctx.fillStyle = '#ef4444';
      roundRectPath(ctx, 334, 166, 42, 8, 2);
      ctx.fill();
      ctx.fillStyle = '#14b8a6';
      roundRectPath(ctx, 337, 158, 36, 8, 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, 306, 158, 15, 16, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,0.65)';
      ctx.lineWidth = 1.4;
      for (let s = 0; s < 2; s++) {
        const syOff = (tSec * 12 + s * 6) % 12;
        ctx.save();
        ctx.globalAlpha = 1 - syOff / 12;
        ctx.beginPath();
        ctx.moveTo(311 + s * 5, 154 - syOff);
        ctx.quadraticCurveTo(308 + s * 5, 149 - syOff, 313 + s * 5, 144 - syOff);
        ctx.stroke();
        ctx.restore();
      }

      // Boy at Home
      {
        const bx = 200;
        const bob = Math.sin(tSec * 2) * 1.1;
        ctx.fillStyle = '#475569';
        roundRectPath(ctx, bx - 36, 170 + bob, 56, 14, 7);
        ctx.fill();
        ctx.fillStyle = '#334155';
        roundRectPath(ctx, bx - 12, 174 + bob, 44, 14, 7);
        ctx.fill();
        drawSneaker(ctx, bx + 26, 184 + bob, 0.25);

        const hGrad = ctx.createLinearGradient(0, 120 + bob, 0, 176 + bob);
        hGrad.addColorStop(0, '#3b82f6');
        hGrad.addColorStop(1, '#1d4ed8');
        ctx.fillStyle = hGrad;
        roundRectPath(ctx, bx - 19, 120 + bob, 40, 54, 12);
        ctx.fill();

        ctx.fillStyle = '#e8a56c';
        roundRectPath(ctx, bx - 4, 108 + bob, 10, 14, 4);
        ctx.fill();
        ctx.save();
        ctx.translate(bx + 1, 100 + bob);
        ctx.fillStyle = '#d99259';
        ctx.beginPath();
        ctx.arc(-13, 1, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e8a56c';
        roundRectPath(ctx, -14, -14, 28, 27, 13.5);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.moveTo(-15, -2);
        ctx.bezierCurveTo(-15, -15, -6, -19, 2, -19);
        ctx.bezierCurveTo(10, -19, 15, -13, 15, -3);
        ctx.quadraticCurveTo(9, -8, 1, -7);
        ctx.quadraticCurveTo(-8, -7, -15, -2);
        ctx.closePath();
        ctx.fill();
        for (const ex of [-2.5, 7.5]) {
          ctx.save();
          ctx.translate(ex, -1);
          ctx.scale(1, eyeScaleY);
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(0, 0, 1.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0.5, -0.5, 0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(ex, -1, 4.2, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(1.7, -1);
        ctx.lineTo(3.3, -1);
        ctx.stroke();
        ctx.strokeStyle = '#9a3412';
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-1, 5.5);
        ctx.quadraticCurveTo(4, 9.5, 9, 5.5);
        ctx.stroke();
        ctx.restore();

        const phoneX = bx + 28;
        const phoneY = 148 + bob;
        const [elX, elY] = solveTwoBoneIK(bx + 15, 134 + bob, phoneX - 4, phoneY + 4, 20, 18, 1);
        drawLimb(ctx, bx + 15, 134 + bob, elX, elY, phoneX - 4, phoneY + 4, 8, 5.5, '#2563eb', '#e8a56c');
        ctx.fillStyle = '#e8a56c';
        ctx.beginPath();
        ctx.arc(phoneX - 4, phoneY + 4, 3.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(phoneX, phoneY);
        ctx.fillStyle = '#0f172a';
        roundRectPath(ctx, -6, -11, 14, 23, 3);
        ctx.fill();
        ctx.fillStyle = '#3b82f6';
        roundRectPath(ctx, -4.5, -8.5, 11, 17, 1.5);
        ctx.fill();
        ctx.restore();

        // Dashed send trail + Floating PDF Document Icon with "₹40 Paid" badge underneath
        if (activeStep === 0 && state.homePaidPop > 0.05) {
          ctx.save();
          ctx.strokeStyle = 'rgba(59,130,246,0.55)';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.lineDashOffset = -tSec * 28;
          ctx.beginPath();
          ctx.moveTo(phoneX + 10, phoneY - 6);
          ctx.bezierCurveTo(280, 95, 345, 88, 412, 102);
          ctx.stroke();
          ctx.restore();

          const pop = easeOutBack(clamp(state.homePaidPop, 0, 1));
          const fly = !prefersReduced && stepElapsed > 1.0 ? ((stepElapsed - 1.0) * 0.6) % 1 : 0;
          const fx = lerp(phoneX + 20, 400, fly);
          const fy = lerp(phoneY - 22, 98, fly) - Math.sin(fly * Math.PI) * 18;
          ctx.save();
          ctx.translate(fx, fy);
          ctx.scale(pop * (1 - fly * 0.18), pop * (1 - fly * 0.18));
          ctx.globalAlpha = fly > 0.86 ? (1 - fly) / 0.14 : 1;

          // PDF Document Icon
          ctx.shadowColor = 'rgba(37,99,235,0.24)';
          ctx.shadowBlur = 9;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#3b82f6';
          ctx.lineWidth = 1.4;
          roundRectPath(ctx, -13, -24, 26, 30, 4.5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ef4444';
          roundRectPath(ctx, -9.5, -20, 19, 8, 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 5.5px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('PDF', 0, -15.8);
          ctx.fillStyle = '#64748b';
          roundRectPath(ctx, -8.5, -9, 17, 2.2, 1);
          ctx.fill();
          ctx.fillStyle = '#cbd5e1';
          roundRectPath(ctx, -8.5, -4.5, 13, 2, 1);
          ctx.fill();
          roundRectPath(ctx, -8.5, -0.5, 15, 2, 1);
          ctx.fill();

          // ₹40 Paid badge directly underneath
          ctx.shadowColor = 'rgba(16,185,129,0.28)';
          ctx.shadowBlur = 8;
          ctx.fillStyle = '#10b981';
          roundRectPath(ctx, -24, 10, 48, 15, 7.5);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 7.5px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✓ ₹40 Paid', 0, 18);
          ctx.restore();
        }
      }

      // ═══ PRINT & XEROX SHOP (x = 436 .. 940) — Transparent floating vignette ═══
      const shopGlow = ctx.createRadialGradient(665, 130, 30, 665, 135, 235);
      shopGlow.addColorStop(0, state.noonMix > 0.5 ? 'rgba(254, 243, 199, 0.34)' : 'rgba(219, 234, 254, 0.30)');
      shopGlow.addColorStop(0.75, 'rgba(241, 245, 249, 0.12)');
      shopGlow.addColorStop(1, 'rgba(241, 245, 249, 0)');
      ctx.fillStyle = shopGlow;
      ctx.beginPath();
      ctx.arc(665, 135, 235, 0, Math.PI * 2);
      ctx.fill();

      // Soft ambient ground shadow under counter, Xerox machine, and boy
      ctx.fillStyle = 'rgba(100, 116, 139, 0.16)';
      ctx.beginPath();
      ctx.ellipse(655, 228, 200, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      roundRectPath(ctx, 795, 22, 96, 174, 6);
      const doorGrad = ctx.createLinearGradient(795, 22, 891, 196);
      doorGrad.addColorStop(0, state.noonMix > 0.5 ? 'rgba(254, 240, 138, 0.65)' : 'rgba(219, 234, 254, 0.65)');
      doorGrad.addColorStop(1, 'rgba(255, 251, 235, 0.25)');
      ctx.fillStyle = doorGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (state.noonMix > 0.05) {
        ctx.save();
        ctx.globalAlpha = state.noonMix * 0.42;
        const noonBeam = ctx.createLinearGradient(860, 40, 680, 225);
        noonBeam.addColorStop(0, '#fef08a');
        noonBeam.addColorStop(1, 'rgba(254,240,138,0)');
        ctx.fillStyle = noonBeam;
        ctx.beginPath();
        ctx.moveTo(815, 190);
        ctx.lineTo(891, 190);
        ctx.lineTo(725, 235);
        ctx.lineTo(655, 235);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Shop Clock (9:05 AM -> 12:30 PM)
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(632, 48, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const hourAngle = lerp(-Math.PI * 0.95, Math.PI * 0.55, state.noonMix);
      const minAngle = lerp(-Math.PI * 0.4, Math.PI * 2.5, state.noonMix);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(632, 48);
      ctx.lineTo(632 + Math.cos(hourAngle) * 8, 48 + Math.sin(hourAngle) * 8);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(632, 48);
      ctx.lineTo(632 + Math.cos(minAngle) * 11, 48 + Math.sin(minAngle) * 11);
      ctx.stroke();

      // Ready Pickup Shelf + Blue Checkmark
      ctx.fillStyle = '#d97706';
      roundRectPath(ctx, 505, 62, 66, 40, 4);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      roundRectPath(ctx, 511, 68, 54, 28, 2);
      ctx.fill();
      ctx.fillStyle = '#2563eb';
      roundRectPath(ctx, 484, 72, 18, 18, 4);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(489, 81);
      ctx.lineTo(492, 84);
      ctx.lineTo(498, 77);
      ctx.stroke();

      ctx.fillStyle = '#f5d0a9';
      roundRectPath(ctx, 446, 152, 230, 36, 4);
      ctx.fill();

      // Shopkeeper
      {
        const kx = state.keeperX;
        const ky = 104;
        ctx.fillStyle = '#1e293b';
        roundRectPath(ctx, kx - 19, ky + 32, 38, 48, 10);
        ctx.fill();
        ctx.fillStyle = '#3b82f6';
        roundRectPath(ctx, kx + 4, ky + 48, 9, 4.5, 1.2);
        ctx.fill();

        ctx.fillStyle = '#c9885b';
        roundRectPath(ctx, kx - 5, ky + 21, 10, 13, 4);
        ctx.fill();
        ctx.save();
        ctx.translate(kx, ky + 13);
        ctx.rotate(state.keeperHeadRot);
        ctx.fillStyle = '#b9774b';
        ctx.beginPath();
        ctx.arc(-13, 0, 3, 0, Math.PI * 2);
        ctx.arc(13, 0, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c9885b';
        roundRectPath(ctx, -13, -14, 26, 27, 13);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.moveTo(-14, -2);
        ctx.bezierCurveTo(-14, -14, -7, -18, 0, -18);
        ctx.bezierCurveTo(7, -18, 14, -14, 14, -2);
        ctx.quadraticCurveTo(8, -8, 0, -8);
        ctx.quadraticCurveTo(-8, -8, -14, -2);
        ctx.closePath();
        ctx.fill();
        for (const ex of [-5, 6]) {
          ctx.save();
          ctx.translate(ex, -0.5);
          ctx.scale(1, eyeScaleY);
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0.5, -0.5, 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(ex, -0.5, 4, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(-1, -0.5);
        ctx.lineTo(2, -0.5);
        ctx.stroke();
        ctx.strokeStyle = '#7c2d12';
        ctx.lineWidth = 1.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-4, 6);
        ctx.quadraticCurveTo(0.5, 9.5, 5, 6);
        ctx.stroke();
        ctx.restore();

        const [leX, leY] = solveTwoBoneIK(kx - 15, ky + 42, state.keeperLeftHandX, state.keeperLeftHandY, 26, 25, -1);
        drawLimb(ctx, kx - 15, ky + 42, leX, leY, state.keeperLeftHandX, state.keeperLeftHandY, 7.5, 6, '#1e293b', '#c9885b');
        ctx.fillStyle = '#c9885b';
        ctx.beginPath();
        ctx.arc(state.keeperLeftHandX, state.keeperLeftHandY, 3.6, 0, Math.PI * 2);
        ctx.fill();

        const [reX, reY] = solveTwoBoneIK(kx + 15, ky + 42, state.keeperRightHandX, state.keeperRightHandY, 26, 25, 1);
        drawLimb(ctx, kx + 15, ky + 42, reX, reY, state.keeperRightHandX, state.keeperRightHandY, 7.5, 6, '#1e293b', '#c9885b');
        ctx.fillStyle = '#c9885b';
        ctx.beginPath();
        ctx.arc(state.keeperRightHandX, state.keeperRightHandY, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Counter + PC Monitor
      {
        ctx.save();
        ctx.shadowColor = 'rgba(15,23,42,0.12)';
        ctx.shadowBlur = 7;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = '#ffffff';
        roundRectPath(ctx, 468, 166, 206, 11, 4);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#c27849';
        roundRectPath(ctx, 474, 177, 194, 52, 4);
        ctx.fill();

        ctx.fillStyle = '#334155';
        roundRectPath(ctx, 512, 162, 26, 4, 2);
        ctx.fill();
        ctx.fillRect(522, 150, 6, 13);
        ctx.fillStyle = '#0f172a';
        roundRectPath(ctx, 488, 108, 72, 44, 5);
        ctx.fill();
        ctx.fillStyle = '#3b82f6';
        roundRectPath(ctx, 492, 112, 64, 36, 3);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        roundRectPath(ctx, 497, 117, 54, 16, 2.5);
        ctx.fill();
        ctx.fillStyle = activeStep >= 1 ? '#10b981' : '#94a3b8';
        ctx.beginPath();
        ctx.arc(544, 125, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        roundRectPath(ctx, 502, 121, 24, 2.5, 1);
        ctx.fill();
        ctx.fillStyle = '#94a3b8';
        roundRectPath(ctx, 502, 126, 16, 2, 1);
        ctx.fill();
      }

      // Commercial White Xerox Machine
      {
        const hum = activeStep === 1 && stepElapsed < 0.8 && !prefersReduced ? Math.sin(tSec * 24) * 0.7 : 0;
        ctx.save();
        ctx.translate(0, hum);
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        roundRectPath(ctx, 738, 146, 70, 68, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        roundRectPath(ctx, 742, 138, 52, 12, 2);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        roundRectPath(ctx, 738, 116, 70, 26, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1e293b';
        roundRectPath(ctx, 744, 120, 24, 10, 2);
        ctx.fill();
        ctx.fillStyle = activeStep === 1 ? '#38bdf8' : '#64748b';
        roundRectPath(ctx, 746, 122, 18, 6, 1);
        ctx.fill();
        ctx.restore();
      }

      // Boy walking in at Noon
      if (state.shopBoyX < 880) {
        const bx = state.shopBoyX;
        const walkPhase = tSec * 7.5;
        const bobY =
          state.shopBoyWalk * Math.abs(Math.sin(walkPhase)) * -3.5 +
          (1 - state.shopBoyWalk) * Math.sin(tSec * 2.2) * 1;
        const hipY = 186 + bobY;

        ctx.fillStyle = 'rgba(100,116,139,0.2)';
        ctx.beginPath();
        ctx.ellipse(bx, 228, 19, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        const strideAmp = 14 * state.shopBoyWalk;
        const bfX = bx + 5 - Math.sin(walkPhase + Math.PI) * strideAmp;
        const bfY = 223 - Math.max(0, Math.cos(walkPhase + Math.PI)) * 6 * state.shopBoyWalk;
        const ffX = bx - 5 - Math.sin(walkPhase) * strideAmp;
        const ffY = 223 - Math.max(0, Math.cos(walkPhase)) * 6 * state.shopBoyWalk;

        const [bkX, bkY] = solveTwoBoneIK(bx + 4, hipY, bfX, bfY, 19, 19, 1);
        drawLimb(ctx, bx + 4, hipY, bkX, bkY, bfX, bfY, 8.5, 7.5, '#334155', '#334155');
        drawSneaker(ctx, bfX, bfY, state.shopBoyWalk * 0.08, true);

        const [fkX, fkY] = solveTwoBoneIK(bx - 5, hipY, ffX, ffY, 19, 19, 1);
        drawLimb(ctx, bx - 5, hipY, fkX, fkY, ffX, ffY, 8.5, 7.5, '#475569', '#475569');
        drawSneaker(ctx, ffX, ffY, state.shopBoyWalk * -0.06, true);

        const hGrad = ctx.createLinearGradient(0, 144 + bobY, 0, 192 + bobY);
        hGrad.addColorStop(0, '#3b82f6');
        hGrad.addColorStop(1, '#1d4ed8');
        ctx.fillStyle = hGrad;
        roundRectPath(ctx, bx - 18, 144 + bobY, 34, 46, 10);
        ctx.fill();

        ctx.fillStyle = '#e8a56c';
        roundRectPath(ctx, bx - 5, 133 + bobY, 9, 13, 4);
        ctx.fill();
        ctx.save();
        ctx.translate(bx - 1, 126 + bobY);
        ctx.fillStyle = '#d99259';
        ctx.beginPath();
        ctx.arc(13, 1, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e8a56c';
        roundRectPath(ctx, -14, -13, 27, 26, 13);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.moveTo(14, -2);
        ctx.bezierCurveTo(14, -14, 6, -18, -2, -18);
        ctx.bezierCurveTo(-10, -18, -15, -12, -15, -3);
        ctx.quadraticCurveTo(-9, -8, -1, -7);
        ctx.quadraticCurveTo(8, -7, 14, -2);
        ctx.closePath();
        ctx.fill();
        for (const ex of [-7.5, 2.5]) {
          ctx.save();
          ctx.translate(ex, -0.5);
          ctx.scale(1, eyeScaleY);
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(0, 0, 1.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(-0.5, -0.5, 0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(ex, -0.5, 4.1, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(-3.4, -0.5);
        ctx.lineTo(-1.6, -0.5);
        ctx.stroke();
        ctx.strokeStyle = '#9a3412';
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-9, 5.5);
        ctx.quadraticCurveTo(-4, activeStep === 3 ? 10 : 8.5, 1, 5.5);
        ctx.stroke();
        ctx.restore();

        const bsX = bx - 13;
        const bsY = 154 + bobY;
        const bhX = state.shopBoyHandX;
        const bhY = state.shopBoyHandY + bobY;
        const [beX, beY] = solveTwoBoneIK(bsX, bsY, bhX, bhY, 24, 23, -1);
        drawLimb(ctx, bsX, bsY, beX, beY, bhX, bhY, 8.2, 5.4, '#2563eb', '#e8a56c');
        ctx.fillStyle = '#e8a56c';
        ctx.beginPath();
        ctx.arc(bhX, bhY, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }

      if (activeStep >= 1) {
        drawBundle(ctx, state.bundleX, state.bundleY, activeStep === 3 ? -0.05 : 0, 1, true);
      }

      if (activeStep === 3 && state.handoverPop > 0.05) {
        const sc = easeOutBack(clamp(state.handoverPop, 0, 1));
        ctx.save();
        ctx.translate(state.bundleX, state.bundleY - 26);
        ctx.scale(sc, sc);
        ctx.shadowColor = 'rgba(16,185,129,0.28)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#10b981';
        roundRectPath(ctx, -42, -11, 84, 22, 11);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 9px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓ Zero-Wait Pickup', 0, 0.5);
        ctx.restore();
      }

      ctx.restore();

      const pillText =
        activeStep === 0
          ? '🌅 9:00 AM · At Home'
          : activeStep === 1
            ? '🖨️ 9:05 AM · Stored Safe'
            : '☀️ 12:30 PM · Noon Pickup';
      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,0.12)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      roundRectPath(ctx, 12, 10, 134, 22, 11);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 9.5px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pillText, 79, 21.5);
      ctx.restore();

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className={`login-scene login-scene--step-${safeStep}`} role="img" aria-label={caption}>
      <div className="login-scene__canvas-wrap">
        <canvas ref={canvasRef} className="login-scene__canvas" />
      </div>

      <div
        className="login-scene__steps"
        role={onSelectStep ? 'tablist' : undefined}
        aria-label="Workflow steps"
      >
        {[0, 1, 2, 3].map((i) => {
          const isFilled = i <= safeStep;
          const isCurrent = i === safeStep;
          return onSelectStep ? (
            <button
              key={i}
              type="button"
              onClick={() => onSelectStep(i)}
              title={STEP_SHORT_LABELS[i]}
              aria-label={`Step ${i + 1}: ${CAPTIONS[i]}`}
              aria-selected={isCurrent}
              className={`login-scene__step-dot login-scene__step-btn${isFilled ? ' is-filled' : ''}${isCurrent ? ' is-current' : ''}`}
            />
          ) : (
            <span
              key={i}
              className={`login-scene__step-dot${isFilled ? ' is-filled' : ''}${isCurrent ? ' is-current' : ''}`}
            />
          );
        })}
      </div>

      <p key={safeStep} className="login-scene__caption">
        {caption}
      </p>
    </div>
  );
};

export default LoginPrintScene;

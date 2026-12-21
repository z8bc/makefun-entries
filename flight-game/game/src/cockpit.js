// First-person cockpit: airframe geometry around the pilot plus a live
// instrument panel painted on a canvas texture (attitude, airspeed,
// altimeter, heading, VSI, fuel, RPM, annunciators and switch labels).
// Built in aircraft-local coordinates (forward -Z, panel facing +Z) so
// main.js draws it with the same model matrix as the plane.
import { MeshBuilder, clamp } from './engine.js';

export const SWITCHES = [
  { id: 'light', label: 'LIGHT', key: 'Digit1' },
  { id: 'guns', label: 'GUNS', key: 'Digit2' },
  { id: 'strobe', label: 'STROBE', key: 'Digit3' },
  { id: 'smoke', label: 'SMOKE', key: 'Digit4' },
  { id: 'auto', label: 'AUTO', key: 'Digit5' },
  { id: 'sound', label: 'SOUND', key: 'Digit6' },
];
// Switch lever anchor points in aircraft-local space (panel lower row).
export const switchPos = (i) => [-0.95 + i * 0.38, 0.56, -1.60];

/** Cockpit shell: glareshield, pillars, consoles, stick, pedals, mirror. */
export function buildCockpit() {
  const b = new MeshBuilder();
  const DARK = [0.13, 0.14, 0.17], TRIM = [0.30, 0.22, 0.16],
    METAL = [0.42, 0.44, 0.48], RED = [0.72, 0.18, 0.14], CREAM = [0.90, 0.86, 0.78];
  // dashboard body + slim glareshield brow (low, so the view stays open)
  b.box([0, 0.78, -2.18], [1.26, 0.66, 0.24], DARK);
  b.box([0, 1.47, -2.02], [1.30, 0.035, 0.34], [0.10, 0.11, 0.13]);
  b.box([0, 1.36, -2.20], [1.30, 0.10, 0.24], DARK);
  // A-pillars sweeping up and back, canopy arch + centre spine
  for (const s of [-1, 1]) {
    const P = (x, y, z) => [x * s, y, z];
    b.quad(P(1.30, 1.42, -2.20), P(1.345, 1.42, -2.20), P(1.325, 3.28, 0.30), P(1.28, 3.28, 0.30), DARK);
    b.quad(P(1.30, 1.42, -2.20), P(1.28, 3.28, 0.30), P(1.325, 3.28, 0.30), P(1.345, 1.42, -2.20), DARK);
    // low side sills with cream trim (below the sight line)
    b.box([1.38 * s, 0.28, -0.7], [0.10, 0.55, 1.65], DARK);
    b.box([1.38 * s, 0.86, -0.7], [0.11, 0.045, 1.65], TRIM);
    // rudder pedals
    b.box([0.42 * s, -0.55, -2.10], [0.26, 0.34, 0.07], METAL);
  }
  b.box([0, 3.30, 0.35], [1.32, 0.05, 0.10], DARK);             // arch (behind eye line)
  b.box([0, 3.26, 0.85], [0.04, 0.035, 0.60], DARK);            // spine
  // centre console + stick with grip and red trigger
  b.box([0, -0.55, -1.15], [0.30, 0.42, 0.95], DARK);
  b.tube([0, 0.02, -1.05], 'y', 0.62, 0.06, 0.05, METAL, 8);
  b.box([0, 0.42, -1.05], [0.09, 0.22, 0.15], [0.08, 0.08, 0.10]);
  b.box([0, 0.54, -1.15], [0.05, 0.08, 0.05], RED, 0, 0.4);
  // left throttle quadrant (lever drawn separately, moves with throttle)
  b.box([-1.02, 0.02, -0.85], [0.20, 0.30, 0.85], DARK);
  b.box([-1.02, 0.34, -0.85], [0.18, 0.035, 0.80], METAL);
  // right console with map light + checklist card
  b.box([1.02, 0.02, -0.85], [0.20, 0.30, 0.85], DARK);
  b.box([1.02, 0.34, -0.95], [0.17, 0.025, 0.48], CREAM, 0, 0.25);
  b.box([0.88, 1.18, -1.95], [0.06, 0.06, 0.06], [1.0, 0.82, 0.45], 0, 1);
  // compass ball on the glareshield
  b.sphere([0, 1.56, -2.00], 0.085, [0.10, 0.16, 0.26], 12, 9, 1, [0.92, 0.92, 0.90], 0.15);
  return b;
}

/** Instrument panel quad (canvas texture), tilted slightly toward pilot. */
export function buildPanel() {
  const b = new MeshBuilder();
  const W = 1.22, top = 1.42, bot = 0.44, zT = -1.86, zB = -1.72;
  b.quadUV([-W, bot, zB], [W, bot, zB], [W, top, zT], [-W, top, zT],
    [[0, 1], [1, 1], [1, 0], [0, 0]], [1, 1, 1], 0.92);
  return b;
}

/** One toggle lever, pivot at origin, bat pointing +Y when on. */
export function buildSwitchLever() {
  const b = new MeshBuilder();
  b.tube([0, 0, 0], 'z', 0.10, 0.085, 0.085, [0.55, 0.57, 0.60], 8);
  b.tube([0, 0.14, 0.05], 'y', 0.30, 0.035, 0.05, [0.80, 0.82, 0.85], 6);
  b.sphere([0, 0.31, 0.05], 0.075, [0.95, 0.94, 0.92], 8, 6);
  return b;
}

/** Throttle lever, pivot at origin. */
export function buildThrottleLever() {
  const b = new MeshBuilder();
  b.tube([0, 0.22, 0], 'y', 0.5, 0.05, 0.04, [0.55, 0.57, 0.60], 6);
  b.box([0, 0.52, 0], [0.16, 0.11, 0.30], [0.10, 0.10, 0.12]);
  b.box([0, 0.60, 0], [0.17, 0.04, 0.31], [0.78, 0.20, 0.16]);
  return b;
}

// ------------------------------------------------------------ panel painting
export function makePanelCanvas() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  return c;
}

function dial(x, cx, cy, r, label) {
  const g = x.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.2, cx, cy, r);
  g.addColorStop(0, '#2c333e'); g.addColorStop(1, '#14181f');
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  x.lineWidth = 5; x.strokeStyle = '#4a525e'; x.stroke();
  x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,.14)';
  x.beginPath(); x.arc(cx, cy, r - 5, 0, 7); x.stroke();
  x.fillStyle = '#9fb2c4'; x.font = '600 17px system-ui'; x.textAlign = 'center';
  x.fillText(label, cx, cy + r * 0.52);
}
function needle(x, cx, cy, r, ang, color = '#ffb35c', w = 5) {
  x.save(); x.translate(cx, cy); x.rotate(ang);
  x.fillStyle = color;
  x.beginPath(); x.moveTo(-w / 2, r * 0.22); x.lineTo(w / 2, r * 0.22);
  x.lineTo(1.2, -r * 0.82); x.lineTo(-1.2, -r * 0.82); x.closePath(); x.fill();
  x.restore();
  x.fillStyle = '#dfe7ef'; x.beginPath(); x.arc(cx, cy, 7, 0, 7); x.fill();
  x.fillStyle = '#22282f'; x.beginPath(); x.arc(cx, cy, 3.5, 0, 7); x.fill();
}
function ticks(x, cx, cy, r, n, a0, a1, fmt) {
  x.fillStyle = '#cfe0ee'; x.strokeStyle = '#cfe0ee'; x.textAlign = 'center';
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n, major = i % 2 === 0;
    x.lineWidth = major ? 3.5 : 2;
    x.beginPath();
    x.moveTo(cx + Math.sin(a) * r * 0.86, cy - Math.cos(a) * r * 0.86);
    x.lineTo(cx + Math.sin(a) * r * (major ? 0.74 : 0.79), cy - Math.cos(a) * r * (major ? 0.74 : 0.79));
    x.stroke();
    if (fmt && major) {
      x.font = '700 19px system-ui';
      x.fillText(fmt(i), cx + Math.sin(a) * r * 0.60, cy - Math.cos(a) * r * 0.60 + 7);
    }
  }
}

/**
 * Paint the whole panel. d: {pitch, roll, altFt, speedKt, heading, vsFpm,
 * fuel, rpm, throttle, switches:[bool], warn, locked, missiles, targets,
 * rings, score}
 */
export function drawPanel(canvas, d) {
  const x = canvas.getContext('2d');
  const W = 1024, H = 512;
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#232a34'); bg.addColorStop(0.5, '#1a2029'); bg.addColorStop(1, '#12161d');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(255,255,255,.10)'; x.lineWidth = 3; x.strokeRect(6, 6, W - 12, H - 12);
  // screws
  x.fillStyle = '#59636f';
  for (const [sx, sy] of [[26, 26], [W - 26, 26], [26, H - 26], [W - 26, H - 26]]) {
    x.beginPath(); x.arc(sx, sy, 8, 0, 7); x.fill();
    x.strokeStyle = '#20262e'; x.lineWidth = 2.5;
    x.beginPath(); x.moveTo(sx - 5, sy); x.lineTo(sx + 5, sy); x.stroke();
  }
  // annunciators
  const ann = [
    ['STALL', d.warn === 'STALL', '#ff4633'],
    ['LOW FUEL', d.warn === 'LOW FUEL', '#ffb35c'],
    ['LOCK', d.locked, '#ff4633'],
    ['GUNS', d.switches[1], '#3ef2c0'],
  ];
  ann.forEach(([label, on, col], i) => {
    const ax = 330 + i * 96, ay = 40;
    x.fillStyle = on ? col : 'rgba(255,255,255,.07)';
    x.beginPath(); x.roundRect(ax, ay, 86, 30, 6); x.fill();
    x.fillStyle = on ? '#14100a' : 'rgba(200,215,230,.4)';
    x.font = '800 16px system-ui'; x.textAlign = 'center';
    x.fillText(label, ax + 43, ay + 21);
  });

  const A0 = -Math.PI * 0.78, A1 = Math.PI * 0.78;
  // airspeed
  dial(x, 128, 168, 96, 'KNOTS');
  ticks(x, 128, 168, 96, 12, A0, A1, (i) => String(i * 20));
  x.strokeStyle = '#3ef2c0'; x.lineWidth = 7;
  x.beginPath(); x.arc(128, 168, 82, A0 + (A1 - A0) * 0.18 - Math.PI / 2, A0 + (A1 - A0) * 0.62 - Math.PI / 2); x.stroke();
  needle(x, 128, 168, 96, A0 + (A1 - A0) * clamp(d.speedKt / 240, 0, 1));

  // attitude indicator
  const ax = 368, ay = 168, ar = 104;
  x.save(); x.beginPath(); x.arc(ax, ay, ar, 0, 7); x.clip();
  x.translate(ax, ay); x.rotate(-d.roll);
  const off = clamp(d.pitch, -0.7, 0.7) * 130;
  const sky = x.createLinearGradient(0, -ar, 0, off);
  sky.addColorStop(0, '#2e6db4'); sky.addColorStop(1, '#a8c8e4');
  x.fillStyle = sky; x.fillRect(-ar * 1.7, -ar * 1.7, ar * 3.4, ar * 1.7 + off);
  const gnd = x.createLinearGradient(0, off, 0, ar);
  gnd.addColorStop(0, '#8a6a3e'); gnd.addColorStop(1, '#54401f');
  x.fillStyle = gnd; x.fillRect(-ar * 1.7, off, ar * 3.4, ar * 1.7);
  x.fillStyle = '#fff'; x.fillRect(-ar * 1.7, off - 2, ar * 3.4, 4);
  x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 3;
  for (const dd of [-45, -22, 22, 45]) {
    x.beginPath(); x.moveTo(-30, off + dd * 1.35); x.lineTo(30, off + dd * 1.35); x.stroke();
  }
  x.restore();
  x.lineWidth = 6; x.strokeStyle = '#4a525e';
  x.beginPath(); x.arc(ax, ay, ar, 0, 7); x.stroke();
  x.strokeStyle = '#ffb35c'; x.lineWidth = 7; x.lineCap = 'round';
  x.beginPath(); x.moveTo(ax - 58, ay); x.lineTo(ax - 18, ay); x.lineTo(ax, ay + 14);
  x.lineTo(ax + 18, ay); x.lineTo(ax + 58, ay); x.stroke();
  x.fillStyle = '#fff'; x.beginPath(); x.arc(ax, ay, 5, 0, 7); x.fill();
  // bank pointer
  x.save(); x.translate(ax, ay); x.rotate(-d.roll);
  x.fillStyle = '#ffd76a';
  x.beginPath(); x.moveTo(0, -ar + 6); x.lineTo(-9, -ar + 24); x.lineTo(9, -ar + 24); x.closePath(); x.fill();
  x.restore();

  // altimeter (100 ft needle + 1000 ft needle + drum)
  dial(x, 608, 168, 96, 'ALT FT');
  ticks(x, 608, 168, 96, 10, 0, Math.PI * 2, (i) => String(i % 10));
  needle(x, 608, 168, 96, (d.altFt % 1000) / 1000 * Math.PI * 2, '#f2f6fa', 5);
  needle(x, 608, 168, 62, (d.altFt % 10000) / 10000 * Math.PI * 2, '#ffb35c', 8);
  x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.roundRect(608 - 44, 168 + 26, 88, 30, 5); x.fill();
  x.fillStyle = '#aef2d8'; x.font = '700 23px ui-monospace,monospace'; x.textAlign = 'center';
  x.fillText(String(Math.round(d.altFt)).padStart(5, '0'), 608, 168 + 49);

  // RPM + fuel stacked right
  dial(x, 800, 128, 66, 'RPM x100');
  ticks(x, 800, 128, 66, 10, A0, A1, (i) => String(i * 3));
  needle(x, 800, 128, 66, A0 + (A1 - A0) * clamp(d.rpm / 3000, 0, 1), '#f2f6fa', 4);
  dial(x, 800, 272, 58, 'FUEL');
  ticks(x, 800, 272, 58, 4, A0, A1, (i) => ['E', '', '½', '', 'F'][i]);
  needle(x, 800, 272, 58, A0 + (A1 - A0) * clamp(d.fuel / 100, 0, 1), d.fuel < 16 ? '#ff4633' : '#3ef2c0', 4);

  // VSI
  dial(x, 936, 168, 66, 'VSI');
  ticks(x, 936, 168, 66, 8, -Math.PI * 0.75, Math.PI * 0.75, (i) => String(Math.abs(i - 4)));
  needle(x, 936, 168, 66, clamp(d.vsFpm / 2000, -1, 1) * Math.PI * 0.75, '#f2f6fa', 4);

  // heading gyro bottom centre-left
  const hx = 368, hy = 368, hr = 78;
  dial(x, hx, hy, hr, 'HEADING');
  x.save(); x.translate(hx, hy); x.rotate(-d.heading * Math.PI / 180);
  const cards = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
  x.textAlign = 'center';
  cards.forEach((label, i) => {
    const a = i * Math.PI / 6;
    x.save(); x.rotate(a);
    x.fillStyle = label.length === 1 ? '#ffd76a' : '#cfe0ee';
    x.font = '800 24px system-ui';
    x.fillText(label, 0, -hr + 34);
    x.fillRect(-2, -hr + 6, 4, 14);
    x.restore();
  });
  x.restore();
  x.fillStyle = '#ffb35c';
  x.beginPath(); x.moveTo(hx, hy - hr + 2); x.lineTo(hx - 10, hy - hr + 22); x.lineTo(hx + 10, hy - hr + 22); x.closePath(); x.fill();
  needle(x, hx, hy, 40, 0, '#ffb35c', 6);
  x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.roundRect(hx - 40, hy + 34, 80, 30, 5); x.fill();
  x.fillStyle = '#aef2d8'; x.font = '700 23px ui-monospace,monospace';
  x.fillText(String(Math.round(d.heading)).padStart(3, '0') + '°', hx, hy + 57);

  // digital mission readout
  x.fillStyle = 'rgba(6,18,16,.72)'; x.beginPath(); x.roundRect(548, 300, 300, 112, 10); x.fill();
  x.strokeStyle = 'rgba(62,242,192,.4)'; x.lineWidth = 2; x.stroke();
  x.fillStyle = '#3ef2c0'; x.font = '700 21px ui-monospace,monospace'; x.textAlign = 'left';
  x.fillText('SCORE   ' + d.score, 572, 334);
  x.fillText('RINGS   ' + d.rings, 572, 366);
  x.fillText('TARGETS ' + d.targets, 572, 398);
  x.fillStyle = '#ffb35c';
  x.fillText('MSL ' + '●'.repeat(Math.max(0, d.missiles)), 720, 334);

  // throttle arc gauge
  dial(x, 128, 368, 78, 'THROTTLE');
  ticks(x, 128, 368, 78, 10, A0, A1, (i) => (i % 5 === 0 ? String(i * 10) : ''));
  needle(x, 128, 368, 78, A0 + (A1 - A0) * clamp(d.throttle, 0, 1), '#f2f6fa', 5);

  // switch row: labels + state lamps (levers are 3D, in front of panel)
  SWITCHES.forEach((sw, i) => {
    const sx = 512 + (switchPos(i)[0] / 1.22) * 512;
    const on = d.switches[i];
    x.fillStyle = on ? '#3ef2c0' : 'rgba(255,255,255,.14)';
    x.beginPath(); x.arc(sx, 452, 8, 0, 7); x.fill();
    if (on) { x.fillStyle = 'rgba(62,242,192,.25)'; x.beginPath(); x.arc(sx, 452, 15, 0, 7); x.fill(); }
    x.fillStyle = '#cfe0ee'; x.font = '700 17px system-ui'; x.textAlign = 'center';
    x.fillText(sw.label, sx, 492);
    x.fillStyle = 'rgba(159,178,196,.75)'; x.font = '600 14px system-ui';
    x.fillText(String(i + 1), sx, 432);
  });
  x.fillStyle = 'rgba(159,178,196,.8)'; x.font = '600 15px system-ui'; x.textAlign = 'left';
  x.fillText('SKY RING COURIER', 34, 40);
}

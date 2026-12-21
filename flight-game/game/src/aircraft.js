// The courier plane: a built-up low-poly aircraft — tapered fuselage,
// glass canopy, swept wings with red tips, tail feathers, spinning prop
// disc and navigation lights. Forward is -Z, wings span X.
import { MeshBuilder } from './engine.js';

const CREAM = [0.94, 0.90, 0.82], RED = [0.78, 0.16, 0.14], DARK = [0.16, 0.18, 0.22];
const GLASS = [0.10, 0.28, 0.42], METAL = [0.55, 0.58, 0.62];

export function buildAircraft() {
  const b = new MeshBuilder();
  // fuselage: three tapered sections nose -> tail
  b.tube([0, 0, -3.4], 'z', 3.4, 0.28, 1.02, RED, 12, 0, 0.92);       // cowling
  b.tube([0, 0.08, -0.4], 'z', 3.2, 1.02, 0.92, CREAM, 12, 0, 0.95);  // cabin
  b.tube([0, 0.22, 3.1], 'z', 4.2, 0.92, 0.30, CREAM, 12, 0, 0.9);    // tail cone
  b.tube([0, 0.34, 3.1], 'z', 4.2, 0.94, 0.32, RED, 12, 0, 0.42);     // cheatline stripe (squashed shell)
  // canopy bubble
  b.tube([0, 0.78, -0.7], 'z', 2.5, 0.18, 0.62, GLASS, 10, 0.18, 0.78);
  b.tube([0, 0.78, 0.95], 'z', 0.9, 0.62, 0.16, GLASS, 10, 0.18, 0.78);
  // main wing: centre + swept outer panels with dihedral, red tips
  const wing = (side) => {
    const y0 = 0.42, y1 = 1.05, x0 = 0.7 * side, x1 = 7.6 * side;
    const zr0 = 0.75, zf0 = -1.15, zr1 = 0.55, zf1 = -0.55, t = 0.13;
    const P = (x, y, z) => [x, y, z];
    b.quad(P(x0, y0 + t, zf0), P(x1, y1 + t, zf1), P(x1, y1 + t, zr1), P(x0, y0 + t, zr0), CREAM);
    b.quad(P(x0, y0 - t, zr0), P(x1, y1 - t, zr1), P(x1, y1 - t, zf1), P(x0, y0 - t, zf0), [0.82, 0.78, 0.70]);
    b.quad(P(x0, y0 + t, zf0), P(x0, y0 - t, zf0), P(x1, y1 - t, zf1), P(x1, y1 + t, zf1), RED);
    b.quad(P(x0, y0 - t, zr0), P(x0, y0 + t, zr0), P(x1, y1 + t, zr1), P(x1, y1 - t, zr1), DARK);
    // red tip cap + nav light
    b.box([x1 - 0.35 * side, y1, 0], [0.4, 0.16, 0.62], RED);
    b.box([x1 + 0.12 * side, y1, 0], [0.16, 0.16, 0.16], side < 0 ? [1, 0.15, 0.12] : [0.15, 1, 0.35], 0, 1);
  };
  wing(1); wing(-1);
  b.box([0, 0.45, -0.2], [0.85, 0.16, 1.0], CREAM);
  // tail: horizontal stabiliser + fin with red flash
  b.box([0, 0.55, 4.9], [2.7, 0.11, 0.72], CREAM);
  b.box([2.55, 0.55, 4.9], [0.3, 0.13, 0.72], RED);
  b.box([-2.55, 0.55, 4.9], [0.3, 0.13, 0.72], RED);
  const fin = [[0, 0.5, 5.6], [0, 0.5, 3.9], [0, 2.5, 4.7], [0, 2.5, 5.5]];
  for (const s of [-0.09, 0.09]) {
    const q = fin.map(([x, y, z]) => [x + s, y, z]);
    if (s < 0) b.quad(q[1], q[0], q[3], q[2], RED); else b.quad(q[0], q[1], q[2], q[3], RED);
  }
  b.box([0, 2.52, 5.1], [0.1, 0.14, 0.45], [1, 0.95, 0.9], 0, 1); // tail beacon
  // landing gear: legs + wheel spats
  for (const s of [-1, 1]) {
    b.tube([1.15 * s, -0.95, -0.7], 'y', 1.5, 0.13, 0.13, METAL, 6);
    b.tube([1.15 * s, -1.85, -0.7], 'x', 0.42, 0.52, 0.52, DARK, 10);
    b.box([1.15 * s, -1.55, -0.7], [0.26, 0.42, 0.85], RED);
  }
  b.tube([0, -0.8, -3.1], 'y', 1.1, 0.11, 0.11, METAL, 6);
  b.tube([0, -1.5, -3.1], 'x', 0.34, 0.4, 0.4, DARK, 10);
  // wing guns (twin barrels) + missile pylons under each wing
  for (const s of [-1, 1]) {
    b.tube([3.1 * s, 0.62, -1.55], 'z', 1.7, 0.11, 0.09, DARK, 6);
    b.box([3.1 * s, 0.66, -0.55], [0.30, 0.22, 0.85], METAL);
    b.box([4.9 * s, 0.28, -0.1], [0.16, 0.55, 1.5], METAL); // pylon fin
  }
  // exhaust stubs + intake
  b.box([0.62, -0.55, -3.9], [0.16, 0.16, 0.7], METAL);
  b.box([-0.62, -0.55, -3.9], [0.16, 0.16, 0.7], METAL);
  b.box([0, -0.72, -4.6], [0.5, 0.3, 0.5], DARK);
  return b;
}
// Propeller: two blades + translucent disc, spun around Z by the caller.
export function buildPropeller() {
  const b = new MeshBuilder();
  b.tube([0, 0, 0], 'z', 0.55, 0.34, 0.05, RED, 10);
  for (const s of [-1, 1]) {
    b.box([0, 1.35 * s, 0.05], [0.21, 1.35, 0.07], DARK);
    b.box([0, 2.45 * s, 0.05], [0.22, 0.28, 0.075], [0.98, 0.80, 0.25], 0, 0.3);
  }
  return b;
}
export function buildPropDisc() {
  const b = new MeshBuilder(), seg = 28;
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
    b.tri([0, 0, 0], [Math.cos(a0) * 2.75, Math.sin(a0) * 2.75, 0],
      [Math.cos(a1) * 2.75, Math.sin(a1) * 2.75, 0], [0.75, 0.80, 0.85], 0.1);
  }
  return b;
}

/** A homing missile: white body, red nose + fins, glowing motor. Nose -Z. */
export function buildMissile() {
  const b = new MeshBuilder();
  b.tube([0, 0, -0.4], 'z', 3.6, 0.34, 0.34, [0.93, 0.93, 0.95], 10);
  b.tube([0, 0, -2.75], 'z', 1.1, 0.02, 0.34, [0.85, 0.22, 0.16], 10);
  b.box([0, 0, -0.5], [0.36, 0.36, 0.5], [0.85, 0.22, 0.16]);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    b.box([dx * 0.55, dy * 0.55, 1.15], [dx ? 0.55 : 0.07, dy ? 0.55 : 0.07, 0.85], RED);
    b.box([dx * 0.42, dy * 0.42, -1.7], [dx ? 0.42 : 0.06, dy ? 0.42 : 0.06, 0.55], DARK);
  }
  b.tube([0, 0, 1.55], 'z', 0.35, 0.30, 0.20, [1.0, 0.72, 0.35], 8, 1); // motor glow
  return b;
}

/** A glowing tracer round: bright core streak along -Z. */
export function buildTracer() {
  const b = new MeshBuilder();
  b.box([0, 0, 0], [0.16, 0.16, 3.4], [1.0, 0.82, 0.42], 0, 1);
  b.box([0, 0, -3.2], [0.30, 0.30, 0.5], [1.0, 0.95, 0.80], 0, 1);
  return b;
}

/** What the pilot sees of their own plane: nose cowling + wings only
 *  (the full fuselage would block the instrument panel in first person). */
export function buildNoseAndWings() {
  const b = new MeshBuilder();
  b.tube([0, -0.58, -3.6], 'z', 3.6, 0.28, 0.98, RED, 12, 0, 0.92);
  b.tube([0, -0.52, -1.55], 'z', 1.1, 0.98, 0.94, CREAM, 12, 0, 0.95);
  b.box([0, -1.25, -4.6], [0.5, 0.3, 0.5], DARK);
  for (const s of [-1, 1]) {
    const y0 = 0.42, y1 = 1.05, x0 = 0.7 * s, x1 = 7.6 * s;
    const P = (x, y, z) => [x, y, z];
    b.quad(P(x0, y0 + 0.13, -1.15), P(x1, y1 + 0.13, -0.55), P(x1, y1 + 0.13, 0.55), P(x0, y0 + 0.13, 0.75), CREAM);
    b.quad(P(x0, y0 - 0.13, 0.75), P(x1, y1 - 0.13, 0.55), P(x1, y1 - 0.13, -0.55), P(x0, y0 - 0.13, -1.15), [0.82, 0.78, 0.70]);
    b.box([x1 - 0.35 * s, y1, 0], [0.4, 0.16, 0.62], RED);
    b.tube([3.1 * s, 0.62, -1.55], 'z', 1.7, 0.11, 0.09, DARK, 6); // gun barrel
    b.box([4.9 * s, 0.28, -0.1], [0.16, 0.55, 1.5], METAL);        // pylon
  }
  return b;
}

// World: a deterministic procedural island — terrain, sea, forest village,
// runway airfield, ring course and clouds. Everything is built into
// MeshBuilder geometry from engine.js; no assets, no randomness without a seed.
//
// Coordinate convention (matches engine.js / flight.js): +X east, +Y up,
// +Z south, so north is -Z and a yaw of 0 faces north. The runway lies
// north–south (heading 0) on the island's southern shore, so final approach
// comes in over the sea from the south.

import { MeshBuilder, clamp, lerp, norm } from './engine.js';

export const WORLD = 4200; // half-extent of the terrain square, in metres
export const RUNWAY = { x: 120, z: 980, y: 26, length: 620, width: 46, heading: 0 };

// ---------------------------------------------------------------- utilities

// Deterministic PRNG (mulberry32) so every build lays out identically.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const mixColor = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3] || 0, b[3] || 0, t)];
const shade = (c, f) => [clamp(c[0] * f, 0, 1), clamp(c[1] * f, 0, 1), clamp(c[2] * f, 0, 1)];

// Integer lattice hash -> [0, 1). Stable across runs and platforms.
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth value noise at lattice scale `freq` (cells per metre).
function valueNoise(x, z, freq) {
  const gx = x * freq, gz = z * freq;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
}

// ------------------------------------------------------------- terrain form

// Island footprint: an ellipse centred north of the runway so the southern
// shore (and the approach path) falls away to the sea.
const ISLAND = { cx: -200, cz: -450, rx: 2350, rz: 2050 };

/**
 * Ground height at (x, z). Two-octave value noise shaped by an elliptical
 * island falloff, flattened to RUNWAY.y around the airfield, then offset by
 * -14 so the seabed sits below the water plane (y = 0) and beaches emerge
 * just above it. The flatten target is pre-offset so the runway surface
 * itself lands exactly on RUNWAY.y.
 */
export function terrainHeight(x, z) {
  // Two octaves: broad massifs plus a finer detail octave.
  const n1 = valueNoise(x, z, 1 / 1150);
  const n2 = valueNoise(x + 5173, z - 2917, 1 / 340);
  const fbm = 0.68 * n1 + 0.32 * n2;

  // Island attenuation: 1 inland, easing to 0 at and beyond the coast.
  const ex = (x - ISLAND.cx) / ISLAND.rx;
  const ez = (z - ISLAND.cz) / ISLAND.rz;
  const d = Math.sqrt(ex * ex + ez * ez);
  const falloff = Math.pow(clamp(1 - d * d, 0, 1), 1.25);

  let h = falloff * (36 + 560 * Math.pow(fbm, 1.9));

  // Flatten the airfield plateau: full flat over the runway strip plus a
  // margin for aprons/houses, blending back to natural terrain over ~420 m.
  const dx = Math.max(Math.abs(x - RUNWAY.x) - (RUNWAY.width / 2 + 78), 0);
  const dz = Math.max(Math.abs(z - RUNWAY.z) - (RUNWAY.length / 2 + 95), 0);
  const away = Math.sqrt(dx * dx + dz * dz);
  h = lerp(RUNWAY.y + 14, h, smoothstep(0, 420, away));

  return h - 14;
}

// Slope magnitude (rise over run) from central differences.
function terrainSlope(x, z) {
  const e = 14;
  const gx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
  const gz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  return Math.sqrt(gx * gx + gz * gz);
}

// ------------------------------------------------------------------- biomes

// Tints multiply the real grass photo (terrain shader mode), so grass
// entries stay near 1.0; the mask (4th value, via emissive channel) says
// how much photo shows vs the flat biome colour (sand/rock/snow).
const BIOME = {
  seabed: [0.30, 0.42, 0.38, 0],
  sand: [0.87, 0.76, 0.55, 0.06],
  grass: [0.98, 1.04, 0.92, 1],
  meadow: [1.10, 1.06, 0.82, 1],
  forest: [0.62, 0.78, 0.58, 0.92],
  rock: [0.46, 0.42, 0.40, 0.10],
  snow: [0.94, 0.96, 0.99, 0],
};

// Colour by height band and slope, blended at the boundaries so the island
// reads as sand -> grass -> forest -> rock -> snow with cliffs going rocky.
function biomeColor(h, slope, jitter) {
  let c;
  if (h < 1.5) c = mixColor(BIOME.seabed, BIOME.sand, smoothstep(-16, 1.5, h));
  else if (h < 7) c = mixColor(BIOME.sand, BIOME.grass, smoothstep(3.5, 7, h));
  else if (h < 62) c = mixColor(BIOME.meadow, BIOME.grass, smoothstep(7, 62, h));
  else if (h < 128) c = mixColor(BIOME.grass, BIOME.forest, smoothstep(62, 128, h));
  else if (h < 196) c = mixColor(BIOME.forest, BIOME.rock, smoothstep(128, 196, h));
  else c = mixColor(BIOME.rock, BIOME.snow, smoothstep(196, 252, h));

  // Steep ground sheds vegetation/soil and shows rock (snow clings only to
  // gentler high ground).
  const rocky = smoothstep(0.42, 0.95, slope);
  c = mixColor(c, BIOME.rock, h > 2 ? rocky * 0.85 : rocky * 0.3);
  if (h > 210) c = mixColor(c, BIOME.snow, (1 - rocky) * smoothstep(210, 268, h) * 0.9);

  const m = c[3] * (1 - rocky * 0.9);
  return [shade(c, 0.94 + jitter * 0.12), m];
}

// -------------------------------------------------------------- terrain mesh

/** 144x144-cell heightfield spanning [-WORLD, WORLD] on both axes. */
export function buildTerrain() {
  const N = 200;
  const step = (WORLD * 2) / N;
  const heights = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      heights[j * (N + 1) + i] = terrainHeight(-WORLD + i * step, -WORLD + j * step);
    }
  }

  const mb = new MeshBuilder();
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x0 = -WORLD + i * step, z0 = -WORLD + j * step;
      const x1 = x0 + step, z1 = z0 + step;
      const h00 = heights[j * (N + 1) + i];
      const h10 = heights[j * (N + 1) + i + 1];
      const h01 = heights[(j + 1) * (N + 1) + i];
      const h11 = heights[(j + 1) * (N + 1) + i + 1];
      const hAvg = (h00 + h10 + h01 + h11) / 4;
      // Slope from the grid itself: steepest edge gradient of the cell.
      const slope = Math.max(
        Math.abs(h10 - h00), Math.abs(h01 - h00),
        Math.abs(h11 - h10), Math.abs(h11 - h01),
      ) / step;
      const [color, grassMask] = biomeColor(hAvg, slope, hash2(i * 3 + 11, j * 5 + 7) * 0.7 + valueNoise(x0, z0, 1 / 130) * 0.3);
      // Winding chosen so face normals point up (+Y). UVs are world-planar
      // so the procedural ground-detail texture tiles seamlessly.
      const u = (x, z) => [x / 7, z / 7];
      const nrm = (ii, jj) => {
        const hl = heights[jj * (N + 1) + Math.max(ii - 1, 0)];
        const hr = heights[jj * (N + 1) + Math.min(ii + 1, N)];
        const hd = heights[Math.max(jj - 1, 0) * (N + 1) + ii];
        const hu = heights[Math.min(jj + 1, N) * (N + 1) + ii];
        return norm([-(hr - hl) / (2 * step), 1, -(hu - hd) / (2 * step)]);
      };
      mb.quadUVN(
        [x0, h00, z0], [x0, h01, z1], [x1, h11, z1], [x1, h10, z0],
        [u(x0, z0), u(x0, z1), u(x1, z1), u(x1, z0)],
        color, grassMask,
        [nrm(i, j), nrm(i, j + 1), nrm(i + 1, j + 1), nrm(i + 1, j)],
      );
    }
  }
  return mb;
}

/** One large deep-teal plane at y = 0, well past the terrain edge. */
export function buildWater() {
  const mb = new MeshBuilder();
  const R = WORLD * 2.6, U = R / 34;
  mb.quadUV([-R, 0, -R], [-R, 0, R], [R, 0, R], [R, 0, -R],
    [[-U, -U], [-U, U], [U, U], [U, -U]], [0.05, 0.34, 0.40]);
  return mb;
}

// ------------------------------------------------------- forest and village

const TRUNK = [0.32, 0.21, 0.13];
const PINE = [
  [0.10, 0.34, 0.17],
  [0.13, 0.42, 0.20],
  [0.17, 0.50, 0.24],
];

// One three-tier pine: short trunk plus three stacked cones, widest lowest.
function addPine(mb, x, groundY, z, scale, tint) {
  const trunkH = 5.5 * scale;
  mb.tube([x, groundY + trunkH / 2 - 0.6, z], 'y', trunkH, 0.55 * scale, 0.38 * scale, shade(TRUNK, tint), 5);
  const tiers = [
    { r: 5.6, h: 10.5, y: 3.4 },
    { r: 4.2, h: 9.0, y: 8.6 },
    { r: 2.7, h: 7.6, y: 13.4 },
  ];
  for (let t = 0; t < tiers.length; t++) {
    const tier = tiers[t];
    mb.cone(
      [x, groundY + tier.y * scale, z],
      tier.r * scale, tier.h * scale,
      shade(PINE[t], tint), 6,
    );
  }
}

// Gabled roof prism: ridge along local Z, eaves overhanging the walls.
function addRoof(mb, cx, baseY, cz, halfW, halfD, rise, color, yaw) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const P = (x, y, z) => [cx + x * cy + z * sy, baseY + y, cz - x * sy + z * cy];
  const a = P(-halfW, 0, -halfD), b = P(halfW, 0, -halfD);
  const c = P(halfW, 0, halfD), d = P(-halfW, 0, halfD);
  const r0 = P(0, rise, -halfD), r1 = P(0, rise, halfD);
  mb.quad(a, d, r1, r0, color);       // west slope
  mb.quad(c, b, r0, r1, color);       // east slope
  mb.tri(b, a, r0, shade(color, 0.82)); // north gable
  mb.tri(d, c, r1, shade(color, 0.82)); // south gable
  mb.quad(a, b, c, d, shade(color, 0.7)); // underside (eaves shadow)
}

// White-walled, red-roofed cottage with lit windows, facing `yaw`.
function addHouse(mb, x, z, yaw, scale, rng) {
  const groundY = terrainHeight(x, z);
  const w = 11 * scale, d = 14 * scale, wallH = 7.5 * scale;
  const wall = [0.93, 0.90, 0.84];
  const roof = shade([0.62, 0.20, 0.15], 0.9 + rng() * 0.2);

  mb.box([x, groundY + wallH / 2 - 0.4, z], [w / 2, wallH / 2, d / 2], wall, yaw);
  addRoof(mb, x, groundY + wallH - 0.4, z, w / 2 + 1.1 * scale, d / 2 + 1.1 * scale, 4.6 * scale, roof, yaw);

  // Chimney with a pale cap.
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const local = (lx, ly, lz) => [x + lx * cy + lz * sy, groundY + ly, z - lx * sy + lz * cy];
  mb.box(local(w * 0.24, wallH + 3.4 * scale, -d * 0.22), [0.9 * scale, 2.6 * scale, 0.9 * scale], [0.55, 0.48, 0.44], yaw);

  // Bright emissive windows on both long walls and the front gable wall,
  // plus a dark door. Thin boxes sit just proud of the wall surface.
  const win = [1.0, 0.78, 0.42];
  for (const side of [-1, 1]) {
    for (const lz of [-d * 0.28, d * 0.28]) {
      mb.box(local(side * (w / 2 + 0.12), wallH * 0.58, lz),
        [0.14, 1.25 * scale, 1.05 * scale], win, yaw, 1);
    }
  }
  for (const lx of [-w * 0.26, w * 0.26]) {
    mb.box(local(lx, wallH * 0.58, d / 2 + 0.12),
      [1.05 * scale, 1.25 * scale, 0.14], win, yaw, 1);
  }
  mb.box(local(0, wallH * 0.32, d / 2 + 0.12),
    [1.1 * scale, wallH * 0.32, 0.14], [0.30, 0.19, 0.12], yaw);
}

/**
 * ~900 pines scattered over the island's green belt (never on the runway,
 * beach, cliffs or snowfield) plus a village of 14 cottages flanking the
 * runway, seven to a side, facing the strip.
 */
export function buildForest() {
  const mb = new MeshBuilder();
  const rng = mulberry32(0x5eed1234);

  // Cottages first so trees can keep clear of them.
  const houses = [];
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const row = Math.floor(i / 2); // 0..6 along the strip
    const x = RUNWAY.x + side * (82 + rng() * 14);
    const z = RUNWAY.z - RUNWAY.length / 2 + 58 + row * 84 + (rng() - 0.5) * 18;
    const yaw = side < 0 ? Math.PI / 2 : -Math.PI / 2; // face the runway
    const scale = 0.9 + rng() * 0.35;
    houses.push([x, z]);
    addHouse(mb, x, z, yaw, scale, rng);
  }

  let planted = 0;
  let attempts = 0;
  while (planted < 700 && attempts < 30000) {
    attempts++;
    // Rejection-sample inside the island ellipse, denser toward the middle.
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng());
    const x = ISLAND.cx + Math.cos(ang) * rad * ISLAND.rx * 0.97;
    const z = ISLAND.cz + Math.sin(ang) * rad * ISLAND.rz * 0.97;

    const h = terrainHeight(x, z);
    if (h < 5 || h > 148) continue;                    // beach / snowfield
    if (terrainSlope(x, z) > 0.62) continue;           // cliffs
    // Keep the airfield and its approach/departure fans clear.
    if (Math.abs(x - RUNWAY.x) < 150 && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 260) continue;
    let nearHouse = false;
    for (const [hx, hz] of houses) {
      if ((x - hx) * (x - hx) + (z - hz) * (z - hz) < 26 * 26) { nearHouse = true; break; }
    }
    if (nearHouse) continue;

    // Smaller, darker pines higher up; lush ones in the lowlands.
    const scale = (0.85 + rng() * 0.75) * lerp(1.15, 0.7, clamp(h / 148, 0, 1));
    addPine(mb, x, h - 0.5, z, scale, 0.82 + rng() * 0.36);
    planted++;
  }
  return mb;
}

// ------------------------------------------------------------------ airfield

const ASPHALT = [0.16, 0.165, 0.18];
const CONCRETE = [0.52, 0.53, 0.54];
const PAINT = [0.94, 0.94, 0.92];
const PAINT_YELLOW = [0.95, 0.72, 0.18];

/**
 * The full airfield: asphalt strip with centreline dashes, threshold bars
 * and edge lines, glowing edge lights, approach light bars beyond both
 * thresholds, a PAPI unit, a windsock and a control tower.
 */
export function buildRunway() {
  const mb = new MeshBuilder();
  const { x, z, y, length, width } = RUNWAY;
  const z0 = z - length / 2, z1 = z + length / 2; // north / south thresholds
  const top = y + 0.45;                            // slab surface height
  const paintY = top + 0.07;

  // Apron slab beside the strip, then the asphalt itself.
  mb.box([x + width / 2 + 34, y + 0.12, z], [34, 0.32, length * 0.34], CONCRETE);
  mb.box([x, y, z], [width / 2, 0.45, length / 2], ASPHALT);
  // Slightly lighter touchdown zones at each end.
  for (const end of [-1, 1]) {
    mb.box([x, top + 0.02, z + end * (length / 2 - 52)], [width / 2 - 3, 0.05, 46], shade(ASPHALT, 1.35));
  }

  // Centreline dashes.
  for (let dz = -length / 2 + 34; dz <= length / 2 - 34; dz += 44) {
    mb.box([x, paintY, z + dz], [0.85, 0.06, 13], PAINT);
  }
  // Edge lines.
  for (const side of [-1, 1]) {
    mb.box([x + side * (width / 2 - 1.6), paintY, z], [0.55, 0.06, length / 2 - 4], PAINT);
  }
  // Threshold "piano key" bars at both ends.
  for (const end of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const bx = x - width / 2 + 4.6 + i * ((width - 9.2) / 7);
      mb.box([bx, paintY, z + end * (length / 2 - 17)], [1.35, 0.06, 11], PAINT);
    }
    // Aiming-point bars a little further in.
    for (const side of [-1, 1]) {
      mb.box([x + side * width * 0.27, paintY, z + end * (length / 2 - 78)], [2.2, 0.06, 17], PAINT);
    }
  }
  // Taxiway centreline curving the eye from strip to apron.
  mb.box([x + width / 2 + 17, y + 0.5, z], [17, 0.05, 0.7], PAINT_YELLOW);

  // Edge lights: small glowing blocks on short posts along both edges,
  // green threshold lights across each end.
  const edgeLight = [1.0, 0.82, 0.45];
  for (let dz = -length / 2; dz <= length / 2; dz += 51.7) {
    for (const side of [-1, 1]) {
      const lx = x + side * (width / 2 + 2.4);
      mb.box([lx, y + 0.55, z + dz], [0.22, 0.55, 0.22], [0.25, 0.25, 0.27]);
      mb.box([lx, y + 1.35, z + dz], [0.55, 0.42, 0.55], edgeLight, 0, 1);
    }
  }
  for (const end of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const bx = x - width / 2 + 2 + i * ((width - 4) / 5);
      mb.box([bx, y + 1.1, z + end * (length / 2 + 1.6)], [0.6, 0.45, 0.6], [0.25, 1.0, 0.45], 0, 1);
    }
  }

  // Approach lights: a centreline row of glowing bars stepping out beyond
  // each threshold, on posts that follow the terrain down to the shore.
  for (const end of [-1, 1]) {
    for (let i = 1; i <= 7; i++) {
      const lz = z + end * (length / 2 + i * 42);
      const groundY = Math.max(terrainHeight(x, lz), 0.5);
      const barY = Math.max(y + 1.6 - i * 0.35, groundY + 1.6);
      mb.box([x, (groundY + barY) / 2, lz], [0.3, Math.max((barY - groundY) / 2, 0.4), 0.3], [0.3, 0.3, 0.32]);
      mb.box([x, barY, lz], [i === 4 ? 7.5 : 4.2, 0.4, 0.5], [1.0, 0.95, 0.85], 0, 1);
    }
  }

  // PAPI: four boxes left of the southern threshold (the landing end when
  // approaching from the sea) — two white, two red, all glowing.
  const papiZ = z1 - 92;
  for (let i = 0; i < 4; i++) {
    const px = x - width / 2 - 9 - i * 5.2;
    mb.box([px, y + 0.8, papiZ], [1.7, 0.8, 1.1], [0.18, 0.18, 0.2]);
    mb.box([px, y + 1.15, papiZ + 1.15], [1.45, 0.55, 0.18],
      i < 2 ? [1.0, 0.98, 0.94] : [1.0, 0.16, 0.12], 0, 1);
  }

  // Windsock east of the strip: striped pole, orange/white cone streaming
  // toward the east on a support arm.
  const wsx = x + width / 2 + 58, wsz = z + 150;
  const wsGround = terrainHeight(wsx, wsz);
  mb.tube([wsx, wsGround + 7, wsz], 'y', 14, 0.32, 0.26, [0.85, 0.85, 0.87], 8);
  mb.box([wsx, wsGround + 0.5, wsz], [2.6, 0.5, 2.6], CONCRETE);
  const sockY = wsGround + 13.6;
  const sockSegs = [
    { len: 3.4, r0: 1.55, r1: 1.28, c: [0.96, 0.45, 0.10] },
    { len: 3.2, r0: 1.28, r1: 1.02, c: [0.95, 0.94, 0.92] },
    { len: 3.0, r0: 1.02, r1: 0.74, c: [0.96, 0.45, 0.10] },
    { len: 2.8, r0: 0.74, r1: 0.42, c: [0.95, 0.94, 0.92] },
  ];
  let sockX = wsx + 0.4;
  for (const seg of sockSegs) {
    mb.tube([sockX + seg.len / 2, sockY, wsz], 'x', seg.len, seg.r0, seg.r1, seg.c, 10);
    sockX += seg.len;
  }

  // Control tower west of the apron: tapered shaft, glazed cab with a lit
  // interior band, roof slab, antenna and red beacon.
  const tx = x - width / 2 - 118, tz = z - 96;
  const tGround = terrainHeight(tx, tz);
  mb.box([tx, tGround + 1, tz], [13, 1, 13], CONCRETE);
  mb.tube([tx, tGround + 19, tz], 'y', 36, 6.4, 4.6, [0.88, 0.86, 0.82], 10);
  mb.box([tx, tGround + 33, tz], [5.6, 1.6, 5.6], [1.0, 0.8, 0.45], 0, 0.55); // lit band
  mb.box([tx, tGround + 39.5, tz], [8.6, 3.4, 8.6], [0.10, 0.22, 0.30], 0, 0.35); // glass cab
  mb.box([tx, tGround + 43.6, tz], [9.8, 0.8, 9.8], [0.55, 0.18, 0.14]); // roof
  mb.tube([tx, tGround + 50, tz], 'y', 12, 0.16, 0.05, [0.3, 0.3, 0.32], 6);
  mb.box([tx, tGround + 56.4, tz], [0.7, 0.7, 0.7], [1.0, 0.15, 0.12], 0, 1); // beacon

  return mb;
}

// --------------------------------------------------------------- ring course

/**
 * Twelve rings touring the island — west coast, around the north and east,
 * down the south-eastern shore — descending the whole way and finishing on
 * final approach to the runway from over the sea. Each ring's yaw faces the
 * next ring (the last faces the runway centre); yaw follows the engine
 * convention, 0 = north (-Z), forward = [sin(yaw), -cos(yaw)].
 */
export function ringCourse() {
  const pts = [
    [120, 1500, 300],
    [-300, 1060, 345],
    [-760, 600, 425],
    [-1010, 40, 525],
    [-780, -580, 635],
    [-180, -940, 715],
    [500, -840, 655],
    [940, -300, 540],
    [870, 350, 425],
    [480, 830, 305],
    [225, 1250, 215],
    [RUNWAY.x, 1540, 135],
  ];
  return pts.map(([px, pz, py], i) => {
    // Keep every ring comfortably clear of the terrain beneath it.
    const y = Math.max(py, terrainHeight(px, pz) + 90);
    const next = i + 1 < pts.length ? pts[i + 1] : [RUNWAY.x, RUNWAY.z];
    const yaw = Math.atan2(next[0] - px, -(next[1] - pz));
    return { pos: [px, y, pz], yaw, radius: 34, done: false };
  });
}

/**
 * A glowing double torus in the XY plane (facing ±Z; rotate by the ring's
 * yaw to face the course). Outer ring in `color`, inner ring lightened
 * toward white so the gate reads clearly at distance.
 */
export function buildRing(radius, color) {
  const mb = new MeshBuilder();
  mb.torus([0, 0, 0], radius, Math.max(radius * 0.05, 1.1), color, 48, 10, 1);
  mb.torus([0, 0, 0], radius * 0.8, Math.max(radius * 0.028, 0.65),
    mixColor(color, [1, 1, 1], 0.55), 44, 8, 1);
  return mb;
}

/**
 * A vertical glowing beacon pillar from y = 0 to `height`: a bright core
 * inside a wider, softer sheath (draw with alpha for a light-shaft look).
 */
export function buildPillar(height, color) {
  const mb = new MeshBuilder();
  mb.tube([0, height / 2, 0], 'y', height, 5.2, 5.2, color, 12, 0.55);
  mb.tube([0, height / 2, 0], 'y', height, 2.1, 2.1, mixColor(color, [1, 1, 1], 0.45), 10, 1);
  return mb;
}

// -------------------------------------------------------------------- clouds

/**
 * 44 soft cloud billboards scattered over the island and surrounding sea.
 * `drift` is a slow eastward speed in m/s for the caller to integrate.
 */
export function makeClouds() {
  const rng = mulberry32(0xc10d5eed);
  const clouds = [];
  for (let i = 0; i < 44; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * WORLD * 0.92;
    clouds.push({
      pos: [
        Math.cos(ang) * rad,
        540 + rng() * 380,
        Math.sin(ang) * rad,
      ],
      size: 190 + rng() * 300,
      alpha: 0.34 + rng() * 0.4,
      drift: 3.5 + rng() * 6,
    });
  }
  return clouds;
}

// ------------------------------------------------------- scenery dressing
// Animated set pieces: a lighthouse with a rotating beam, sailboats,
// ridge wind turbines and bird flocks. Static parts merge into one mesh;
// moving parts are small meshes the caller transforms each frame.

export const LIGHTHOUSE = { x: -900, z: 1350 };
export const TURBINES = [[-500, -1200], [700, -700], [-800, -400], [120, -1350]];
export const BOATS = [
  { x: 650, z: 1750, r: 260, speed: 0.020, phase: 0.4 },
  { x: -450, z: 1900, r: 320, speed: -0.016, phase: 2.1 },
  { x: 1450, z: 650, r: 300, speed: 0.018, phase: 4.0 },
  { x: -1600, z: 450, r: 280, speed: -0.021, phase: 1.2 },
  { x: 250, z: 2200, r: 380, speed: 0.014, phase: 5.3 },
];
export const FLOCKS = [
  { x: -600, y: 540, z: 900, r: 400, speed: 0.055, phase: 0 },
  { x: 820, y: 650, z: -520, r: 470, speed: -0.045, phase: 2.4 },
];

/** Static scenery: lighthouse tower, turbine towers, hangar, pier, props. */
export function buildScenery() {
  const mb = new MeshBuilder();
  // lighthouse: red/white bands, gallery, lamp room, cap
  const lx = LIGHTHOUSE.x, lz = LIGHTHOUSE.z, lg = Math.max(terrainHeight(lx, lz), 0);
  mb.tube([lx, lg + 3, lz], 'y', 7, 11, 9.5, [0.45, 0.43, 0.42], 12); // rock plinth
  const bands = [[0.94, 0.92, 0.88], [0.78, 0.18, 0.14], [0.94, 0.92, 0.88], [0.78, 0.18, 0.14], [0.94, 0.92, 0.88]];
  bands.forEach((c, i) => {
    const r0 = 7.6 - i * 0.62, r1 = 7.6 - (i + 1) * 0.62;
    mb.tube([lx, lg + 6 + i * 11 + 5.5, lz], 'y', 11, r0, r1, c, 14);
  });
  const topY = lg + 6 + 55;
  mb.tube([lx, topY + 1, lz], 'y', 2, 6.4, 6.4, [0.22, 0.23, 0.26], 14); // gallery
  mb.tube([lx, topY + 5.4, lz], 'y', 6.8, 4.3, 4.3, [1.0, 0.86, 0.55], 12, 1); // lamp
  mb.cone([lx, topY + 8.8, lz], 5.6, 5.5, [0.16, 0.17, 0.20], 12);
  mb.box([lx + 13, lg + 5, lz + 4], [7, 5, 6], [0.93, 0.90, 0.84]); // keeper cottage
  addRoof(mb, lx + 13, lg + 10, lz + 4, 8, 7, 4, [0.62, 0.20, 0.15], 0.4);
  LIGHTHOUSE.lampY = topY + 5.4;

  // wind turbine towers on the ridges
  for (const [tx, tz] of TURBINES) {
    const g = terrainHeight(tx, tz);
    mb.tube([tx, g + 34, tz], 'y', 68, 3.4, 2.0, [0.90, 0.91, 0.93], 10);
    mb.box([tx, g + 68.5, tz - 2], [3.2, 3.2, 9], [0.86, 0.87, 0.90]); // nacelle
  }

  // hangar + apron props east of the runway
  const hx = RUNWAY.x + 150, hz = RUNWAY.z - 150, hg = terrainHeight(hx, hz);
  mb.box([hx, hg + 13, hz], [34, 13, 46], [0.42, 0.50, 0.56]);
  mb.tube([hx, hg + 26, hz], 'z', 92, 34, 34, [0.50, 0.58, 0.64], 14, 0, 0.42); // arched roof
  mb.box([hx - 34.4, hg + 12, hz], [0.6, 12, 30], [0.16, 0.20, 0.24]); // door shadow
  for (let i = 0; i < 5; i++) mb.box([hx - 35, hg + 12, hz - 24 + i * 12], [0.4, 12, 0.8], [0.62, 0.68, 0.72]);
  const rng = mulberry32(0xbeef01);
  for (let i = 0; i < 14; i++) { // crates + fuel drums around the apron
    const cx = RUNWAY.x + 62 + rng() * 60, cz = RUNWAY.z - 260 + rng() * 520;
    if (rng() < 0.5) mb.box([cx, RUNWAY.y + 2.2, cz], [2.4, 2.2, 2.4], shade([0.55, 0.42, 0.26], 0.85 + rng() * 0.3), rng() * 3);
    else mb.tube([cx, RUNWAY.y + 2.4, cz], 'y', 4.8, 1.7, 1.7, rng() < 0.5 ? [0.72, 0.30, 0.16] : [0.25, 0.42, 0.55], 10);
  }
  // pier reaching into the sea south of the village, with lamp posts
  const px = RUNWAY.x - 260, pz = 1560;
  mb.box([px, 3.2, pz + 90], [7, 1.1, 95], [0.45, 0.34, 0.22]);
  for (let i = 0; i < 6; i++) {
    const lz2 = pz + 10 + i * 34;
    mb.tube([px + 6, 8, lz2], 'y', 9, 0.32, 0.26, [0.25, 0.25, 0.27], 6);
    mb.box([px + 6, 13, lz2], [0.9, 0.9, 0.9], [1.0, 0.82, 0.45], 0, 1);
    for (const side of [-1, 1]) mb.tube([px + side * 6.4, 0, lz2], 'y', 7, 0.8, 0.8, [0.36, 0.27, 0.18], 6);
  }
  return mb;
}

/** Lighthouse beam: a long soft cone along -Z from the lamp (draw additive). */
export function buildBeam() {
  const mb = new MeshBuilder();
  mb.tube([0, 0, -380], 'z', 760, 46, 3.2, [1.0, 0.88, 0.62], 14, 1);
  return mb;
}

/** One sailboat: hull, mast, two sails. Bow faces -Z. */
export function buildBoat() {
  const mb = new MeshBuilder();
  mb.tube([0, 1.6, 0], 'z', 26, 0.4, 3.4, [0.92, 0.90, 0.86], 10, 0, 0.55);
  mb.tube([0, 2.6, 1], 'z', 22, 0.3, 2.9, [0.72, 0.22, 0.16], 10, 0, 0.4);
  mb.tube([0, 15, -1], 'y', 27, 0.32, 0.2, [0.40, 0.30, 0.20], 6);
  const sail = [0.97, 0.95, 0.90];
  mb.tri([0, 27, -0.6], [0, 4.5, -0.6], [0, 4.5, 11.5], sail);       // mainsail
  mb.tri([0, 26, -1.4], [0, 4.5, -1.4], [0, 4.5, -12], shade(sail, 0.92)); // jib
  mb.box([0, 28.6, -1], [0.16, 0.8, 2.6], [0.85, 0.25, 0.18], 0, 0.4); // pennant
  return mb;
}

/** Turbine rotor in the XY plane (hub at origin, faces +Z). */
export function buildRotor() {
  const mb = new MeshBuilder();
  mb.tube([0, 0, 0], 'z', 4.5, 1.9, 0.7, [0.90, 0.91, 0.93], 10);
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const P = (r, w) => [ca * r - sa * w, sa * r + ca * w, 0];
    mb.quad(P(2, -1.5), P(2, 1.5), P(30, 0.55), P(30, -0.55), [0.93, 0.94, 0.96]);
    mb.quad(P(24, -0.8), P(24, 0.8), P(30, 0.55), P(30, -0.55), [0.85, 0.30, 0.20]);
  }
  return mb;
}

/** A gliding bird: two swept wing triangles + body, faces -Z. */
export function buildBird() {
  const mb = new MeshBuilder();
  const c = [0.16, 0.17, 0.22];
  mb.tri([0, 0, -2.2], [0, 0.5, 1.6], [-7.5, 1.8, 2.6], c);
  mb.tri([0, 0, -2.2], [7.5, 1.8, 2.6], [0, 0.5, 1.6], c);
  mb.tube([0, 0, 0], 'z', 4.6, 0.55, 0.25, c, 6);
  return mb;
}

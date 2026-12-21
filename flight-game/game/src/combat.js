// Combat: target balloons and circling drone planes, twin wing guns with
// tracers, lock-on homing missiles, explosions and falling wrecks.
// Pure simulation + mesh builders; main.js owns rendering, particles,
// audio and HUD, and receives events through the hooks object:
//   onShoot(pos), onHit(target), onKill(target), onExplode(pos, scale),
//   onLaunch(), onLock(target|null)
import { MeshBuilder, clamp, norm, sub, add, scaleV, dot, len } from './engine.js';
import { ringCourse, terrainHeight } from './world.js';

const BALLOON_SKINS = [
  [[0.85, 0.22, 0.18], [0.96, 0.93, 0.86]],
  [[0.16, 0.42, 0.78], [0.96, 0.93, 0.86]],
  [[0.95, 0.62, 0.12], [0.72, 0.20, 0.42]],
  [[0.14, 0.62, 0.50], [0.98, 0.85, 0.35]],
];

/** Striped hot-air balloon: envelope, ropes, basket, burner flame. */
export function buildBalloon(skin) {
  const [main, stripe] = BALLOON_SKINS[skin % BALLOON_SKINS.length];
  const b = new MeshBuilder();
  b.sphere([0, 6, 0], 13.5, main, 20, 13, 1.18, stripe);
  b.tube([0, -9.5, 0], 'y', 4.5, 5.2, 2.6, main, 12);           // throat
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])  // ropes
    b.tube([dx * 2.6, -14.5, dz * 2.6], 'y', 7, 0.14, 0.14, [0.30, 0.24, 0.18], 4);
  b.box([0, -19.5, 0], [3.1, 2.2, 3.1], [0.52, 0.38, 0.22]);    // basket
  b.box([0, -17.6, 0], [3.3, 0.35, 3.3], [0.40, 0.28, 0.16]);   // rim
  b.tube([0, -15.6, 0], 'y', 1.8, 0.9, 0.25, [1.0, 0.72, 0.30], 8, 1); // burner
  // pennant flags under the basket so it reads as a target, not scenery
  b.tri([-3, -21.5, 0], [3, -21.5, 0], [0, -25.5, 0], [0.95, 0.80, 0.20], 0.35);
  return b;
}

/** Red target drone: stubby plane with bullseye wings. Forward -Z. */
export function buildDrone() {
  const b = new MeshBuilder();
  const RED = [0.82, 0.20, 0.16], WHITE = [0.95, 0.94, 0.92], DARK = [0.18, 0.19, 0.23];
  b.tube([0, 0, 0.4], 'z', 8.6, 0.85, 0.30, RED, 10);
  b.tube([0, 0, -4.4], 'z', 1.6, 0.10, 0.85, WHITE, 10);
  b.tube([0, 0.72, -1.4], 'z', 2.4, 0.16, 0.52, [0.12, 0.30, 0.44], 8, 0.2);
  for (const s of [-1, 1]) {
    b.box([4.6 * s, 0.25, -0.4], [4.6, 0.14, 1.15], WHITE);
    b.box([7.6 * s, 0.25, -0.4], [1.5, 0.16, 1.2], RED);
    b.box([4.6 * s, 0.42, -0.4], [1.15, 0.06, 1.18], RED, 0.25); // bullseye bar
    b.box([2.2 * s, 0.55, 4.3], [2.2, 0.11, 0.75], RED);
    b.box([8.9 * s, 0.25, -0.4], [0.22, 0.22, 0.22], [1, 0.85, 0.3], 0, 1); // strobe
  }
  const fin = [[0, 0.3, 5.0], [0, 0.3, 3.4], [0, 2.3, 4.2], [0, 2.3, 4.9]];
  for (const s of [-0.08, 0.08]) {
    const q = fin.map(([x, y, z]) => [x + s, y, z]);
    if (s < 0) b.quad(q[1], q[0], q[3], q[2], RED); else b.quad(q[0], q[1], q[2], q[3], RED);
  }
  b.box([0, -0.85, -0.6], [0.5, 0.35, 2.6], DARK); // sensor pod
  return b;
}

const GUN_RATE = 11;          // rounds per second, both guns alternating
const BULLET_SPEED = 460;
const LOCK_RANGE = 1050, LOCK_CONE = 0.34, LOCK_TIME = 0.45;

export class Combat {
  constructor(hooks) {
    this.hooks = hooks;
    this.reset();
  }
  reset() {
    this.targets = [];
    this.bullets = [];
    this.missiles = [];
    this.wrecks = [];
    this.missilesLeft = 10;
    this.kills = 0;
    this.shots = 0;
    this.explosions = 0;
    this.gunTimer = 0;
    this.gunSide = 1;
    this.lockTarget = null;
    this.lockProgress = 0;
    this.locked = false;
    this.time = 0;
    const rings = ringCourse();
    // Balloons float beside the ring line so shooting and threading mix.
    const balloonAt = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    balloonAt.forEach((ri, i) => {
      const r = rings[ri];
      const side = i % 2 === 0 ? 1 : -1;
      const px = r.pos[0] + Math.cos(r.yaw) * 150 * side;
      const pz = r.pos[2] + Math.sin(r.yaw) * 150 * side;
      const py = Math.max(r.pos[1] + 26, terrainHeight(px, pz) + 130);
      this.targets.push({
        kind: 'balloon', skin: i, pos: [px, py, pz], base: [px, py, pz],
        vel: [0, 0, 0], yaw: i * 1.3, pitch: 0, roll: 0,
        hp: 2, maxHp: 2, radius: 17, score: 300, alive: true,
        phase: i * 1.7, flash: 0,
      });
    });
    // Drones circle anchor points between rings.
    const droneAt = [1, 3, 5, 6, 8, 10];
    droneAt.forEach((ri, i) => {
      const r = rings[ri];
      const cx = r.pos[0] + (i % 2 ? -190 : 190), cz = r.pos[2] + 120;
      const cy = Math.max(r.pos[1] + 55, terrainHeight(cx, cz) + 170);
      this.targets.push({
        kind: 'drone', skin: 0, pos: [cx + 150, cy, cz], base: [cx, cy, cz],
        vel: [0, 0, 0], yaw: 0, pitch: 0, roll: -0.55,
        hp: 4, maxHp: 4, radius: 11, score: 600, alive: true,
        phase: i * 2.2, orbitR: 140 + (i % 3) * 45, orbitSpeed: (i % 2 ? -1 : 1) * 0.16,
        flash: 0,
      });
    });
    this.total = this.targets.length;
  }
  get alive() { return this.targets.filter((t) => t.alive).length; }

  // ---- weapons -----------------------------------------------------------
  fireGuns(dt, plane) {
    this.gunTimer -= dt;
    const f = plane.forward();
    const right = [Math.cos(plane.yaw), 0, Math.sin(plane.yaw)];
    while (this.gunTimer <= 0) {
      this.gunTimer += 1 / GUN_RATE;
      this.gunSide *= -1;
      const muzzle = add(plane.pos, add(scaleV(right, 4.0 * this.gunSide), add(scaleV(f, 4), [0, 0.8, 0])));
      // converge on a point 300 m ahead of the nose
      const aim = add(plane.pos, scaleV(f, 300));
      const dir = norm(sub(aim, muzzle));
      const spread = 0.0045;
      dir[0] += (Math.random() - 0.5) * spread;
      dir[1] += (Math.random() - 0.5) * spread;
      dir[2] += (Math.random() - 0.5) * spread;
      this.bullets.push({
        pos: muzzle.slice(),
        vel: add(scaleV(norm(dir), BULLET_SPEED), scaleV(f, plane.speed * 0.55)),
        life: 2.4,
      });
      this.shots++;
      this.hooks.onShoot(muzzle);
    }
  }
  launchMissile(plane) {
    if (this.missilesLeft <= 0) return 'empty';
    if (!this.locked || !this.lockTarget || !this.lockTarget.alive) return 'nolock';
    this.missilesLeft--;
    const f = plane.forward();
    const right = [Math.cos(plane.yaw), 0, Math.sin(plane.yaw)];
    const side = this.missilesLeft % 2 === 0 ? 1 : -1;
    const pos = add(plane.pos, add(scaleV(right, 6.3 * side), [0, -0.6, 0]));
    this.missiles.push({
      pos, vel: add(scaleV(f, plane.speed + 26), add(scaleV(right, 9 * side), [0, -7, 0])),
      target: this.lockTarget, life: 10, age: 0,
    });
    this.hooks.onLaunch(pos);
    return 'ok';
  }

  explode(pos, scale = 1) {
    this.explosions++;
    this.hooks.onExplode(pos, scale);
  }
  damage(target, dmg, at) {
    if (!target.alive) return;
    target.hp -= dmg;
    target.flash = 0.12;
    this.hooks.onHit(target, at);
    if (target.hp > 0) return;
    target.alive = false;
    this.kills++;
    if (this.lockTarget === target) { this.lockTarget = null; this.locked = false; this.lockProgress = 0; }
    this.explode(target.pos, target.kind === 'drone' ? 1.15 : 1.35);
    this.wrecks.push({
      kind: target.kind, skin: target.skin, pos: target.pos.slice(),
      vel: target.kind === 'drone' ? target.vel.slice() : [0, -4, 0],
      yaw: target.yaw, pitch: target.pitch, roll: target.roll,
      spin: 1.6 + Math.random() * 1.6, life: 4.5, smoke: 0,
    });
    this.hooks.onKill(target);
  }

  // ---- simulation --------------------------------------------------------
  step(dt, plane, firing) {
    this.time += dt;
    const t = this.time;
    for (const tg of this.targets) {
      if (!tg.alive) continue;
      tg.flash = Math.max(0, tg.flash - dt);
      if (tg.kind === 'balloon') {
        tg.pos = [
          tg.base[0] + Math.sin(t * 0.11 + tg.phase) * 26,
          tg.base[1] + Math.sin(t * 0.42 + tg.phase) * 7,
          tg.base[2] + Math.cos(t * 0.09 + tg.phase) * 26,
        ];
        tg.yaw += dt * 0.05;
        tg.roll = Math.sin(t * 0.5 + tg.phase) * 0.045;
        tg.vel = [0, 0, 0];
      } else {
        const a = tg.phase + t * tg.orbitSpeed;
        const prev = tg.pos;
        tg.pos = [
          tg.base[0] + Math.cos(a) * tg.orbitR,
          tg.base[1] + Math.sin(t * 0.6 + tg.phase) * 16,
          tg.base[2] + Math.sin(a) * tg.orbitR,
        ];
        tg.vel = scaleV(sub(tg.pos, prev), dt > 0 ? 1 / dt : 0);
        const dirSign = Math.sign(tg.orbitSpeed);
        tg.yaw = Math.atan2(-Math.sin(a) * dirSign, -Math.cos(a) * dirSign);
        tg.roll = -0.55 * dirSign;
        tg.pitch = Math.cos(t * 0.6 + tg.phase) * 0.08;
      }
    }

    if (firing) this.fireGuns(dt, plane);
    else this.gunTimer = Math.min(this.gunTimer, 0);

    // bullets: segment vs sphere so fast rounds cannot tunnel
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      const prev = b.pos.slice();
      b.vel[1] -= 9.8 * dt * 0.55;
      b.pos = add(b.pos, scaleV(b.vel, dt));
      let dead = b.life <= 0;
      if (!dead) {
        for (const tg of this.targets) {
          if (!tg.alive) continue;
          if (segSphere(prev, b.pos, tg.pos, tg.radius)) {
            this.damage(tg, 1, b.pos);
            dead = true;
            break;
          }
        }
      }
      if (!dead && b.pos[1] < Math.max(terrainHeight(b.pos[0], b.pos[2]), 0)) {
        this.hooks.onGroundHit(b.pos);
        dead = true;
      }
      if (dead) this.bullets.splice(i, 1);
    }

    // lock-on: best target inside the forward cone
    const f = plane.forward();
    let best = null, bestAng = LOCK_CONE;
    for (const tg of this.targets) {
      if (!tg.alive) continue;
      const to = sub(tg.pos, plane.pos);
      const d = len(to);
      if (d > LOCK_RANGE || d < 30) continue;
      const ang = Math.acos(clamp(dot(scaleV(to, 1 / d), f), -1, 1));
      if (ang < bestAng) { bestAng = ang; best = tg; }
    }
    if (best !== this.lockTarget) {
      this.lockTarget = best;
      this.lockProgress = 0;
      const was = this.locked;
      this.locked = false;
      if (was) this.hooks.onLock(null);
    }
    if (best && !this.locked) {
      this.lockProgress += dt / LOCK_TIME;
      if (this.lockProgress >= 1) {
        this.locked = true;
        this.hooks.onLock(best);
      }
    }
    if (!best) this.lockProgress = 0;

    // missiles: steer velocity toward a lead point, proximity fuse
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.age += dt; m.life -= dt;
      const speed = Math.min(215, len(m.vel) + 150 * dt);
      if (m.target && m.target.alive && m.age > 0.35) {
        const dist = len(sub(m.target.pos, m.pos));
        const lead = add(m.target.pos, scaleV(m.target.vel, clamp(dist / speed, 0, 1.2) * 0.85));
        const want = scaleV(norm(sub(lead, m.pos)), speed);
        const turn = 2.6 * dt; // steering authority grows after launch
        m.vel = norm(add(m.vel, scaleV(sub(want, m.vel), clamp(turn, 0, 1))));
        m.vel = scaleV(m.vel, speed);
      } else {
        m.vel = scaleV(norm(m.vel), speed);
      }
      m.pos = add(m.pos, scaleV(m.vel, dt));
      this.hooks.onMissileTrail(m);
      let boom = m.life <= 0;
      if (m.target && m.target.alive && len(sub(m.target.pos, m.pos)) < m.target.radius + 9) boom = true;
      if (m.pos[1] < Math.max(terrainHeight(m.pos[0], m.pos[2]), 0) + 1) boom = true;
      if (boom) {
        this.explode(m.pos, 1.25);
        for (const tg of this.targets) {
          if (tg.alive && len(sub(tg.pos, m.pos)) < 46) this.damage(tg, 99, m.pos);
        }
        this.missiles.splice(i, 1);
      }
    }

    // wrecks tumble down trailing fire and smoke
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.life -= dt;
      w.vel[1] -= (w.kind === 'drone' ? 26 : 13) * dt;
      w.vel = scaleV(w.vel, Math.exp(-dt * 0.35));
      w.pos = add(w.pos, scaleV(w.vel, dt));
      w.roll += w.spin * dt;
      w.pitch = clamp(w.pitch - dt * 0.7, -1.2, 0.4);
      w.yaw += dt * 0.8;
      w.smoke -= dt;
      if (w.smoke <= 0) { w.smoke = 0.03; this.hooks.onWreckTrail(w); }
      const ground = Math.max(terrainHeight(w.pos[0], w.pos[2]), 0);
      if (w.pos[1] < ground + 3) {
        this.explode(w.pos, 0.9);
        this.wrecks.splice(i, 1);
      } else if (w.life <= 0) this.wrecks.splice(i, 1);
    }
  }
}

function segSphere(a, b, c, r) {
  const ab = sub(b, a), ac = sub(c, a);
  const t = clamp(dot(ac, ab) / Math.max(dot(ab, ab), 1e-6), 0, 1);
  const p = add(a, scaleV(ab, t));
  return len(sub(p, c)) < r;
}

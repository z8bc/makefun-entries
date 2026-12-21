// Flight model: throttle, pitch, bank-to-turn, stall, fuel and damage.
// Arcade-honest: speed answers throttle and gravity, turns need bank,
// slow flight loses authority and stalls.
import { clamp, lerp } from './engine.js';
import { terrainHeight, RUNWAY } from './world.js';

export class Flight {
  reset() {
    this.pos = [RUNWAY.x, 320, RUNWAY.z + 900];
    this.yaw = 0;                 // heading north (-Z) toward the island
    this.pitch = 0; this.roll = 0;
    this.speed = 62;              // m/s
    this.throttle = 0.72;
    this.fuel = 100; this.damage = 0;
    this.stalled = false; this.landed = false; this.crashed = false;
    this.vs = 0;
  }
  constructor() { this.reset(); }
  get headingDeg() { return ((this.yaw * 180 / Math.PI) % 360 + 360) % 360; }
  get altitudeFt() { return Math.max(0, this.pos[1]) * 3.281; }
  get speedKt() { return this.speed * 1.944; }
  forward() {
    return [Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)];
  }
  // input: {pitch -1..1, roll -1..1, throttleDelta, boost}
  step(dt, input) {
    if (this.landed || this.crashed) return;
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.55, 0, 1);
    const authority = clamp(this.speed / 46, 0.25, 1);
    this.roll = lerp(this.roll, input.roll * 1.05, 1 - Math.exp(-dt * 3.2));
    const targetPitch = input.pitch * 0.52 * authority;
    this.pitch = lerp(this.pitch, targetPitch, 1 - Math.exp(-dt * 2.4));
    // bank turns the aircraft; pitch bleeds or gains speed
    this.yaw += Math.sin(this.roll) * clamp(this.speed / 58, 0.4, 1.35) * dt * 0.62;
    const thrust = (this.fuel > 0 ? this.throttle : 0) * 34 + (input.boost && this.fuel > 0 ? 13 : 0);
    const drag = 0.0042 * this.speed * this.speed + Math.abs(this.roll) * 2.4;
    this.speed = clamp(this.speed + (thrust - drag - Math.sin(this.pitch) * 26) * dt, 9, 118);
    this.fuel = Math.max(0, this.fuel - dt * (0.32 + this.throttle * 0.85 + (input.boost ? 0.9 : 0)));
    this.stalled = this.speed < 30;
    if (this.stalled) this.pitch = lerp(this.pitch, -0.42, 1 - Math.exp(-dt * 1.8));
    const f = this.forward();
    const sink = this.stalled ? (30 - this.speed) * 0.55 : 0;
    const prevY = this.pos[1];
    this.pos[0] += f[0] * this.speed * dt;
    this.pos[1] += (f[1] * this.speed - sink) * dt;
    this.pos[2] += f[2] * this.speed * dt;
    this.vs = dt > 0 ? (this.pos[1] - prevY) / dt : 0;
    this.pos[1] = Math.min(this.pos[1], 1250);
    // ground contact
    const ground = Math.max(terrainHeight(this.pos[0], this.pos[2]), 0);
    const onRunway = Math.abs(this.pos[0] - RUNWAY.x) < RUNWAY.width / 2 + 4 &&
      Math.abs(this.pos[2] - RUNWAY.z) < RUNWAY.length / 2;
    const floor = onRunway ? RUNWAY.y + 3.4 : ground + 2.6;
    if (this.pos[1] <= floor) {
      const gentle = this.vs > -7.5 && Math.abs(this.roll) < 0.38 && this.speed < 74;
      if (onRunway && gentle) { this.landed = true; this.pos[1] = floor; }
      else if (!onRunway && gentle && ground > 2 && this.speed < 52) { this.landed = true; this.pos[1] = floor; this.damage += 18; }
      else { this.crashed = true; this.pos[1] = floor; }
    }
    if (Math.hypot(this.pos[0], this.pos[2]) > 3400) { // soft world edge: nudge back
      this.yaw += dt * 0.5;
    }
  }
}

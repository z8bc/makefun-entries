// Sky Ring Courier — golden-hour ring run + target shooting over a
// procedural island. Custom Aurora3D WebGL engine (engine.js); world,
// aircraft, flight model, combat, cockpit and procedural textures live
// in their own modules. Keyboard + mouse + touch, no network, no assets.
//
// Controls: arrows/mouse/touch steer · W/S throttle · Space boost ·
// F or click guns · X lock-on missile · C cockpit/chase view ·
// 1-6 cockpit switches · P pause · R restart.
import { Renderer, Mat4, MeshBuilder, clamp, lerp, norm, sub, add, scaleV, cross, dot, len } from './engine.js';
import {
  buildTerrain, buildWater, buildForest, buildRunway, buildScenery, buildBeam,
  buildBoat, buildRotor, buildBird, ringCourse, buildRing, buildPillar,
  makeClouds, terrainHeight, RUNWAY, LIGHTHOUSE, TURBINES, BOATS, FLOCKS,
} from './world.js';
import { buildAircraft, buildNoseAndWings, buildPropeller, buildPropDisc, buildMissile, buildTracer } from './aircraft.js';
import { Flight } from './flight.js';
import { Combat, buildBalloon, buildDrone } from './combat.js';
import { buildCockpit, buildPanel, buildSwitchLever, buildThrottleLever, makePanelCanvas, drawPanel, SWITCHES, switchPos } from './cockpit.js';
import { makeGroundTexture, makeWaterTexture, loadPhotoTextures } from './textures.js';

const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('game'));
const M = {
  terrain: renderer.upload(buildTerrain()),
  water: renderer.upload(buildWater()),
  forest: renderer.upload(buildForest()),
  runway: renderer.upload(buildRunway()),
  scenery: renderer.upload(buildScenery()),
  beam: renderer.upload(buildBeam()),
  boat: renderer.upload(buildBoat()),
  rotor: renderer.upload(buildRotor()),
  bird: renderer.upload(buildBird()),
  plane: renderer.upload(buildAircraft()),
  noseWings: renderer.upload(buildNoseAndWings()),
  prop: renderer.upload(buildPropeller()),
  propDisc: renderer.upload(buildPropDisc()),
  missile: renderer.upload(buildMissile()),
  tracer: renderer.upload(buildTracer()),
  drone: renderer.upload(buildDrone()),
  balloons: [0, 1, 2, 3].map((i) => renderer.upload(buildBalloon(i))),
  cockpit: renderer.upload(buildCockpit()),
  panel: renderer.upload(buildPanel()),
  lever: renderer.upload(buildSwitchLever()),
  throttleLever: renderer.upload(buildThrottleLever()),
  ringNext: renderer.upload(buildRing(34, [0.04, 0.82, 0.42])),
  ringTodo: renderer.upload(buildRing(34, [0.88, 0.52, 0.08])),
  ringDone: renderer.upload(buildRing(34, [0.45, 0.55, 0.60])),
  pillar: renderer.upload(buildPillar(620, [0.20, 0.95, 0.66])),
  shock: renderer.upload((() => { const b = new MeshBuilder(); b.torus([0, 0, 0], 1, 0.045, [1.0, 0.78, 0.5], 40, 6, 1); return b; })()),
};
// Procedural detail first; real CC0 photos swap in as they load.
const photoTex = {
  ground: renderer.canvasTexture(makeGroundTexture()),
  water: renderer.canvasTexture(makeWaterTexture()),
};
loadPhotoTextures(renderer, photoTex);
const panelCanvas = makePanelCanvas();
const panelTex = renderer.canvasTexture(panelCanvas, false);
const cloudTex = renderer.makeSoftTexture(34, 11);
const glowTex = renderer.makeSoftTexture(1, 3);
const clouds = makeClouds();

// ------------------------------------------------------------ particles
class Pool {
  constructor(max) {
    this.max = max; this.data = new Float32Array(max * 8);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.life0 = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    this.grow = new Float32Array(max); this.alpha0 = new Float32Array(max);
    this.head = 0;
  }
  spawn(pos, vel, size, rgba, life, opts = {}) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.data.set([pos[0], pos[1], pos[2], size, rgba[0], rgba[1], rgba[2], rgba[3]], i * 8);
    this.vel.set(vel, i * 3);
    this.life[i] = life; this.life0[i] = life;
    this.grav[i] = opts.grav || 0; this.drag[i] = opts.drag || 0;
    this.grow[i] = opts.grow || 0; this.alpha0[i] = rgba[3];
  }
  step(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.data[i * 8 + 7] = 0; continue; }
      this.life[i] -= dt;
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 2] *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      this.data[i * 8] += this.vel[i * 3] * dt;
      this.data[i * 8 + 1] += this.vel[i * 3 + 1] * dt;
      this.data[i * 8 + 2] += this.vel[i * 3 + 2] * dt;
      this.data[i * 8 + 3] = Math.max(0.4, this.data[i * 8 + 3] + this.grow[i] * dt);
      const fade = clamp(this.life[i] / (this.life0[i] * 0.55), 0, 1);
      this.data[i * 8 + 7] = this.alpha0[i] * fade;
    }
  }
  draw(additive) { renderer.drawPoints(this.data, this.max, additive); }
}
const sparks = new Pool(1800);   // additive: fire, tracers glow, contrails
const smoke = new Pool(700);    // normal blending: smoke and dust
const flashes = [];              // {pos, size, alpha, life, life0, tint}
const shockwaves = [];           // {pos, scale, life}
let shake = 0;

function burst(pos, color, n = 90, speed = 30) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * 1.7;
    const sp = speed * (0.35 + Math.random() * 0.85);
    sparks.spawn(pos,
      [Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 5, Math.sin(a) * Math.cos(e) * sp],
      3.4, [color[0], color[1], color[2], 0.85], 0.9 + Math.random() * 0.8,
      { grav: -2, drag: 1.4, grow: 5 });
  }
}
function explodeFx(pos, scale = 1) {
  flashes.push({ pos: pos.slice(), size: 26 * scale, alpha: 0.9, life: 0.30, life0: 0.30, tint: [1.0, 0.78, 0.45], grow: 85 * scale });
  flashes.push({ pos: pos.slice(), size: 18 * scale, alpha: 1, life: 0.18, life0: 0.18, tint: [1.0, 0.95, 0.85], grow: 90 * scale });
  shockwaves.push({ pos: pos.slice(), scale, life: 0.55 });
  const fireCols = [[1, 0.95, 0.80], [1, 0.72, 0.30], [1, 0.45, 0.16], [0.85, 0.25, 0.10]];
  for (let i = 0; i < 80; i++) {
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * 2.2;
    const sp = (7 + Math.random() * 38) * scale;
    const c = fireCols[(Math.random() * fireCols.length) | 0];
    sparks.spawn(pos,
      [Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 7 * scale, Math.sin(a) * Math.cos(e) * sp],
      (4.5 + Math.random() * 6.5) * scale, [c[0], c[1], c[2], 0.9],
      0.5 + Math.random() * 0.75, { grav: 5, drag: 2.3, grow: 15 * scale });
  }
  for (let i = 0; i < 42; i++) { // debris sparks
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * 2.4;
    const sp = (38 + Math.random() * 62) * scale;
    sparks.spawn(pos,
      [Math.cos(a) * Math.cos(e) * sp, Math.abs(Math.sin(e)) * sp * 0.8 + 9, Math.sin(a) * Math.cos(e) * sp],
      1.9, [1, 0.80, 0.42, 0.95], 0.6 + Math.random() * 0.7, { grav: 26, drag: 0.5, grow: -1 });
  }
  for (let i = 0; i < 30; i++) { // rolling smoke
    const a = Math.random() * Math.PI * 2, r = Math.random() * 9 * scale;
    const g = 0.16 + Math.random() * 0.20;
    smoke.spawn([pos[0] + Math.cos(a) * r, pos[1] + (Math.random() - 0.3) * 8 * scale, pos[2] + Math.sin(a) * r],
      [Math.cos(a) * 6, 7 + Math.random() * 8, Math.sin(a) * 6],
      (8 + Math.random() * 9) * scale, [g, g * 0.96, g * 0.92, 0.36],
      1.6 + Math.random() * 1.5, { grav: -3.2, drag: 0.9, grow: 17 * scale });
  }
  const dist = len(sub(pos, flight.pos));
  shake = Math.min(1.4, shake + clamp(1 - dist / 420, 0, 1) * 0.9 * scale);
  sfxExplosion(dist);
}
function dustFx(pos) {
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 9;
    smoke.spawn(pos, [Math.cos(a) * sp, 4 + Math.random() * 6, Math.sin(a) * sp],
      3.5 + Math.random() * 3, [0.62, 0.55, 0.44, 0.4], 0.7 + Math.random() * 0.6,
      { grav: -1, drag: 1.6, grow: 9 });
  }
}

// ------------------------------------------------------------ audio (synth)
let audio = null, master = null, engineOsc = null, engineGain = null, noiseBuf = null;
function initAudio() {
  if (audio) return;
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    master = audio.createGain(); master.gain.value = switches[5] ? 1 : 0;
    master.connect(audio.destination);
    engineOsc = audio.createOscillator(); engineOsc.type = 'sawtooth';
    const filter = audio.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
    engineGain = audio.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filter).connect(engineGain).connect(master);
    engineOsc.start();
    noiseBuf = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  } catch (e) { audio = null; }
}
function chime(freq, dur = 0.35, vol = 0.16) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  o.connect(g).connect(master); o.start(); o.stop(audio.currentTime + dur);
}
function noiseHit(dur, filterType, f0, f1, vol) {
  if (!audio || !noiseBuf) return;
  const src = audio.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const flt = audio.createBiquadFilter(); flt.type = filterType;
  flt.frequency.setValueAtTime(f0, audio.currentTime);
  flt.frequency.exponentialRampToValueAtTime(Math.max(f1, 30), audio.currentTime + dur);
  const g = audio.createGain();
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  src.connect(flt).connect(g).connect(master);
  src.start(); src.stop(audio.currentTime + dur + 0.05);
}
const sfxGun = () => { noiseHit(0.09, 'bandpass', 2100, 700, 0.16); chime(150, 0.06, 0.05); };
const sfxExplosion = (dist) => noiseHit(0.9, 'lowpass', 950, 70, clamp(0.55 - dist / 2600, 0.05, 0.55));
const sfxLaunch = () => noiseHit(0.7, 'bandpass', 500, 2400, 0.20);
const sfxLock = () => { chime(1320, 0.09, 0.12); setTimeout(() => chime(1760, 0.14, 0.14), 110); };
const sfxHit = () => chime(2250, 0.05, 0.07);

// ------------------------------------------------------------ game state
const flight = new Flight();
let rings = ringCourse(), ringIdx = 0, score = 0, elapsed = 0;
let state = 'title'; // title | play | pause | end
let view = 'chase';  // chase | cockpit
let best = Number(localStorage.getItem('sky-ring-best') || 0);
const switches = [false, true, true, false, false, true]; // LIGHT GUNS STROBE SMOKE AUTO SOUND
const keys = new Set(); let mouse = null, mouseFire = false, touchFire = false;
let lastInput = { pitch: 0, roll: 0 };

const combat = new Combat({
  onShoot(pos) {
    sfxGun();
    flashes.push({ pos: pos.slice(), size: 3.4, alpha: 0.9, life: 0.05, life0: 0.05, tint: [1, 0.85, 0.5], grow: 26 });
    shake = Math.min(1.4, shake + 0.05);
  },
  onHit() { sfxHit(); showHitmarker(false); },
  onKill(tg) {
    score += tg.score;
    showHitmarker(true);
    killfeed((tg.kind === 'drone' ? 'DRONE DOWN' : 'BALLOON POPPED') + '  +' + tg.score);
    chime(990, 0.22, 0.14);
    $('status').textContent = tg.kind + ' destroyed. Targets ' + combat.kills + ' of ' + combat.total;
    if (combat.kills >= combat.total) toast('All targets down', '+1500 at landing');
  },
  onExplode(pos, scale) { explodeFx(pos, scale); },
  onGroundHit(pos) { dustFx(pos); },
  onLaunch() { sfxLaunch(); },
  onLock(tg) { if (tg) sfxLock(); },
  onMissileTrail(m) {
    smoke.spawn(m.pos, [0, 1.5, 0], 2.6, [0.88, 0.88, 0.90, 0.42], 1.15, { grav: -1.2, drag: 0.8, grow: 8.5 });
    sparks.spawn(m.pos, scaleV(m.vel, -0.06), 3.6, [1, 0.72, 0.32, 0.9], 0.22, { drag: 2, grow: 6 });
  },
  onWreckTrail(w) {
    smoke.spawn(w.pos, [0, 3, 0], 6.5, [0.14, 0.13, 0.13, 0.45], 1.7, { grav: -2.5, drag: 0.7, grow: 13 });
    sparks.spawn(w.pos, [0, 2, 0], 5.5, [1, 0.55, 0.20, 0.9], 0.4, { drag: 1.5, grow: 9 });
  },
});

function startRun() {
  initAudio(); if (audio && audio.state === 'suspended') audio.resume();
  flight.reset(); rings = ringCourse(); ringIdx = 0; score = 0; elapsed = 0;
  combat.reset(); flashes.length = 0; shockwaves.length = 0; shake = 0;
  state = 'play';
  $('title').classList.add('off'); $('end').classList.add('off');
  $('hud').classList.add('on'); $('pause').classList.remove('on');
  toast('Ring 1 ahead', 'F guns · X missile · C cockpit');
  $('status').textContent = 'Flight started. Fly through the green ring, shoot balloons and drones.';
}
function endRun(title, kicker, subText, bonus) {
  state = 'end'; score += bonus;
  if (score > best) { best = score; localStorage.setItem('sky-ring-best', String(best)); }
  $('end-title').textContent = title; $('end-kicker').textContent = kicker; $('end-sub').textContent = subText;
  $('end-score').textContent = score; $('end-rings').textContent = ringIdx + '/' + rings.length;
  $('end-time').textContent = fmtTime(elapsed);
  $('end-targets').textContent = combat.kills + '/' + combat.total;
  $('end').classList.remove('off'); $('hud').classList.remove('on'); $('pause').classList.remove('on');
  $('status').textContent = title + '. Score ' + score;
  if (engineGain) engineGain.gain.value = 0;
}
let toastTimer = 0;
function toast(main, small) {
  const t = $('toast');
  t.innerHTML = main + (small ? '<small>' + small + '</small>' : '');
  t.classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}
let killTimer = 0;
function killfeed(text) {
  const k = $('killfeed');
  k.textContent = text; k.classList.add('show');
  clearTimeout(killTimer); killTimer = setTimeout(() => k.classList.remove('show'), 1600);
}
let hitTimer = 0;
function showHitmarker(kill) {
  const h = $('hitmarker');
  h.classList.toggle('kill', kill); h.classList.add('show');
  clearTimeout(hitTimer); hitTimer = setTimeout(() => h.classList.remove('show'), 130);
}
const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

function toggleSwitch(i) {
  switches[i] = !switches[i];
  const sw = SWITCHES[i];
  killfeed(sw.label + (switches[i] ? ' ON' : ' OFF'));
  chime(switches[i] ? 880 : 520, 0.07, 0.10);
  if (sw.id === 'sound' && master) master.gain.value = switches[i] ? 1 : 0;
  panelDirty = true;
}
function toggleView() {
  view = view === 'chase' ? 'cockpit' : 'chase';
  document.body.classList.toggle('cockpit-view', view === 'cockpit');
  killfeed(view === 'cockpit' ? 'COCKPIT VIEW' : 'CHASE VIEW');
  panelDirty = true;
}
function tryMissile() {
  if (state !== 'play') return;
  if (!switches[1]) { killfeed('GUNS SAFE — switch 2 to arm'); chime(320, 0.12, 0.1); return; }
  const r = combat.launchMissile(flight);
  if (r === 'nolock') { killfeed('NO LOCK — centre a target'); chime(320, 0.12, 0.1); }
  else if (r === 'empty') { killfeed('MISSILES EMPTY'); chime(320, 0.12, 0.1); }
  else killfeed('MISSILE AWAY');
}

// heading tape ticks
(() => {
  const inner = $('tape-inner'), names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let rep = -1; rep <= 1; rep++) for (let d = 0; d < 360; d += 15) {
    const x = (rep * 360 + d) * 2.2;
    const tick = document.createElement('i'); tick.style.left = x + 'px'; inner.appendChild(tick);
    if (d % 45 === 0) {
      const s = document.createElement('span');
      s.textContent = names[d]; s.className = 'card'; s.style.left = x + 'px'; inner.appendChild(s);
    }
  }
})();
// target marker pool
const markerPool = [];
for (let i = 0; i < 16; i++) {
  const el = document.createElement('div');
  el.className = 'tmarker';
  el.innerHTML = '<i class="box"></i><span></span>';
  el.style.display = 'none';
  $('markers').appendChild(el);
  markerPool.push(el);
}

// ------------------------------------------------------------ input
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyP' && (state === 'play' || state === 'pause')) {
    state = state === 'play' ? 'pause' : 'play';
    $('pause').classList.toggle('on', state === 'pause');
  }
  if (e.code === 'KeyR' && state !== 'title') startRun();
  if ((e.code === 'Enter' || e.code === 'Space') && state === 'title') startRun();
  if (state === 'play' || state === 'pause') {
    if (e.code === 'KeyC' || e.code === 'KeyV') toggleView();
    if (e.code === 'KeyX') tryMissile();
    const si = SWITCHES.findIndex((s) => s.key === e.code);
    if (si >= 0) toggleSwitch(si);
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => { mouse = [(e.clientX / innerWidth - 0.5) * 2, (e.clientY / innerHeight - 0.5) * 2]; });
addEventListener('contextmenu', (e) => e.preventDefault());
$('game').addEventListener('mousedown', (e) => {
  if (state !== 'play') return;
  if (e.button === 2) { tryMissile(); return; }
  if (e.button !== 0) return;
  if (view === 'cockpit') {
    const si = switchAtScreen(e.clientX, e.clientY);
    if (si >= 0) { toggleSwitch(si); return; }
  }
  mouseFire = true;
});
addEventListener('mouseup', () => { mouseFire = false; });
// touch steering: drag anywhere on the canvas
let touchSteer = null;
$('game').addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  touchSteer = [t.clientX, t.clientY];
}, { passive: true });
$('game').addEventListener('touchmove', (e) => {
  if (!touchSteer) return;
  const t = e.changedTouches[0];
  mouse = [clamp((t.clientX - touchSteer[0]) / 130, -1, 1), clamp((t.clientY - touchSteer[1]) / 130, -1, 1)];
}, { passive: true });
$('game').addEventListener('touchend', () => { touchSteer = null; mouse = null; });
const bindHold = (id, on, off) => {
  const el = $(id);
  el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); on(); }, { passive: false });
  el.addEventListener('touchend', (e) => { e.preventDefault(); if (off) off(); }, { passive: false });
  el.addEventListener('mousedown', (e) => { e.stopPropagation(); on(); });
  el.addEventListener('mouseup', () => { if (off) off(); });
};
bindHold('btn-fire', () => { touchFire = true; }, () => { touchFire = false; });
bindHold('btn-msl', () => tryMissile());
bindHold('btn-view', () => { if (state === 'play') toggleView(); });
$('start').addEventListener('click', startRun);
$('again').addEventListener('click', startRun);

function readInput() {
  let pitch = 0, roll = 0, thr = 0;
  if (keys.has('ArrowUp')) pitch -= 1;
  if (keys.has('ArrowDown')) pitch += 1;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
  if (keys.has('KeyW')) thr += 1;
  if (keys.has('KeyS')) thr -= 1;
  if (mouse && pitch === 0 && roll === 0) {
    roll = clamp(mouse[0] * 1.5, -1, 1);
    pitch = clamp(mouse[1] * 1.35, -1, 1);
    if (Math.abs(roll) < 0.08) roll = 0;
    if (Math.abs(pitch) < 0.08) pitch = 0;
  }
  if (switches[4]) { // autopilot: wings-level hold, pilot input overrides
    if (pitch === 0) pitch = clamp(-flight.pitch * 2.2, -0.6, 0.6);
    if (roll === 0) roll = clamp(-flight.roll * 2.2, -0.7, 0.7);
  }
  lastInput = { pitch, roll };
  return { pitch, roll, throttleDelta: thr, boost: keys.has('Space') };
}
const firingNow = () => state === 'play' && switches[1] &&
  (keys.has('KeyF') || mouseFire || touchFire);

// ------------------------------------------------------------ camera
let camPos = [0, 420, 1900], camFov = 1.12;
function planeBasis() {
  const sy = Math.sin(flight.yaw), cy = Math.cos(flight.yaw);
  const sp = Math.sin(flight.pitch), cp = Math.cos(flight.pitch);
  const sr = Math.sin(flight.roll), cr = Math.cos(flight.roll);
  return {
    right: [cy * cr - sy * sp * sr, cp * sr, sy * cr + cy * sp * sr],
    up: [-cy * sr - sy * sp * cr, cp * cr, -sy * sr + cy * sp * cr],
    fwd: [sy * cp, sp, -cy * cp],
  };
}
function cameraFor(dt, t) {
  let eye, target, upHint = [0, 1, 0];
  if (state === 'title' || state === 'end') {
    const a = t * 0.055;
    eye = [Math.cos(a) * 1380, 660 + Math.sin(t * 0.13) * 60, Math.sin(a) * 1380 + 420];
    target = [0, 150, 120];
    const pa = t * 0.16;
    flight.pos = [Math.cos(pa) * 880, 470 + Math.sin(t * 0.4) * 36, Math.sin(pa) * 880];
    flight.yaw = Math.atan2(-Math.sin(pa), -Math.cos(pa)) + Math.PI;
    flight.pitch = 0.02; flight.roll = -0.42; flight.speed = 66;
  } else if (view === 'cockpit') {
    const b = planeBasis();
    eye = add(flight.pos, add(scaleV(b.up, 3.18), scaleV(b.fwd, -1.85)));
    if (shake > 0.01) eye = add(eye, [(Math.random() - 0.5) * shake * 0.35, (Math.random() - 0.5) * shake * 0.35, 0]);
    target = add(eye, add(scaleV(b.fwd, 100), scaleV(b.up, -6.5)));
    upHint = b.up;
    camFov = lerp(camFov, 1.24, 1 - Math.exp(-dt * 5));
  } else {
    const f = flight.forward();
    const back = add(scaleV(f, -27), [0, 8.6, 0]);
    const want = add(flight.pos, back);
    const k = shot ? 1 : 1 - Math.exp(-dt * 4.2);
    camPos = [lerp(camPos[0], want[0], k), lerp(camPos[1], want[1], k), lerp(camPos[2], want[2], k)];
    const ground = Math.max(terrainHeight(camPos[0], camPos[2]), 0) + 4;
    if (camPos[1] < ground) camPos[1] = ground;
    eye = camPos.slice();
    if (shake > 0.01) { eye[0] += (Math.random() - 0.5) * shake * 1.6; eye[1] += (Math.random() - 0.5) * shake * 1.6; }
    target = add(flight.pos, add(scaleV(f, 90), [0, 4, 0]));
    camFov = lerp(camFov, 1.08 + clamp((flight.speed - 62) / 130, 0, 0.30), 1 - Math.exp(-dt * 2));
  }
  const fwd = norm(sub(target, eye));
  const right = norm(cross(fwd, upHint));
  const up = cross(right, fwd);
  let r2 = right, u2 = up;
  if ((state === 'play' || state === 'pause') && view === 'chase') {
    const cr = Math.cos(flight.roll * 0.32), sr = Math.sin(flight.roll * 0.32);
    r2 = add(scaleV(right, cr), scaleV(up, sr));
    u2 = add(scaleV(up, cr), scaleV(right, -sr));
  }
  return { eye, fwd, right: r2, up: u2 };
}
function project(pos, cam, fov) {
  const rel = sub(pos, cam.eye);
  const z = dot(rel, cam.fwd);
  if (z < 2) return null;
  const tan = Math.tan(fov / 2);
  const x = dot(rel, cam.right) / (z * tan * renderer.aspect);
  const y = dot(rel, cam.up) / (z * tan);
  return [(x * 0.5 + 0.5) * innerWidth, (0.5 - y * 0.5) * innerHeight, z];
}
let lastCam = null, lastFov = 1.1;
function switchAtScreen(px, py) {
  if (!lastCam) return -1;
  const b = planeBasis();
  for (let i = 0; i < SWITCHES.length; i++) {
    const lp = switchPos(i);
    const world = add(flight.pos, add(add(scaleV(b.right, lp[0] * 1.28), scaleV(b.up, lp[1] * 1.28)), scaleV(b.fwd, -lp[2] * 1.28)));
    const s = project(world, lastCam, lastFov);
    if (s && Math.hypot(s[0] - px, s[1] - py) < 34) return i;
  }
  return -1;
}

// ------------------------------------------------------------ HUD
const hctx = $('horizon-cv').getContext('2d');
function drawHorizon() {
  const c = hctx, S = 236, cx = S / 2, cy = S / 2;
  c.clearRect(0, 0, S, S);
  c.save(); c.beginPath(); c.arc(cx, cy, cx - 2, 0, 7); c.clip();
  c.translate(cx, cy); c.rotate(-flight.roll);
  const off = clamp(flight.pitch, -0.6, 0.6) * 150;
  const sky = c.createLinearGradient(0, -cx, 0, off);
  sky.addColorStop(0, '#3d6ea8'); sky.addColorStop(1, '#e8a56b');
  c.fillStyle = sky; c.fillRect(-cx * 1.6, -cx * 1.6, cx * 3.2, cx * 1.6 + off);
  const gnd = c.createLinearGradient(0, off, 0, cx);
  gnd.addColorStop(0, '#7a5c38'); gnd.addColorStop(1, '#4c3a22');
  c.fillStyle = gnd; c.fillRect(-cx * 1.6, off, cx * 3.2, cx * 1.6);
  c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(-cx * 1.6, off - 1.5, cx * 3.2, 3);
  c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 2;
  for (const d of [-40, -20, 20, 40]) { c.beginPath(); c.moveTo(-26, off + d * 1.5); c.lineTo(26, off + d * 1.5); c.stroke(); }
  c.restore();
  c.strokeStyle = '#ffb35c'; c.lineWidth = 5; c.lineCap = 'round';
  c.beginPath(); c.moveTo(cx - 52, cy); c.lineTo(cx - 16, cy); c.lineTo(cx, cy + 12); c.lineTo(cx + 16, cy); c.lineTo(cx + 52, cy); c.stroke();
  c.fillStyle = '#fff'; c.beginPath(); c.arc(cx, cy, 4, 0, 7); c.fill();
}
let panelDirty = true, panelTimer = 0, hudTimer = 0;
function updateHud(cam, fov, dt) {
  hudTimer -= dt;
  const textDue = hudTimer <= 0;
  if (textDue) hudTimer = 1 / 12;
  if (textDue) {
  $('alt').textContent = Math.round(flight.altitudeFt);
  $('spd').textContent = Math.round(flight.speedKt) + ' kt';
  $('hdg').textContent = String(Math.round(flight.headingDeg)).padStart(3, '0') + '°';
  $('vs').textContent = (flight.vs >= 0 ? '+' : '') + Math.round(flight.vs * 196.85 / 10) * 10;
  $('score').textContent = score;
  $('rings').textContent = ringIdx + '/' + rings.length;
  $('time').textContent = fmtTime(elapsed);
  $('best').textContent = best;
  document.querySelector('#thrbar i').style.width = (flight.throttle * 100) + '%';
  document.querySelector('#fuelbar i').style.width = flight.fuel + '%';
  $('tape-inner').style.transform = 'translateX(' + (170 - flight.headingDeg * 2.2) + 'px)';
  const warn = $('warn');
  if (flight.stalled) { warn.textContent = 'STALL'; warn.classList.add('on'); }
  else if (flight.fuel < 16) { warn.textContent = 'LOW FUEL'; warn.classList.add('on'); }
  else warn.classList.remove('on');
  // weapons panel
  $('msl-pips').textContent = '●'.repeat(combat.missilesLeft) || '—';
  $('targets').textContent = combat.kills + '/' + combat.total;
  const lockEl = $('lock-state');
  if (combat.locked) { lockEl.textContent = 'LOCKED — X TO FIRE'; lockEl.classList.add('locked'); }
  else if (combat.lockTarget) { lockEl.textContent = 'LOCKING…'; lockEl.classList.remove('locked'); }
  else { lockEl.textContent = switches[1] ? 'NO LOCK' : 'GUNS SAFE (2)'; lockEl.classList.remove('locked'); }
  // ring guide
  const target = ringIdx < rings.length ? rings[ringIdx].pos : [RUNWAY.x, RUNWAY.y + 20, RUNWAY.z];
  const dx = target[0] - flight.pos[0], dz = target[2] - flight.pos[2];
  const dist = Math.hypot(dx, target[1] - flight.pos[1], dz);
  const bearing = Math.atan2(dx, -dz);
  let rel = bearing - flight.yaw;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  $('ring-arrow').style.transform = 'rotate(' + (rel * 180 / Math.PI) + 'deg)';
  $('ring-dist').textContent = (ringIdx < rings.length ? 'RING ' + (ringIdx + 1) : 'RUNWAY') + ' · ' + Math.round(dist) + ' m';
  drawHorizon();
  }
  $('crosshair').classList.toggle('firing', firingNow());
  // target markers
  let mi = 0;
  for (const tg of combat.targets) {
    if (!tg.alive || mi >= markerPool.length) continue;
    const d = len(sub(tg.pos, flight.pos));
    const s = d < 1500 ? project(tg.pos, cam, fov) : null;
    const el = markerPool[mi++];
    if (!s || s[0] < -60 || s[0] > innerWidth + 60 || s[1] < -60 || s[1] > innerHeight + 60) {
      el.style.display = 'none'; continue;
    }
    el.style.display = 'block';
    el.style.transform = 'translate(' + s[0] + 'px,' + s[1] + 'px) translate(-50%,-50%)';
    el.className = 'tmarker' + (combat.lockTarget === tg ? (combat.locked ? ' locked' : ' locking') : '');
    el.querySelector('span').textContent =
      (tg.kind === 'drone' ? 'DRONE ' : 'BALLOON ') + Math.round(d) + 'm' +
      (combat.lockTarget === tg && combat.locked ? ' · LOCK' : '');
    el.style.opacity = clamp(1.25 - d / 1500, 0.35, 1);
  }
  for (; mi < markerPool.length; mi++) markerPool[mi].style.display = 'none';
}
function updatePanel(dt) {
  panelTimer -= dt;
  if (!panelDirty && panelTimer > 0) return;
  panelTimer = 1 / 14; panelDirty = false;
  drawPanel(panelCanvas, {
    pitch: flight.pitch, roll: flight.roll, altFt: flight.altitudeFt,
    speedKt: flight.speedKt, heading: flight.headingDeg,
    vsFpm: flight.vs * 196.85, fuel: flight.fuel,
    rpm: 620 + flight.throttle * 1780 + flight.speed * 1.6,
    throttle: flight.throttle, switches,
    warn: flight.stalled ? 'STALL' : flight.fuel < 16 ? 'LOW FUEL' : '',
    locked: combat.locked, missiles: combat.missilesLeft,
    targets: combat.kills + '/' + combat.total,
    rings: ringIdx + '/' + rings.length, score,
  });
  renderer.updateCanvasTexture(panelTex, panelCanvas);
}

// ------------------------------------------------------------ screenshot staging
const shot = new URLSearchParams(location.search).get('shot');
function stageShot(kind) {
  startRun();
  if (kind === 'approach') {
    flight.pos = [RUNWAY.x + 18, 168, RUNWAY.z + 720];
    flight.yaw = 0; flight.pitch = -0.06; ringIdx = 12; score = 8120; elapsed = 196;
    combat.kills = 11;
  } else {
    // combat tableau: balloon + drone ahead, tracers and a missile in
    // flight, one explosion blooming off the drone's wing
    flight.pos = [-430, 430, 800];
    flight.yaw = Math.atan2(-720 + 430, -(620 - 800));
    flight.roll = -0.30; flight.pitch = 0.03; ringIdx = 2; score = 3950; elapsed = 74;
    combat.kills = 3; combat.missilesLeft = 8;
    const f = flight.forward(), right = [Math.cos(flight.yaw), 0, Math.sin(flight.yaw)];
    const ahead = (dist, side, up) => add(flight.pos, add(add(scaleV(f, dist), scaleV(right, side)), [0, up, 0]));
    const balloon = combat.targets.find((t) => t.kind === 'balloon');
    balloon.base = ahead(330, -95, 42); balloon.pos = balloon.base.slice();
    const drone = combat.targets.find((t) => t.kind === 'drone');
    drone.base = ahead(430, 88, 60); drone.pos = drone.base.slice(); drone.orbitR = 16;
    drone.yaw = flight.yaw + 2.6; drone.roll = -0.5;
    const drone2 = combat.targets.filter((t) => t.kind === 'drone')[1];
    drone2.base = ahead(610, -190, 104); drone2.pos = drone2.base.slice(); drone2.orbitR = 20; drone2.yaw = flight.yaw + 0.7;
    combat.lockTarget = drone; combat.locked = true; combat.lockProgress = 1;
    for (let i = 0; i < 9; i++) { // tracer stream toward the balloon
      const p = ahead(60 + i * 34, -8 - i * 9.5 + (i % 2 ? 7 : -7), 6 + i * 4.2);
      combat.bullets.push({ pos: p, vel: scaleV(f, 460), life: 2 });
    }
    combat.missiles.push({
      pos: ahead(150, 34, -6), vel: scaleV(f, 190), target: drone, life: 8, age: 1,
    });
    for (let i = 0; i < 16; i++) { // missile smoke trail
      const p = ahead(150 - i * 9, 34 - i * 2.4, -6 - i * 0.7);
      smoke.spawn(p, [0, 2, 0], 2.2 + i * 0.4, [0.90, 0.90, 0.92, 0.26], 1.6, { grav: -1, drag: 0.5, grow: 6 });
    }
    explodeFx(ahead(520, 175, 96), 1.25);
    for (let i = 0; i < 22; i++) { sparks.step(1 / 60); smoke.step(1 / 60); }
    if (kind === 'cockpit') { view = 'cockpit'; document.body.classList.add('cockpit-view'); flight.roll = -0.12; }
  }
  rings.forEach((r, i) => { r.done = i < ringIdx; });
  const f = flight.forward();
  camPos = [flight.pos[0] - f[0] * 27, flight.pos[1] + 8.6, flight.pos[2] - f[2] * 27];
  panelDirty = true;
}
if (shot === 'play' || shot === 'approach' || shot === 'cockpit') stageShot(shot);

// ------------------------------------------------------------ main loop
let last = performance.now(), propAngle = 0, contrailAcc = 0, smokeAcc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  const t = now / 1000;
  renderer.time = t;
  renderer.resize();
  shake = Math.max(0, shake - dt * 2.6);

  if (state === 'play' && !shot) {
    elapsed += dt;
    flight.step(dt, readInput());
    combat.step(dt, flight, firingNow());
    if (ringIdx < rings.length) {
      const r = rings[ringIdx];
      const d = Math.hypot(flight.pos[0] - r.pos[0], flight.pos[1] - r.pos[1], flight.pos[2] - r.pos[2]);
      if (d < r.radius * 0.92) {
        r.done = true; ringIdx++;
        const pts = 400 + Math.round(clamp(1 - d / r.radius, 0, 1) * 350);
        score += pts; burst(r.pos, [0.25, 1, 0.72]); chime(880 + ringIdx * 40);
        toast(ringIdx >= rings.length ? 'Course clear — land it' : 'Ring ' + ringIdx + ' ✓', '+' + pts);
        $('status').textContent = 'Ring ' + ringIdx + ' of ' + rings.length;
      }
    }
    if (flight.landed) {
      const bonus = Math.round(flight.fuel * 6) + (ringIdx >= rings.length ? 1200 : 0) +
        (combat.kills >= combat.total ? 1500 : 0);
      chime(660); setTimeout(() => chime(990), 160);
      endRun(ringIdx >= rings.length ? 'Touchdown' : 'Down safe', 'DELIVERY COMPLETE',
        ringIdx >= rings.length
          ? 'Every ring threaded, ' + combat.kills + ' targets down, and the mail is home before dark.'
          : 'You put her down with ' + ringIdx + ' of ' + rings.length + ' rings and ' + combat.kills +
            ' targets. The mail waits for no one — go again.', bonus);
    } else if (flight.crashed) {
      explodeFx(flight.pos, 1.3);
      endRun('Hard arrival', 'DELIVERY INTERRUPTED',
        'The island wins this round. Slower on final, wings level, and she will forgive you.', 0);
    }
    // wingtip contrails + optional airshow smoke
    contrailAcc += dt * (Math.abs(flight.roll) > 0.45 || flight.speed > 88 ? 90 : 26);
    const f = flight.forward(), right = [Math.cos(flight.yaw), 0, Math.sin(flight.yaw)];
    while (contrailAcc > 1) {
      contrailAcc -= 1;
      for (const s of [-1, 1]) {
        const tip = add(flight.pos, add(scaleV(right, 9.5 * s), [0, 1.3 + Math.sin(flight.roll) * -9 * s * 0.14, 0]));
        sparks.spawn(tip, scaleV(f, -6), 2.6, [1, 0.96, 0.92, 0.30], 1.5, { grav: -1.6, drag: 0.4, grow: 7 });
      }
    }
    if (switches[3]) {
      smokeAcc += dt * 70;
      while (smokeAcc > 1) {
        smokeAcc -= 1;
        const tail = add(flight.pos, scaleV(f, -7));
        smoke.spawn(tail, scaleV(f, -4), 3.2, [0.96, 0.55, 0.22, 0.5], 2.4, { grav: -0.8, drag: 0.5, grow: 11 });
      }
    }
    if (engineOsc) {
      engineOsc.frequency.value = 52 + flight.throttle * 68 + flight.speed * 0.22;
      engineGain.gain.value = 0.028 + flight.throttle * 0.035;
    }
  }
  if (shot && state === 'play') { combat.step(dt * 0.30, flight, false); if (shot !== 'approach') { combat.locked = true; } }
  if (state !== 'pause') {
    sparks.step(dt); smoke.step(dt);
    for (let i = flashes.length - 1; i >= 0; i--) {
      const fl = flashes[i];
      fl.life -= dt; fl.size += fl.grow * dt;
      if (fl.life <= 0) flashes.splice(i, 1);
    }
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      shockwaves[i].life -= dt;
      if (shockwaves[i].life <= 0) shockwaves.splice(i, 1);
    }
    for (const c of clouds) { c.pos[0] += c.drift * dt; if (c.pos[0] > 3400) c.pos[0] = -3400; }
    propAngle += dt * (14 + flight.throttle * 46);
  }

  const cam = cameraFor(dt, t);
  const fov = state === 'title' || state === 'end' ? 1.05
    : Math.min(camFov * (renderer.aspect < 1 ? 1.32 : 1), 1.52);
  lastCam = cam; lastFov = fov;
  const proj = Mat4.perspective(fov, renderer.aspect, 0.5, 9000);
  const viewM = Mat4.lookAt(cam.eye, add(cam.eye, cam.fwd), cam.up);
  renderer.begin(viewM, proj, cam.eye, cam.fwd, cam.right, cam.up, fov);
  const I = Mat4.identity();
  renderer.draw(M.terrain, I, { texture: photoTex.ground, terrain: true });
  renderer.draw(M.water, I, { water: true, texture: photoTex.water, uvScroll: [t * 0.004, t * 0.0026] });
  renderer.draw(M.forest, I);
  renderer.draw(M.runway, I);
  renderer.draw(M.scenery, I);
  // lighthouse beam sweeping the sea
  if (LIGHTHOUSE.lampY) {
    const beamYaw = t * 0.45;
    renderer.draw(M.beam, Mat4.compose([LIGHTHOUSE.x, LIGHTHOUSE.lampY, LIGHTHOUSE.z], beamYaw, -0.035, 0, 1),
      { alpha: 0.10, additive: true, noCull: true });
    renderer.draw(M.beam, Mat4.compose([LIGHTHOUSE.x, LIGHTHOUSE.lampY, LIGHTHOUSE.z], beamYaw + Math.PI, -0.035, 0, 1),
      { alpha: 0.055, additive: true, noCull: true });
  }
  // sailboats circling, bobbing and heeling
  for (const boat of BOATS) {
    const a = boat.phase + t * boat.speed;
    const pos = [boat.x + Math.cos(a) * boat.r, Math.sin(t * 0.9 + boat.phase * 3) * 0.7, boat.z + Math.sin(a) * boat.r];
    const heading = Math.atan2(-Math.sin(a) * Math.sign(boat.speed), -Math.cos(a) * Math.sign(boat.speed));
    renderer.draw(M.boat, Mat4.compose(pos, -heading, Math.sin(t * 0.7 + boat.phase) * 0.03, 0.10 * Math.sign(boat.speed), 1.15));
  }
  // wind turbine rotors
  TURBINES.forEach(([tx, tz], i) => {
    const g = terrainHeight(tx, tz);
    renderer.draw(M.rotor, Mat4.compose([tx, g + 68.5, tz + 4.6], 0, 0, t * (1.5 + i * 0.22) + i * 2.1, 1));
  });
  // bird flocks in V formation
  for (const flock of FLOCKS) {
    const a = flock.phase + t * flock.speed;
    const cx = flock.x + Math.cos(a) * flock.r, cz = flock.z + Math.sin(a) * flock.r;
    const heading = Math.atan2(-Math.sin(a) * Math.sign(flock.speed), -Math.cos(a) * Math.sign(flock.speed));
    const fwd = [Math.sin(heading), 0, -Math.cos(heading)];
    const side = [Math.cos(heading), 0, Math.sin(heading)];
    for (let i = 0; i < 9; i++) {
      const rank = Math.ceil(i / 2), s = i === 0 ? 0 : (i % 2 ? 1 : -1);
      const pos = add([cx, flock.y + Math.sin(t * 1.7 + i * 1.3) * 3.2, cz],
        add(scaleV(side, s * rank * 15), scaleV(fwd, -rank * 17)));
      renderer.draw(M.bird, Mat4.compose(pos, -heading, 0, Math.sin(t * 2.2 + i) * 0.14, 1.25), { noCull: true });
    }
  }
  // parked planes on the apron
  renderer.draw(M.plane, Mat4.compose([RUNWAY.x + 74, RUNWAY.y + 3.1, RUNWAY.z - 210], 0.5, 0, 0, 1.28));
  renderer.draw(M.plane, Mat4.compose([RUNWAY.x + 80, RUNWAY.y + 3.1, RUNWAY.z + 120], -2.6, 0, 0, 1.28));
  // rings + guidance pillar + glow on the next ring
  rings.forEach((r, i) => {
    const mesh = r.done ? M.ringDone : i === ringIdx ? M.ringNext : M.ringTodo;
    const pulse = i === ringIdx && !r.done ? 1 + Math.sin(t * 3.4) * 0.035 : 1;
    renderer.draw(mesh, Mat4.compose(r.pos, Math.PI - r.yaw, 0, 0, pulse), { alpha: r.done ? 0.35 : i === ringIdx ? 0.96 : 0.55, additive: !r.done });
    if (i === ringIdx && !r.done && state === 'play')
      renderer.draw(M.pillar, Mat4.translate(r.pos[0], r.pos[1] - 310, r.pos[2]), { alpha: 0.07, additive: true, noCull: true });
  });
  // targets and wrecks
  const drawTarget = (tg, isWreck) => {
    if (tg.kind === 'balloon') {
      renderer.draw(M.balloons[tg.skin % 4], Mat4.compose(tg.pos, -tg.yaw, tg.pitch || 0, tg.roll, 1));
    } else {
      renderer.draw(M.drone, Mat4.compose(tg.pos, -tg.yaw, tg.pitch, tg.roll, 1.18));
      if (!isWreck) {
        const b = { fwd: [Math.sin(tg.yaw) * Math.cos(tg.pitch), Math.sin(tg.pitch), -Math.cos(tg.yaw) * Math.cos(tg.pitch)] };
        renderer.draw(M.propDisc, Mat4.compose(add(tg.pos, scaleV(b.fwd, -6.4)), -tg.yaw, tg.pitch, tg.roll, 0.85),
          { alpha: 0.16, additive: true, noCull: true });
      }
    }
    if (!isWreck && tg.flash > 0) {
      flashes.push({ pos: tg.pos.slice(), size: tg.radius * 1.15, alpha: 0.5, life: 0.06, life0: 0.06, tint: [1, 0.9, 0.7], grow: 60 });
      tg.flash = 0;
    }
  };
  for (const tg of combat.targets) if (tg.alive) drawTarget(tg, false);
  for (const w of combat.wrecks) drawTarget(w, true);
  // tracers and missiles
  for (const b of combat.bullets) {
    const heading = Math.atan2(b.vel[0], -b.vel[2]);
    const pitch = Math.asin(clamp(b.vel[1] / Math.max(len(b.vel), 1), -1, 1));
    renderer.draw(M.tracer, Mat4.compose(b.pos, -heading, pitch, 0, 1), { alpha: 0.95, additive: true, noCull: true });
  }
  for (const m of combat.missiles) {
    const heading = Math.atan2(m.vel[0], -m.vel[2]);
    const pitch = Math.asin(clamp(m.vel[1] / Math.max(len(m.vel), 1), -1, 1));
    renderer.draw(M.missile, Mat4.compose(m.pos, -heading, pitch, t * 2.4, 1.15));
    flashes.push({ pos: m.pos.slice(), size: 7.5, alpha: 0.8, life: 0.05, life0: 0.05, tint: [1, 0.72, 0.35], grow: 30 });
  }
  // shockwave rings
  for (const sw of shockwaves) {
    const k = 1 - sw.life / 0.55;
    renderer.draw(M.shock, Mat4.compose(sw.pos, -flight.yaw, 0.25, 0, (6 + k * 34) * sw.scale),
      { alpha: 0.34 * (1 - k), additive: true, noCull: true });
  }
  // the courier plane + propeller
  const planeModel = Mat4.compose(flight.pos, -flight.yaw, flight.pitch, flight.roll, 1.28);
  const inCockpit = view === 'cockpit' && (state === 'play' || state === 'pause');
  renderer.draw(inCockpit ? M.noseWings : M.plane, planeModel);
  const propLocal = Mat4.multiply(Mat4.translate(0, 0, -5.25),
    new Float32Array([Math.cos(propAngle), Math.sin(propAngle), 0, 0, -Math.sin(propAngle), Math.cos(propAngle), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  renderer.draw(M.prop, Mat4.multiply(planeModel, propLocal));
  renderer.draw(M.propDisc, Mat4.multiply(planeModel, Mat4.translate(0, 0, -5.18)), { alpha: 0.13, additive: true, noCull: true });
  // cockpit interior (first person)
  if (inCockpit) {
    updatePanel(dt);
    renderer.draw(M.cockpit, planeModel);
    renderer.draw(M.panel, planeModel, { texture: panelTex, noCull: true });
    for (let i = 0; i < SWITCHES.length; i++) {
      const lp = switchPos(i);
      const leverModel = Mat4.multiply(planeModel,
        Mat4.compose(lp, 0, switches[i] ? -0.48 : 0.48, 0, 0.62));
      renderer.draw(M.lever, leverModel);
    }
    const thrModel = Mat4.multiply(planeModel,
      Mat4.compose([-1.02, 0.48, -0.95], 0, lerp(0.62, -0.62, flight.throttle), 0, 0.62));
    renderer.draw(M.throttleLever, thrModel);
  }
  // clouds (far to near), sun glow, flashes, particles
  const sorted = clouds.slice().sort((a, b) =>
    Math.hypot(b.pos[0] - cam.eye[0], b.pos[2] - cam.eye[2]) - Math.hypot(a.pos[0] - cam.eye[0], a.pos[2] - cam.eye[2]));
  renderer.drawSprites(cloudTex, sorted.filter((c) => c.pos[1] < 760), [1.0, 0.88, 0.80], cam.right, cam.up);
  renderer.drawSprites(cloudTex, sorted.filter((c) => c.pos[1] >= 760), [0.96, 0.92, 0.94], cam.right, cam.up);
  const glowItems = flashes.map((fl) => ({
    pos: fl.pos, size: fl.size, alpha: fl.alpha * clamp(fl.life / fl.life0, 0, 1),
  }));
  if (glowItems.length) {
    // per-flash tint is approximated with one warm tint for the batch
    renderer.drawSprites(glowTex, glowItems, [1.0, 0.80, 0.52], cam.right, cam.up, true);
  }
  // landing light + strobes
  if (state === 'play' && switches[0]) {
    const nose = add(flight.pos, scaleV(flight.forward(), 7));
    renderer.drawSprites(glowTex, [{ pos: nose, size: 15, alpha: 0.85 }], [1, 0.94, 0.80], cam.right, cam.up, true);
  }
  if (state === 'play' && switches[2] && (t % 1.15) < 0.07) {
    const right = [Math.cos(flight.yaw), 0, Math.sin(flight.yaw)];
    renderer.drawSprites(glowTex, [-1, 1].map((s) => ({
      pos: add(flight.pos, add(scaleV(right, 9.8 * s), [0, 1.35, 0])), size: 6.5, alpha: 0.95,
    })), [1, 1, 1], cam.right, cam.up, true);
  }
  smoke.draw(false);
  sparks.draw(true);

  if (state === 'play' || state === 'pause') updateHud(cam, fov, dt);
}
requestAnimationFrame(frame);

// Test/debug hooks (also handy for screenshot staging verification).
window.__game = {
  get state() { return state; },
  get view() { return view; },
  get score() { return score; },
  get ringIdx() { return ringIdx; },
  flight, combat, switches,
  startRun, toggleView, toggleSwitch, tryMissile,
  aimAtNearestTarget() {
    let best = null, bd = 1e12;
    for (const tg of combat.targets) {
      if (!tg.alive) continue;
      const d = len(sub(tg.pos, flight.pos));
      if (d < bd) { bd = d; best = tg; }
    }
    if (!best) return null;
    const to = sub(best.pos, flight.pos);
    flight.yaw = Math.atan2(to[0], -to[2]);
    flight.pitch = Math.asin(clamp(to[1] / Math.max(len(to), 1), -1, 1));
    flight.roll = 0;
    return { kind: best.kind, dist: Math.round(bd) };
  },
  teleportBeforeRing() {
    const r = rings[ringIdx];
    const back = [Math.sin(r.yaw), 0, -Math.cos(r.yaw)];
    flight.pos = [r.pos[0] - back[0] * 260, r.pos[1], r.pos[2] - back[2] * 260];
    flight.yaw = r.yaw; flight.pitch = 0; flight.roll = 0; flight.speed = 72;
    mouse = [0, 0];
  },
  crashNow() {
    flight.pos[1] = Math.max(terrainHeight(flight.pos[0], flight.pos[2]), 0) + 26;
    flight.pitch = -0.55; flight.speed = 88; mouse = [0, -0.8];
  },
};

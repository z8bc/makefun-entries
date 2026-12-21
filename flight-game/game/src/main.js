// Sky Ring Courier — golden-hour ring run over a procedural island.
// Custom Aurora3D WebGL engine (engine.js); world, aircraft and flight
// model live in their own modules. Keyboard + mouse, no network.
import { Renderer, Mat4, MeshBuilder, clamp, lerp, norm, sub, add, scaleV, cross } from './engine.js';
import { buildTerrain, buildWater, buildForest, buildRunway, ringCourse, buildRing, buildPillar, makeClouds, terrainHeight, RUNWAY } from './world.js';
import { buildAircraft, buildPropeller, buildPropDisc } from './aircraft.js';
import { Flight } from './flight.js';

const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('game'));
const M = {
  terrain: renderer.upload(buildTerrain()),
  water: renderer.upload(buildWater()),
  forest: renderer.upload(buildForest()),
  runway: renderer.upload(buildRunway()),
  plane: renderer.upload(buildAircraft()),
  prop: renderer.upload(buildPropeller()),
  propDisc: renderer.upload(buildPropDisc()),
  ringNext: renderer.upload(buildRing(34, [0.04, 0.82, 0.42])),
  ringTodo: renderer.upload(buildRing(34, [0.88, 0.52, 0.08])),
  ringDone: renderer.upload(buildRing(34, [0.45, 0.55, 0.60])),
  pillar: renderer.upload(buildPillar(620, [0.20, 0.95, 0.66])),
};
const cloudTex = renderer.makeSoftTexture(30, 11);
const glowTex = renderer.makeSoftTexture(1, 3);
const clouds = makeClouds();

// ---------- particles (contrails + ring bursts) ----------
const PMAX = 1400, pData = new Float32Array(PMAX * 8), pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX);
let pHead = 0, pCount = 0;
function spawnParticle(pos, vel, size, rgba, life) {
  const i = pHead; pHead = (pHead + 1) % PMAX; pCount = Math.min(pCount + 1, PMAX);
  pData.set([pos[0], pos[1], pos[2], size, rgba[0], rgba[1], rgba[2], rgba[3]], i * 8);
  pVel.set(vel, i * 3); pLife[i] = life;
}
function stepParticles(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) { pData[i * 8 + 7] = 0; continue; }
    pLife[i] -= dt;
    pData[i * 8] += pVel[i * 3] * dt; pData[i * 8 + 1] += pVel[i * 3 + 1] * dt; pData[i * 8 + 2] += pVel[i * 3 + 2] * dt;
    pVel[i * 3 + 1] += dt * 1.6;
    pData[i * 8 + 3] += dt * 7;
    pData[i * 8 + 7] = Math.max(0, Math.min(0.55, pLife[i] * 0.5));
  }
}
function burst(pos, color) {
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * 1.6, sp = 14 + Math.random() * 30;
    spawnParticle(pos, [Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 6, Math.sin(a) * Math.cos(e) * sp],
      3.2, [color[0], color[1], color[2], 0.9], 1.1 + Math.random() * 0.7);
  }
}

// ---------- audio: engine hum + chimes, synthesized ----------
let audio = null, engineOsc = null, engineGain = null;
function initAudio() {
  if (audio) return;
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audio.createOscillator(); engineOsc.type = 'sawtooth';
    const filter = audio.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
    engineGain = audio.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filter).connect(engineGain).connect(audio.destination);
    engineOsc.start();
  } catch (e) { audio = null; }
}
function chime(freq, dur = 0.35, vol = 0.16) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
}

// ---------- game state ----------
const flight = new Flight();
let rings = ringCourse(), ringIdx = 0, score = 0, elapsed = 0;
let state = 'title'; // title | play | pause | end
let best = Number(localStorage.getItem('sky-ring-best') || 0);
const keys = new Set(); let mouse = null;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyP' && (state === 'play' || state === 'pause')) state = state === 'play' ? 'pause' : 'play';
  if (e.code === 'KeyR' && state !== 'title') startRun();
  if ((e.code === 'Enter' || e.code === 'Space') && state === 'title') startRun();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => { mouse = [(e.clientX / innerWidth - 0.5) * 2, (e.clientY / innerHeight - 0.5) * 2]; });
$('start').addEventListener('click', startRun);
$('again').addEventListener('click', startRun);

function startRun() {
  initAudio(); if (audio && audio.state === 'suspended') audio.resume();
  flight.reset(); rings = ringCourse(); ringIdx = 0; score = 0; elapsed = 0;
  state = 'play';
  $('title').classList.add('off'); $('end').classList.add('off'); $('hud').classList.add('on');
  toast('Ring 1 ahead', '');
  $('status').textContent = 'Flight started. Fly through the green ring.';
}
function endRun(title, kicker, subText, bonus) {
  state = 'end'; score += bonus;
  if (score > best) { best = score; localStorage.setItem('sky-ring-best', String(best)); }
  $('end-title').textContent = title; $('end-kicker').textContent = kicker; $('end-sub').textContent = subText;
  $('end-score').textContent = score; $('end-rings').textContent = ringIdx + '/' + rings.length;
  $('end-time').textContent = fmtTime(elapsed);
  $('end').classList.remove('off'); $('hud').classList.remove('on');
  $('status').textContent = title + '. Score ' + score;
  if (engineGain) engineGain.gain.value = 0;
}
let toastTimer = 0;
function toast(main, small) {
  const t = $('toast');
  t.innerHTML = main + (small ? '<small>' + small + '</small>' : '');
  t.classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1700);
}
const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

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
  return { pitch, roll, throttleDelta: thr, boost: keys.has('Space') };
}

// ---------- camera ----------
let camPos = [0, 420, 1900], camFov = 1.12;
function cameraFor(dt, t) {
  let eye, target;
  if (state === 'title' || state === 'end') {
    const a = t * 0.055;
    eye = [Math.cos(a) * 1380, 660 + Math.sin(t * 0.13) * 60, Math.sin(a) * 1380 + 420];
    target = [0, 150, 120];
    // attract plane circles the island
    const pa = t * 0.16;
    flight.pos = [Math.cos(pa) * 880, 470 + Math.sin(t * 0.4) * 36, Math.sin(pa) * 880];
    flight.yaw = Math.atan2(-Math.sin(pa), -Math.cos(pa)) + Math.PI;
    flight.pitch = 0.02; flight.roll = -0.42; flight.speed = 66;
  } else {
    const f = flight.forward();
    const back = add(scaleV(f, -27), [0, 8.6, 0]);
    const want = add(flight.pos, back);
    const k = shot ? 1 : 1 - Math.exp(-dt * 4.2);
    camPos = [lerp(camPos[0], want[0], k), lerp(camPos[1], want[1], k), lerp(camPos[2], want[2], k)];
    const ground = Math.max(terrainHeight(camPos[0], camPos[2]), 0) + 4;
    if (camPos[1] < ground) camPos[1] = ground;
    eye = camPos;
    target = add(flight.pos, add(scaleV(f, 90), [0, 4, 0]));
    camFov = lerp(camFov, 1.08 + clamp((flight.speed - 62) / 130, 0, 0.30), 1 - Math.exp(-dt * 2));
  }
  const fwd = norm(sub(target, eye));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  // gentle camera roll with the aircraft while playing
  let r2 = right, u2 = up;
  if (state === 'play' || state === 'pause') {
    const cr = Math.cos(flight.roll * 0.32), sr = Math.sin(flight.roll * 0.32);
    r2 = add(scaleV(right, cr), scaleV(up, sr));
    u2 = add(scaleV(up, cr), scaleV(right, -sr));
  }
  return { eye, fwd, right: r2, up: u2 };
}

// ---------- HUD ----------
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
function updateHud() {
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

// ---------- main loop ----------
let last = performance.now(), propAngle = 0, contrailAcc = 0;
const shot = new URLSearchParams(location.search).get('shot');
if (shot === 'play' || shot === 'approach') {
  startRun();
  if (shot === 'play') { flight.pos = [-430, 430, 800]; flight.yaw = Math.atan2(-720 + 430, -(620 - 800)); flight.roll = -0.35; ringIdx = 2; score = 2650; elapsed = 74; }
  else { flight.pos = [RUNWAY.x + 18, 168, RUNWAY.z + 720]; flight.yaw = 0; flight.pitch = -0.06; ringIdx = 12; score = 8120; elapsed = 196; }
  rings.forEach((r, i) => { r.done = i < ringIdx; });
  { const f = flight.forward(); camPos = [flight.pos[0] - f[0] * 27, flight.pos[1] + 8.6, flight.pos[2] - f[2] * 27]; }
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  const t = now / 1000;
  renderer.time = t;
  renderer.resize();

  if (state === 'play' && !shot) {
    elapsed += dt;
    flight.step(dt, readInput());
    // ring capture: pass near centre of the next ring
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
      const bonus = Math.round(flight.fuel * 6) + (ringIdx >= rings.length ? 1200 : 0);
      chime(660); setTimeout(() => chime(990), 160);
      endRun(ringIdx >= rings.length ? 'Touchdown' : 'Down safe', 'DELIVERY COMPLETE',
        ringIdx >= rings.length ? 'Every ring threaded and the mail is home before dark.'
          : 'You put her down with ' + ringIdx + ' of ' + rings.length + ' rings. The mail waits for no one — go again.', bonus);
    } else if (flight.crashed) {
      burst(flight.pos, [1, 0.55, 0.25]); chime(140, 0.7, 0.22);
      endRun('Hard arrival', 'DELIVERY INTERRUPTED',
        'The island wins this round. Slower on final, wings level, and she will forgive you.', 0);
    }
    // wingtip contrails at speed / in turns
    contrailAcc += dt * (Math.abs(flight.roll) > 0.45 || flight.speed > 88 ? 90 : 26);
    const f = flight.forward(), right = [Math.cos(flight.yaw), 0, Math.sin(flight.yaw)];
    while (contrailAcc > 1) {
      contrailAcc -= 1;
      for (const s of [-1, 1]) {
        const tip = add(flight.pos, add(scaleV(right, 7.4 * s), [0, 1 + Math.sin(flight.roll) * -7 * s * 0.14, 0]));
        spawnParticle(tip, scaleV(f, -6), 2.6, [1, 0.96, 0.92, 0.5], 1.5);
      }
    }
    if (engineOsc) {
      engineOsc.frequency.value = 52 + flight.throttle * 68 + flight.speed * 0.22;
      engineGain.gain.value = 0.028 + flight.throttle * 0.035;
    }
    updateHud();
  }
  if (shot && state === 'play') updateHud();
  stepParticles(dt);
  for (const c of clouds) { c.pos[0] += c.drift * dt; if (c.pos[0] > 3400) c.pos[0] = -3400; }
  propAngle += dt * (14 + flight.throttle * 46);

  const cam = cameraFor(dt, t);
  const proj = Mat4.perspective(state === 'title' || state === 'end' ? 1.05 : camFov, renderer.aspect, 0.5, 9000);
  const view = Mat4.lookAt(cam.eye, add(cam.eye, cam.fwd), cam.up);
  renderer.begin(view, proj, cam.eye, cam.fwd, cam.right, cam.up, state === 'title' || state === 'end' ? 1.05 : camFov);
  const I = Mat4.identity();
  renderer.draw(M.water, I, { water: true });
  renderer.draw(M.terrain, I);
  renderer.draw(M.forest, I);
  renderer.draw(M.runway, I);
  // rings + guidance pillar on the next ring
  rings.forEach((r, i) => {
    const mesh = r.done ? M.ringDone : i === ringIdx ? M.ringNext : M.ringTodo;
    const pulse = i === ringIdx && !r.done ? 1 + Math.sin(t * 3.4) * 0.035 : 1;
    renderer.draw(mesh, Mat4.compose(r.pos, Math.PI - r.yaw, 0, 0, pulse), { alpha: r.done ? 0.4 : 0.96, additive: !r.done });
    if (i === ringIdx && !r.done && state === 'play')
      renderer.draw(M.pillar, Mat4.translate(r.pos[0], r.pos[1] - 310, r.pos[2]), { alpha: 0.07, additive: true, noCull: true });
  });
  // aircraft + propeller
  const planeModel = Mat4.compose(flight.pos, -flight.yaw, flight.pitch, flight.roll, 1.28);
  renderer.draw(M.plane, planeModel);
  const propLocal = Mat4.multiply(Mat4.translate(0, 0, -5.25),
    new Float32Array([Math.cos(propAngle), Math.sin(propAngle), 0, 0, -Math.sin(propAngle), Math.cos(propAngle), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  renderer.draw(M.prop, Mat4.multiply(planeModel, propLocal));
  renderer.draw(M.propDisc, Mat4.multiply(planeModel, Mat4.translate(0, 0, -5.18)), { alpha: 0.13, additive: true, noCull: true });
  // clouds (far to near), sun glow sprite, particles
  const sorted = clouds.slice().sort((a, b) =>
    Math.hypot(b.pos[0] - cam.eye[0], b.pos[2] - cam.eye[2]) - Math.hypot(a.pos[0] - cam.eye[0], a.pos[2] - cam.eye[2]));
  renderer.drawSprites(cloudTex, sorted, [1.0, 0.90, 0.84], cam.right, cam.up);
  renderer.drawPoints(pData, PMAX, true);
}
requestAnimationFrame(frame);

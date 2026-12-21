// Aurora3D — a tiny hand-written WebGL1 engine: matrices, mesh building,
// one lit/fogged shader, a sky shader, billboards and point particles.
// No libraries; everything the game draws goes through here.

export const Mat4 = {
  identity: () => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]),
  multiply(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  },
  perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2), o = new Float32Array(16);
    o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far);
    o[11] = -1; o[14] = 2 * far * near / (near - far);
    return o;
  },
  lookAt(eye, target, up) {
    const z = norm(sub(eye, target)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },
  compose(pos, yaw, pitch, roll, scale = 1) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    // R = Ry(yaw) * Rx(pitch) * Rz(roll), forward = -Z
    const m = new Float32Array(16);
    m[0] = (cy * cr + sy * sp * sr) * scale; m[1] = (cp * sr) * scale; m[2] = (-sy * cr + cy * sp * sr) * scale;
    m[4] = (-cy * sr + sy * sp * cr) * scale; m[5] = (cp * cr) * scale; m[6] = (sy * sr + cy * sp * cr) * scale;
    m[8] = (sy * cp) * scale; m[9] = (-sp) * scale; m[10] = (cy * cp) * scale;
    m[12] = pos[0]; m[13] = pos[1]; m[14] = pos[2]; m[15] = 1;
    return m;
  },
  translate(x, y, z) { const m = Mat4.identity(); m[12] = x; m[13] = y; m[14] = z; return m; },
};
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scaleV = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---- Mesh builder: positions, normals, rgb colour, emissive flag ----
export class MeshBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.emi = []; this.uv = []; }
  tri(a, b, c, color, emissive = 0) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]);
      this.col.push(color[0], color[1], color[2]); this.emi.push(emissive);
      this.uv.push(0, 0);
    }
  }
  triUV(a, b, c, uvs, color, emissive = 0) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    [a, b, c].forEach((pt, i) => {
      this.pos.push(pt[0], pt[1], pt[2]); this.nor.push(n[0], n[1], n[2]);
      this.col.push(color[0], color[1], color[2]); this.emi.push(emissive);
      this.uv.push(uvs[i][0], uvs[i][1]);
    });
  }
  quadUVN(a, b, c, d, uvs, color, emissive, normals) {
    const tri = (pts, us, ns) => pts.forEach((pt, i) => {
      this.pos.push(pt[0], pt[1], pt[2]);
      this.nor.push(ns[i][0], ns[i][1], ns[i][2]);
      this.col.push(color[0], color[1], color[2]); this.emi.push(emissive);
      this.uv.push(us[i][0], us[i][1]);
    });
    tri([a, b, c], [uvs[0], uvs[1], uvs[2]], [normals[0], normals[1], normals[2]]);
    tri([a, c, d], [uvs[0], uvs[2], uvs[3]], [normals[0], normals[2], normals[3]]);
  }
  quadUV(a, b, c, d, uvs, color, emissive = 0) {
    this.triUV(a, b, c, [uvs[0], uvs[1], uvs[2]], color, emissive);
    this.triUV(a, c, d, [uvs[0], uvs[2], uvs[3]], color, emissive);
  }
  quad(a, b, c, d, color, emissive = 0) { this.tri(a, b, c, color, emissive); this.tri(a, c, d, color, emissive); }
  // Axis-aligned box centred at c with half-extents h, optionally yaw-rotated.
  box(c, h, color, yaw = 0, emissive = 0) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const P = (x, y, z) => [c[0] + x * cy + z * sy, c[1] + y, c[2] - x * sy + z * cy];
    const [x, y, z] = h;
    this.quad(P(-x,-y, z), P( x,-y, z), P( x, y, z), P(-x, y, z), color, emissive);
    this.quad(P( x,-y,-z), P(-x,-y,-z), P(-x, y,-z), P( x, y,-z), color, emissive);
    this.quad(P( x,-y, z), P( x,-y,-z), P( x, y,-z), P( x, y, z), color, emissive);
    this.quad(P(-x,-y,-z), P(-x,-y, z), P(-x, y, z), P(-x, y,-z), color, emissive);
    this.quad(P(-x, y, z), P( x, y, z), P( x, y,-z), P(-x, y,-z), color, emissive);
    this.quad(P(-x,-y,-z), P( x,-y,-z), P( x,-y, z), P(-x,-y, z), color, emissive);
  }
  // Tapered tube along an axis ('z' forward): rings of radius r0..r1.
  tube(c, axis, length, r0, r1, color, seg = 10, emissive = 0, squashY = 1) {
    const ring = (t, r) => {
      const pts = [];
      for (let i = 0; i < seg; i++) {
        const a = i / seg * Math.PI * 2, ca = Math.cos(a) * r, sa = Math.sin(a) * r * squashY;
        if (axis === 'z') pts.push([c[0] + ca, c[1] + sa, c[2] + (t - 0.5) * length]);
        else if (axis === 'y') pts.push([c[0] + ca, c[1] + (t - 0.5) * length, c[2] + sa / squashY]);
        else pts.push([c[0] + (t - 0.5) * length, c[1] + sa, c[2] + ca]);
      }
      return pts;
    };
    const A = ring(0, r0), B = ring(1, r1);
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      this.quad(A[i], A[j], B[j], B[i], color, emissive);
    }
    if (r0 > 0.001) for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const ctr = axis === 'z' ? [c[0], c[1], c[2] - length / 2] : axis === 'y' ? [c[0], c[1] - length / 2, c[2]] : [c[0] - length / 2, c[1], c[2]];
      this.tri(ctr, A[j], A[i], color, emissive);
    }
    if (r1 > 0.001) for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      const ctr = axis === 'z' ? [c[0], c[1], c[2] + length / 2] : axis === 'y' ? [c[0], c[1] + length / 2, c[2]] : [c[0] + length / 2, c[1], c[2]];
      this.tri(ctr, B[i], B[j], color, emissive);
    }
  }
  cone(c, r, h, color, seg = 8) { this.tube([c[0], c[1] + h / 2, c[2]], 'y', h, r, 0.001, color, seg); }
  torus(c, R, r, color, segA = 40, segB = 10, emissive = 1) {
    const P = (i, j) => {
      const a = i / segA * Math.PI * 2, b = j / segB * Math.PI * 2;
      const ring = R + Math.cos(b) * r;
      return [c[0] + Math.cos(a) * ring, c[1] + Math.sin(a) * ring, c[2] + Math.sin(b) * r];
    };
    for (let i = 0; i < segA; i++) for (let j = 0; j < segB; j++)
      this.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), color, emissive);
  }
  // UV sphere centred at c; optional vertical stripes (balloon envelopes).
  sphere(c, r, color, segA = 18, segB = 12, squashY = 1, stripe = null, emissive = 0) {
    const P = (i, j) => {
      const a = i / segA * Math.PI * 2, b = j / segB * Math.PI;
      return [c[0] + Math.cos(a) * Math.sin(b) * r,
              c[1] + Math.cos(b) * r * squashY,
              c[2] + Math.sin(a) * Math.sin(b) * r];
    };
    for (let i = 0; i < segA; i++) for (let j = 0; j < segB; j++) {
      const col = stripe && i % 2 === 0 ? stripe : color;
      this.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), col, emissive);
    }
  }
  get count() { return this.pos.length / 3; }
}

const VERT = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol; attribute float aEmi; attribute vec2 aUv;
uniform mat4 uModel, uView, uProj;
varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld; varying float vEmi; varying vec2 vUv;
void main(){ vUv = aUv;
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz; vCol = aCol; vEmi = aEmi;
  vNor = normalize(mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz) * aNor);
  gl_Position = uProj * uView * w;
}`;
const FRAG = `
precision mediump float;
varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld; varying float vEmi; varying vec2 vUv;
uniform vec3 uSun, uCam, uFog; uniform float uTime, uAlpha, uWater, uFogDensity;
uniform sampler2D uTex; uniform float uUseTex; uniform vec2 uUvScroll; uniform float uTexMode;
void main(){
  vec3 N = normalize(vNor);
  vec3 V = normalize(uCam - vWorld);
  float diff = max(dot(N, uSun), 0.0);
  vec3 hemi = mix(vec3(0.34, 0.30, 0.28), vec3(0.42, 0.50, 0.62), N.y * 0.5 + 0.5);
  vec3 base = vCol;
  if (uUseTex > 0.5 && uTexMode > 0.5) {
    // Terrain photo mode: vEmi is the grass mask, vCol a gentle tint.
    // Two scales of the same photo (7 m detail + ~120 m rotated macro)
    // break up tiling; detail fades with distance to avoid shimmer.
    float dist = length(uCam - vWorld);
    vec3 detail = texture2D(uTex, vUv).rgb;
    vec2 muv = mat2(0.83, -0.55, 0.55, 0.83) * vUv * 0.058;
    vec3 macro = texture2D(uTex, muv).rgb;
    float ml = dot(macro, vec3(0.299, 0.587, 0.114));
    vec3 patch = texture2D(uTex, vUv * 0.011 + vec2(0.37, 0.71)).rgb;
    float pl = dot(patch, vec3(0.299, 0.587, 0.114));
    float dl = dot(detail, vec3(0.299, 0.587, 0.114));
    detail = clamp(mix(vec3(dl), detail, 1.35), 0.0, 1.0);
    vec3 photo = pow(detail, vec3(1.12)) * (0.42 + 1.25 * ml) * vCol * 1.18;
    photo *= mix(vec3(0.78, 0.86, 0.62), vec3(1.12, 1.10, 0.92), smoothstep(0.25, 0.62, pl));
    float fade = 1.0 - smoothstep(900.0, 2800.0, dist) * 0.45;
    base = mix(vCol * vec3(0.42, 0.62, 0.34), photo, clamp(vEmi, 0.0, 1.0) * fade);
  } else if (uUseTex > 0.5) base *= texture2D(uTex, vUv + uUvScroll).rgb;
  vec3 col = base * (hemi + vec3(1.05, 0.82, 0.62) * diff * 0.92);
  col += base * vec3(0.55, 0.38, 0.30) * pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.35; // warm rim
  vec3 H = normalize(uSun + V);
  col += vec3(1.0, 0.72, 0.45) * pow(max(dot(N, H), 0.0), uWater > 0.5 ? 140.0 : 42.0) * (uWater > 0.5 ? 1.5 : 0.28);
  if (uWater > 0.5) {
    float sparkle = sin(vWorld.x * 0.16 + uTime * 1.7) * sin(vWorld.z * 0.13 - uTime * 1.3)
                  + 0.6 * sin(vWorld.x * 0.045 - uTime * 0.9) * sin(vWorld.z * 0.052 + uTime * 0.7);
    col += vec3(0.03, 0.04, 0.045) * smoothstep(0.95, 1.45, sparkle);
    col = mix(col, vec3(0.98, 0.62, 0.38), pow(1.0 - max(V.y, 0.0), 3.0) * 0.40); // sunset reflection
  }
  col = mix(col, base * 1.45, uTexMode > 0.5 ? 0.0 : vEmi);
  float d = length(uCam - vWorld);
  float f = 1.0 - exp(-uFogDensity * d);
  col = mix(col, uFog, clamp(f, 0.0, 1.0));
  gl_FragColor = vec4(col, uAlpha);
}`;
const SKY_VERT = `attribute vec2 aP; varying vec2 vP; void main(){ vP = aP; gl_Position = vec4(aP, 0.999, 1.0); }`;
const SKY_FRAG = `
precision mediump float; varying vec2 vP;
uniform vec3 uCamF, uCamR, uCamU, uSun; uniform float uTanFov, uAspect, uTime;
uniform sampler2D uSkyTex; uniform float uUseSkyTex;
void main(){
  vec3 dir = normalize(uCamF + uCamR * vP.x * uTanFov * uAspect + uCamU * vP.y * uTanFov);
  float h = clamp(dir.y, -0.12, 1.0);
  vec3 zen = vec3(0.20, 0.40, 0.68), mid = vec3(0.52, 0.68, 0.86), hor = vec3(0.96, 0.74, 0.54);
  vec3 col = mix(hor, mid, smoothstep(0.0, 0.22, h));
  col = mix(col, zen, smoothstep(0.18, 0.75, h));
  if (uUseSkyTex > 0.5) {
    // Real sunset equirect photo (Poly Haven, CC0), sun pre-rotated to uSun.
    vec2 uv = vec2(0.5 + atan(dir.x, -dir.z) / 6.2831853,
                   0.5 + asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265);
    vec3 photo = texture2D(uSkyTex, uv).rgb;
    // Grade the pale photo toward the game's golden hour, keep its clouds.
    photo = pow(photo, vec3(1.18)) * vec3(1.12, 0.99, 0.96);
    float pl = dot(photo, vec3(0.299, 0.587, 0.114));
    photo = clamp(mix(vec3(pl), photo, 1.45), 0.0, 1.2);
    col = mix(col, photo, 0.88);
  }
  float s = max(dot(dir, uSun), 0.0);
  col += vec3(1.0, 0.62, 0.30) * pow(s, 90.0) * 0.30;          // warm halo
  col += vec3(1.0, 0.80, 0.52) * pow(s, 900.0) * 0.8;          // inner glow
  col += vec3(1.0, 0.92, 0.78) * smoothstep(0.99972, 0.99988, s) * 1.8; // sun disc
  col = mix(col, vec3(0.80, 0.68, 0.60), smoothstep(0.02, -0.12, dir.y) * 0.55);
  gl_FragColor = vec4(col, 1.0);
}`;
const SPRITE_VERT = `
attribute vec3 aPos; attribute vec2 aUv; attribute float aSize; attribute float aAlpha;
uniform mat4 uView, uProj; uniform vec3 uRight, uUp; uniform float uScale;
varying vec2 vUv; varying float vA; varying float vDist;
void main(){
  vec3 w = aPos + (uRight * aUv.x + uUp * aUv.y) * aSize;
  vUv = aUv * 0.5 + 0.5; vA = aAlpha;
  vec4 v = uView * vec4(w, 1.0); vDist = -v.z;
  gl_Position = uProj * v;
}`;
const SPRITE_FRAG = `
precision mediump float; varying vec2 vUv; varying float vA; varying float vDist;
uniform sampler2D uTex; uniform vec3 uTint; uniform vec3 uFog; uniform float uFogDensity;
void main(){
  vec4 t = texture2D(uTex, vUv);
  float f = 1.0 - exp(-uFogDensity * vDist);
  vec3 col = mix(uTint, uFog, clamp(f, 0.0, 1.0));
  gl_FragColor = vec4(col, t.a * vA);
}`;
const POINT_VERT = `
attribute vec3 aPos; attribute float aSize; attribute vec4 aCol;
uniform mat4 uView, uProj; uniform float uScale;
varying vec4 vCol;
void main(){
  vec4 v = uView * vec4(aPos, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(-v.z, 1.0), 1.0, 110.0);
  vCol = aCol; gl_Position = uProj * v;
}`;
const POINT_FRAG = `
precision mediump float; varying vec4 vCol;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.05, length(d)) * vCol.a;
  gl_FragColor = vec4(vCol.rgb, a);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  const u = {}, a = {};
  const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  const na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < na; i++) { const info = gl.getActiveAttrib(p, i); a[info.name] = gl.getAttribLocation(p, info.name); }
  return { p, u, a };
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl; this.canvas = canvas;
    this.meshProg = program(gl, VERT, FRAG);
    this.skyProg = program(gl, SKY_VERT, SKY_FRAG);
    this.spriteProg = program(gl, SPRITE_VERT, SPRITE_FRAG);
    this.pointProg = program(gl, POINT_VERT, POINT_FRAG);
    this.sun = norm([-0.55, 0.34, -0.76]);
    this.fog = [0.80, 0.68, 0.60]; this.fogDensity = 0.00011;
    this.time = 0;
    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    this.skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    this.dynBuf = gl.createBuffer();
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    this.aspect = w / h; this.heightPx = h;
  }
  upload(builder) {
    const gl = this.gl;
    const mk = (arr) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); return b;
    };
    return { pos: mk(builder.pos), nor: mk(builder.nor), col: mk(builder.col), emi: mk(builder.emi), uv: mk(builder.uv), count: builder.count };
  }
  begin(view, proj, camPos, camF, camR, camU, fov) {
    const gl = this.gl;
    this.view = view; this.proj = proj; this.camPos = camPos;
    gl.clearColor(this.fog[0], this.fog[1], this.fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // sky
    gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
    const sp = this.skyProg; gl.useProgram(sp.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuf);
    gl.enableVertexAttribArray(sp.a.aP); gl.vertexAttribPointer(sp.a.aP, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(sp.u.uCamF, camF); gl.uniform3fv(sp.u.uCamR, camR); gl.uniform3fv(sp.u.uCamU, camU);
    gl.uniform3fv(sp.u.uSun, this.sun);
    gl.uniform1f(sp.u.uTanFov, Math.tan(fov / 2)); gl.uniform1f(sp.u.uAspect, this.aspect);
    gl.uniform1f(sp.u.uTime, this.time);
    gl.uniform1f(sp.u.uUseSkyTex, this.skyTex ? 1 : 0);
    if (this.skyTex) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.skyTex);
      gl.uniform1i(sp.u.uSkyTex, 0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(sp.a.aP);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  }
  draw(mesh, model, opts = {}) {
    const gl = this.gl, pr = this.meshProg;
    gl.useProgram(pr.p);
    if (opts.alpha !== undefined && opts.alpha < 1) { gl.depthMask(false); if (opts.additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE); }
    if (opts.noCull) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
    const bind = (buf, loc, size) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind(mesh.pos, pr.a.aPos, 3); bind(mesh.nor, pr.a.aNor, 3);
    bind(mesh.col, pr.a.aCol, 3); bind(mesh.emi, pr.a.aEmi, 1);
    bind(mesh.uv, pr.a.aUv, 2);
    gl.uniformMatrix4fv(pr.u.uModel, false, model);
    gl.uniformMatrix4fv(pr.u.uView, false, this.view);
    gl.uniformMatrix4fv(pr.u.uProj, false, this.proj);
    gl.uniform3fv(pr.u.uSun, this.sun); gl.uniform3fv(pr.u.uCam, this.camPos);
    gl.uniform3fv(pr.u.uFog, this.fog);
    gl.uniform1f(pr.u.uTime, this.time);
    gl.uniform1f(pr.u.uAlpha, opts.alpha === undefined ? 1 : opts.alpha);
    gl.uniform1f(pr.u.uWater, opts.water ? 1 : 0);
    gl.uniform1f(pr.u.uFogDensity, this.fogDensity);
    gl.uniform1f(pr.u.uUseTex, opts.texture ? 1 : 0);
    gl.uniform1f(pr.u.uTexMode, opts.terrain ? 1 : 0);
    const sc = opts.uvScroll || [0, 0];
    gl.uniform2f(pr.u.uUvScroll, sc[0], sc[1]);
    if (opts.texture) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, opts.texture);
      gl.uniform1i(pr.u.uTex, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    for (const k of ['aPos', 'aNor', 'aCol', 'aEmi', 'aUv']) gl.disableVertexAttribArray(pr.a[k]);
    gl.depthMask(true); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  // Upload a canvas as a texture (procedural ground/water, instrument panel).
  canvasTexture(canvas, repeat = true) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }
  // Upload an image/canvas; POT images get mipmaps, NPOT clamp+linear.
  imageTexture(img, repeat = true) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const pot = (n) => (n & (n - 1)) === 0;
    const canRepeat = repeat && pot(img.width) && pot(img.height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER,
      canRepeat ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    const wrap = canRepeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (canRepeat) gl.generateMipmap(gl.TEXTURE_2D);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT,
      Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
  }
  setSkyTexture(tex) { this.skyTex = tex; }
  updateCanvasTexture(tex, canvas) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  // Soft radial sprite texture, painted procedurally (clouds / glow).
  makeSoftTexture(blobs = 26, seed = 7) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < blobs; i++) {
      const bx = 128 + (rnd() - 0.5) * 150, by = 138 + (rnd() - 0.5) * 62, r = 26 + rnd() * 52;
      const g = x.createRadialGradient(bx, by, 0, bx, by, r);
      g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(bx, by, r, 0, 7); x.fill();
    }
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
  // items: [{pos, size, alpha}] camera-facing quads.
  drawSprites(tex, items, tint, camR, camU, additive = false) {
    if (!items.length) return;
    const gl = this.gl, pr = this.spriteProg;
    if (additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    const data = new Float32Array(items.length * 6 * 7);
    let o = 0;
    const corners = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];
    for (const it of items) for (const [ux, uy] of corners) {
      data[o++] = it.pos[0]; data[o++] = it.pos[1]; data[o++] = it.pos[2];
      data[o++] = ux; data[o++] = uy; data[o++] = it.size; data[o++] = it.alpha;
    }
    gl.useProgram(pr.p); gl.depthMask(false);
    const buf = this.dynBuf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    const stride = 7 * 4;
    const bind = (loc, size, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); };
    bind(pr.a.aPos, 3, 0); bind(pr.a.aUv, 2, 12); bind(pr.a.aSize, 1, 20); bind(pr.a.aAlpha, 1, 24);
    gl.uniformMatrix4fv(pr.u.uView, false, this.view);
    gl.uniformMatrix4fv(pr.u.uProj, false, this.proj);
    gl.uniform3fv(pr.u.uRight, camR); gl.uniform3fv(pr.u.uUp, camU);
    gl.uniform3fv(pr.u.uTint, tint); gl.uniform3fv(pr.u.uFog, this.fog);
    gl.uniform1f(pr.u.uFogDensity, this.fogDensity);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(pr.u.uTex, 0);
    gl.drawArrays(gl.TRIANGLES, 0, items.length * 6);
    for (const k of ['aPos', 'aUv', 'aSize', 'aAlpha']) gl.disableVertexAttribArray(pr.a[k]);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  // particles: flat Float32Array stride 8: x y z size r g b a
  drawPoints(data, count, additive = true) {
    if (!count) return;
    const gl = this.gl, pr = this.pointProg;
    gl.useProgram(pr.p); gl.depthMask(false);
    if (additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    const buf = this.dynBuf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 8), gl.DYNAMIC_DRAW);
    const stride = 8 * 4;
    const bind = (loc, size, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); };
    bind(pr.a.aPos, 3, 0); bind(pr.a.aSize, 1, 12); bind(pr.a.aCol, 4, 16);
    gl.uniformMatrix4fv(pr.u.uView, false, this.view);
    gl.uniformMatrix4fv(pr.u.uProj, false, this.proj);
    gl.uniform1f(pr.u.uScale, this.heightPx * 0.9);
    gl.drawArrays(gl.POINTS, 0, count);
    for (const k of ['aPos', 'aSize', 'aCol']) gl.disableVertexAttribArray(pr.a[k]);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
}

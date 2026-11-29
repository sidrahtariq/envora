// Raw WebGL2 terrain renderer for the ENVORA terrain-based environmental digital twin.
export type Cam = { yaw: number; pitch: number; dist: number; tx: number; tz: number };
export type Scene = { n: number; h: Float32Array; wM: number; hM: number; min: number; max: number; bbox: number[] };
type Prism = { poly: number[][]; bldH: number; color: [number, number, number, number] };

function mul(a: number[], b: number[]) { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
function persp(fov: number, asp: number, n: number, f: number) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
function lookAt(e: number[], c: number[], u: number[]) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; const zl = Math.hypot(...z); z = z.map(v => v / zl);
  let x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]]; const xl = Math.hypot(...x); x = x.map(v => v / xl);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1];
}
function inv(m: number[]) {
  const a = m, o = new Array(16); const s0 = a[0] * a[5] - a[4] * a[1], s1 = a[0] * a[6] - a[4] * a[2], s2 = a[0] * a[7] - a[4] * a[3], s3 = a[1] * a[6] - a[5] * a[2], s4 = a[1] * a[7] - a[5] * a[3], s5 = a[2] * a[7] - a[6] * a[3];
  const c5 = a[10] * a[15] - a[14] * a[11], c4 = a[9] * a[15] - a[13] * a[11], c3 = a[9] * a[14] - a[13] * a[10], c2 = a[8] * a[15] - a[12] * a[11], c1 = a[8] * a[14] - a[12] * a[10], c0 = a[8] * a[13] - a[12] * a[9];
  const d = 1 / (s0 * c5 - s1 * c4 + s2 * c3 + s3 * c2 - s4 * c1 + s5 * c0);
  o[0] = (a[5] * c5 - a[6] * c4 + a[7] * c3) * d; o[1] = (-a[1] * c5 + a[2] * c4 - a[3] * c3) * d; o[2] = (a[13] * s5 - a[14] * s4 + a[15] * s3) * d; o[3] = (-a[9] * s5 + a[10] * s4 - a[11] * s3) * d;
  o[4] = (-a[4] * c5 + a[6] * c2 - a[7] * c1) * d; o[5] = (a[0] * c5 - a[2] * c2 + a[3] * c1) * d; o[6] = (-a[12] * s5 + a[14] * s2 - a[15] * s1) * d; o[7] = (a[8] * s5 - a[10] * s2 + a[11] * s1) * d;
  o[8] = (a[4] * c4 - a[5] * c2 + a[7] * c0) * d; o[9] = (-a[0] * c4 + a[1] * c2 - a[3] * c0) * d; o[10] = (a[12] * s4 - a[13] * s2 + a[15] * s0) * d; o[11] = (-a[8] * s4 + a[9] * s2 - a[11] * s0) * d;
  o[12] = (-a[4] * c3 + a[5] * c1 - a[6] * c0) * d; o[13] = (a[0] * c3 - a[1] * c1 + a[2] * c0) * d; o[14] = (-a[12] * s3 + a[13] * s1 - a[14] * s0) * d; o[15] = (a[8] * s3 - a[9] * s1 + a[10] * s0) * d;
  return o;
}
const VS = `#version 300 es
in vec3 aPos; in vec2 aUv; in vec2 aSlope; in vec4 aCol;
uniform mat4 uVP; uniform float uExag; uniform float uMin;
out vec2 vUv; out vec3 vN; out float vD; out vec4 vCol; out float vH;
void main(){ vec3 p=vec3(aPos.x,(aPos.y-uMin)*uExag,aPos.z); gl_Position=uVP*vec4(p,1.0); vUv=aUv; vN=normalize(vec3(-aSlope.x*uExag,1.0,-aSlope.y*uExag)); vD=gl_Position.w; vCol=aCol; vH=aPos.y; }`;
const FS = `#version 300 es
precision highp float; in vec2 vUv; in vec3 vN; in float vD; in vec4 vCol; in float vH;
uniform sampler2D uTex; uniform sampler2D uShade; uniform int uMode; uniform float uShadeAmt; uniform float uFog; uniform float uMin; uniform float uMax; uniform float uHyps;
out vec4 o;
vec3 ramp(float t){ vec3 a=vec3(0.07,0.30,0.30), b=vec3(0.55,0.70,0.35), c=vec3(0.80,0.62,0.38), d=vec3(0.95,0.93,0.88); return t<0.4? mix(a,b,t/0.4): t<0.75? mix(b,c,(t-0.4)/0.35): mix(c,d,(t-0.75)/0.25); }
void main(){
  vec3 L=normalize(vec3(-0.5,0.8,-0.35)); vec3 col; float a=1.0;
  if(uMode==1){ float l=0.6+0.4*abs(dot(normalize(vN),L)); col=vCol.rgb*l; a=vCol.a; }
  else if(uMode==2){ col=vCol.rgb; a=vCol.a; }
  else { vec4 t=texture(uTex,vUv); col=t.rgb; if(uHyps>0.5){ col=mix(col,ramp((vH-uMin)/max(uMax-uMin,1.0)),0.55);} float sh=texture(uShade,vUv).r; col*=mix(1.0,sh*1.35,uShadeAmt); float l=0.75+0.35*dot(normalize(vN),L); col*=l; }
  vec3 bg=vec3(0.027,0.078,0.149); float f=clamp((vD-uFog*0.6)/(uFog*1.8),0.0,0.85); col=mix(col,bg,f);
  o=vec4(col,a); }`;

export class TerrainRenderer {
  gl: WebGL2RenderingContext; prog: WebGLProgram; scene: Scene | null = null; cam: Cam; exag = 1.5; shadeAmt = 0.8; hyps = false;
  vao: WebGLVertexArrayObject | null = null; idxCount = 0; tex: WebGLTexture; shade: WebGLTexture; prisms: Prism[] = []; ring: number[][] | null = null;
  dyn: { vao: WebGLVertexArrayObject; n: number; mode: number; kind: number }[] = [];
  vp: number[] = []; W = 1; H = 1; ok = true; showTerrain = true;
  constructor(public canvas: HTMLCanvasElement, cam: Cam) {
    this.cam = cam; const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true }) as WebGL2RenderingContext;
    if (!gl) { this.ok = false; this.gl = null as any; this.prog = null as any; this.tex = null as any; this.shade = null as any; return; }
    this.gl = gl; const sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) || "shader"); return x; };
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(p, 0, "aPos"); gl.bindAttribLocation(p, 1, "aUv"); gl.bindAttribLocation(p, 2, "aSlope"); gl.bindAttribLocation(p, 3, "aCol"); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link"); this.prog = p;
    const mk = (r: number) => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, r, r, 255])); return t; };
    this.tex = mk(40); this.shade = mk(200);
  }
  resize() { const d = Math.min(devicePixelRatio || 1, 2), w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (this.canvas.width !== Math.round(w * d) || this.canvas.height !== Math.round(h * d)) { this.canvas.width = Math.round(w * d); this.canvas.height = Math.round(h * d); } this.W = w; this.H = h; }
  setScene(s: Scene) {
    if (!this.ok) return; const gl = this.gl; this.scene = s; const n = s.n; const dx = s.wM / (n - 1), dz = s.hM / (n - 1);
    const V = new Float32Array(n * n * 7); const hh = (r: number, c: number) => s.h[Math.min(n - 1, Math.max(0, r)) * n + Math.min(n - 1, Math.max(0, c))];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const i = (r * n + c) * 7; V[i] = -s.wM / 2 + c * dx; V[i + 1] = s.h[r * n + c]; V[i + 2] = -s.hM / 2 + r * dz; V[i + 3] = c / (n - 1); V[i + 4] = r / (n - 1); V[i + 5] = (hh(r, c + 1) - hh(r, c - 1)) / (2 * dx); V[i + 6] = (hh(r + 1, c) - hh(r - 1, c)) / (2 * dz); }
    const I = new Uint32Array((n - 1) * (n - 1) * 6); let k = 0; for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const a = r * n + c, b = a + 1, d = a + n, e = d + 1; I[k++] = a; I[k++] = d; I[k++] = b; I[k++] = b; I[k++] = d; I[k++] = e; }
    this.idxCount = I.length; this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, V, gl.STATIC_DRAW);
    const st = 28; gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, st, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, st, 20);
    gl.disableVertexAttribArray(3); gl.vertexAttrib4f(3, 1, 1, 1, 1);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW); gl.bindVertexArray(null);
    this.rebuildOverlay();
  }
  setTexture(img: TexImageSource, which: "tex" | "shade" = "tex") {
    if (!this.ok) return; const gl = this.gl; const t = this[which]; gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  toLocal(lon: number, lat: number) { const b = this.scene!.bbox; return [(lon - b[0]) / (b[2] - b[0]) * this.scene!.wM - this.scene!.wM / 2, (b[3] - lat) / (b[3] - b[1]) * this.scene!.hM - this.scene!.hM / 2]; }
  toLonLat(x: number, z: number) { const b = this.scene!.bbox; return [b[0] + (x + this.scene!.wM / 2) / this.scene!.wM * (b[2] - b[0]), b[3] - (z + this.scene!.hM / 2) / this.scene!.hM * (b[3] - b[1])]; }
  heightAt(x: number, z: number) {
    const s = this.scene; if (!s) return 0; const n = s.n; const u = (x + s.wM / 2) / s.wM * (n - 1), v = (z + s.hM / 2) / s.hM * (n - 1);
    if (u < 0 || v < 0 || u > n - 1 || v > n - 1) return NaN; const c = Math.min(n - 2, Math.floor(u)), r = Math.min(n - 2, Math.floor(v)), fu = u - c, fv = v - r;
    const g = (rr: number, cc: number) => s.h[rr * n + cc]; return (g(r, c) * (1 - fu) + g(r, c + 1) * fu) * (1 - fv) + (g(r + 1, c) * (1 - fu) + g(r + 1, c + 1) * fu) * fv;
  }
  setFootprint(prisms: Prism[], ringLonLat: number[][] | null) { this.prisms = prisms; this.ring = ringLonLat; if (this.scene) this.rebuildOverlay(); }
  private buf(data: number[], mode: number, kind: number) {
    const gl = this.gl; const vao = gl.createVertexArray()!; gl.bindVertexArray(vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const st = 28; gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0); gl.disableVertexAttribArray(1); gl.vertexAttrib2f(1, 0, 0); gl.disableVertexAttribArray(2); gl.vertexAttrib2f(2, 0, 0);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 28, 12); gl.bindVertexArray(null); return { vao, n: data.length / 7, mode, kind };
  }
  rebuildOverlay() {
    if (!this.ok || !this.scene) return; this.dyn = []; const tri: number[] = [], lines: number[] = [];
    const push = (a: number[], p: number[], c: number[]) => a.push(p[0], p[1], p[2], c[0], c[1], c[2], c[3]);
    for (const pr of this.prisms) {
      const pts = pr.poly.map(([lo, la]) => this.toLocal(lo, la)); const gs = pts.map(([x, z]) => this.heightAt(x, z)).map(v => isFinite(v) ? v : this.scene!.min); const base = Math.min(...gs) - 2; const top = Math.max(...gs) + pr.bldH; const c = pr.color; const dark = [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7, c[3]];
      for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; const a = [pts[i][0], base, pts[i][1]], b = [pts[j][0], base, pts[j][1]], a2 = [pts[i][0], top, pts[i][1]], b2 = [pts[j][0], top, pts[j][1]]; [a, b, b2, a, b2, a2].forEach(p => push(tri, p, dark)); }
      for (let i = 1; i < pts.length - 1; i++) [0, i, i + 1].forEach(q => push(tri, [pts[q][0], top, pts[q][1]], c));
      for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; push(lines, [pts[i][0], top + 0.5, pts[i][1]], [1, 1, 1, 1]); push(lines, [pts[j][0], top + 0.5, pts[j][1]], [1, 1, 1, 1]); }
    }
    if (this.ring) for (let i = 0; i < this.ring.length - 1; i++) for (const q of [i, i + 1]) { const [x, z] = this.toLocal(this.ring[q][0], this.ring[q][1]); const h = this.heightAt(x, z); push(lines, [x, (isFinite(h) ? h : this.scene.min) + 3, z], [0.16, 0.77, 0.91, 1]); }
    if (tri.length) this.dyn.push(this.buf(tri, this.gl.TRIANGLES, 1)); if (lines.length) this.dyn.push(this.buf(lines, this.gl.LINES, 2));
  }
  eye() { const c = this.cam; const s = this.scene!; const ty = this.heightAt(c.tx, c.tz); const base = (isFinite(ty) ? ty : s.min) - s.min; const ty2 = base * this.exag; return { e: [c.tx + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), ty2 + c.dist * Math.sin(c.pitch), c.tz + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw)], t: [c.tx, ty2, c.tz] }; }
  render() {
    if (!this.ok || !this.scene || !this.vao) return; const gl = this.gl; this.resize(); gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.027, 0.078, 0.149, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    const { e, t } = this.eye(); const s = this.scene; const ext = Math.max(s.wM, s.hM);
    const P = persp(0.8, this.W / this.H, ext / 400, ext * 6); const Vm = lookAt(e, t, [0, 1, 0]); this.vp = mul(P, Vm);
    gl.useProgram(this.prog); const U = (n: string) => gl.getUniformLocation(this.prog, n);
    gl.uniformMatrix4fv(U("uVP"), false, new Float32Array(this.vp)); gl.uniform1f(U("uExag"), this.exag); gl.uniform1f(U("uMin"), s.min); gl.uniform1f(U("uMax"), s.max); gl.uniform1f(U("uShadeAmt"), this.shadeAmt); gl.uniform1f(U("uFog"), ext); gl.uniform1f(U("uHyps"), this.hyps ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(U("uTex"), 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shade); gl.uniform1i(U("uShade"), 1);
    gl.uniform1i(U("uMode"), 0); gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.idxCount, gl.UNSIGNED_INT, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (const d of this.dyn) { gl.uniform1i(U("uMode"), d.kind); gl.bindVertexArray(d.vao); gl.drawArrays(d.mode, 0, d.n); }
    gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
  // Cast a ray through the pixel and march it against the height field.
  pick(px: number, py: number): { x: number; z: number; h: number; lon: number; lat: number } | null {
    if (!this.scene || !this.vp.length) return null; const iv = inv(this.vp); const nx = px / this.W * 2 - 1, ny = 1 - py / this.H * 2;
    const unp = (z: number) => { const v = [nx, ny, z, 1]; const o = [0, 0, 0, 0]; for (let i = 0; i < 4; i++) o[i] = iv[i] * v[0] + iv[4 + i] * v[1] + iv[8 + i] * v[2] + iv[12 + i] * v[3]; return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; };
    const a = unp(-1), b = unp(1); const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const len = Math.hypot(...d); const s = this.scene; const step = Math.max(s.wM, s.hM) / 700; const N = Math.ceil(len / step);
    let prev = 0, hit: number | null = null; for (let i = 0; i < Math.min(N, 3500); i++) { const tt = i / N; const x = a[0] + d[0] * tt, y = a[1] + d[1] * tt, z = a[2] + d[2] * tt; const h = this.heightAt(x, z); if (!isFinite(h)) continue; const gy = (h - s.min) * this.exag; if (y <= gy) { hit = tt; break; } prev = tt; }
    if (hit === null) return null; let lo = prev, hi = hit; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; const x = a[0] + d[0] * m, z = a[2] + d[2] * m, y = a[1] + d[1] * m; const h = this.heightAt(x, z); if (isFinite(h) && y <= (h - s.min) * this.exag) hi = m; else lo = m; }
    const x = a[0] + d[0] * hi, z = a[2] + d[2] * hi; const h = this.heightAt(x, z); if (!isFinite(h)) return null; const [lon, lat] = this.toLonLat(x, z); return { x, z, h, lon, lat };
  }
}

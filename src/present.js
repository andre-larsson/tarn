// The cable and the television. The console's picture goes to the screen in one
// of three ways: untouched, through composite video (which blurs colour far more
// than brightness, and so melts the dither), or on a tube. The shader is the one
// from the ps1-gfx project, without three.js.

const VERT = `attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `precision highp float;
varying vec2 uv; uniform sampler2D tex; uniform vec2 src, outp; uniform int mode; uniform float bars;
vec3 yiq(vec3 c){ return vec3(dot(c, vec3(.299, .587, .114)), dot(c, vec3(.596, -.274, -.322)), dot(c, vec3(.211, -.523, .312))); }
vec3 rgb(vec3 c){ return vec3(dot(c, vec3(1., .956, .621)), dot(c, vec3(1., -.272, -.647)), dot(c, vec3(1., -1.106, 1.703))); }
vec2 crisp(vec2 px, vec2 scale){ vec2 s = max(scale, vec2(1.)), f = fract(px); return floor(px) + clamp(f * s, 0., .5) + clamp((f - 1.) * s + .5, 0., .5); }
void main(){
  vec2 v = uv; v.y = (v.y - .5) * bars + .5;                    // 50 Hz sets show more lines than the game draws
  if (v.y < 0. || v.y > 1.) { gl_FragColor = vec4(0., 0., 0., 1.); return; }
  vec2 px = v * src, scale = outp / src; scale.y /= bars; vec2 sc = crisp(px, scale);
  if (mode == 0) { gl_FragColor = vec4(texture2D(tex, sc / src).rgb, 1.); return; }
  float k = src.x / 320., y = 0., wy = 0., wc = 0.; vec2 iq = vec2(0.);
  for (int i = -4; i <= 4; i++) { float o = float(i) * .4; vec3 c = yiq(texture2D(tex, vec2((px.x + o * k) / src.x, sc.y / src.y)).rgb); float a = exp(-o * o / .32), b = exp(-o * o / 2.4); y += c.x * a; wy += a; iq += c.yz * b; wc += b; }
  vec3 c = clamp(rgb(vec3(y / wy, iq / wc)), 0., 1.);
  if (mode == 2) {
    float lines = step(src.y, 300.) * clamp((scale.y - 2.) / 1.5, 0., 1.), luma = dot(c, vec3(.299, .587, .114)), d = abs(fract(px.y) - .5) * 2.;
    c *= 1. - lines * smoothstep(.3, 1., d) * (.62 - .3 * luma);
    float s = mod(floor(gl_FragCoord.x), 3.); vec3 m = vec3(s < .5 ? 1.06 : .97, abs(s - 1.) < .5 ? 1.06 : .97, s > 1.5 ? 1.06 : .97);
    c *= mix(vec3(1.), m, clamp(scale.x - 1., 0., 1.)); vec2 q = uv * 2. - 1.; c *= 1. - .16 * dot(q * q, q * q); c *= 1. + .22 * lines;
  }
  gl_FragColor = vec4(c, 1.);
}`;

export class Screen {
  constructor(canvas) {
    this.canvas = canvas; this.mode = 'composite'; this.bars = 1; this.px = new Uint8Array(320 * 240 * 4);
    const gl = this.gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) { this.ctx = canvas.getContext('2d'); this.small = document.createElement('canvas'); return; }
    this.init();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.init(); });
  }
  init() {
    const gl = this.gl, sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p); gl.useProgram(p);
    this.u = Object.fromEntries(['src', 'outp', 'mode', 'bars'].map((n) => [n, gl.getUniformLocation(p, n)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const a = gl.getAttribLocation(p, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  resize() {
    const r = this.canvas.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1), w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }
  show(gpu) {
    const { w, h } = gpu.disp, n = w * h * 4, gl = this.gl;
    if (this.px.length !== n) this.px = new Uint8Array(n);
    gpu.scanout(this.px); this.resize();
    if (!gl) { const s = this.small; s.width = w; s.height = h; s.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(this.px.buffer), w, h), 0, 0); this.ctx.imageSmoothingEnabled = false; this.ctx.drawImage(s, 0, 0, this.canvas.width, this.canvas.height); return; }
    if (this.lost) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.px);
    gl.uniform2f(this.u.src, w, h); gl.uniform2f(this.u.outp, this.canvas.width, this.canvas.height); gl.uniform1i(this.u.mode, { sharp: 0, composite: 1, crt: 2 }[this.mode]); gl.uniform1f(this.u.bars, this.bars); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

import type { PartName, Skin } from "./skin";

/**
 * Draws a girl straight onto a visible canvas. Every girl has a WebGL context of her own:
 * sharing one would mean copying each frame, which costs more than drawing it.
 */
const VERTEX = `#version 300 es
in vec4 p; uniform vec4 frame; out vec2 uv;
void main() { uv = p.zw; vec2 q = (p.xy - frame.xy) / frame.zw; gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., 0, 1); }`;
const FRAGMENT = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D art; uniform float alpha; uniform vec4 clip; out vec4 color;
void main() { color = texture(art, uv, -0.6) * alpha; if (clip.x > 0.) color *= texture(art, uv * clip.xy + clip.zw).a; }`;

const images = new Map<string, HTMLImageElement>();
const arrivals = new Set<() => void>();

/** A picture once it is there, or null while it loads. */
function imageOf(url: string): HTMLImageElement | null {
  const known = images.get(url);
  if (known) return known.complete && known.naturalWidth > 0 ? known : null;
  const image = new Image();
  images.set(url, image);
  image.onload = () => arrivals.forEach((run) => run());
  image.onerror = () => images.delete(url);
  image.src = url;
  return null;
}

/** Calls back when a picture has arrived, so that what stands still can be drawn again. */
export function onArrival(run: () => void): () => void {
  arrivals.add(run);
  return () => arrivals.delete(run);
}

export type Frame = [x: number, y: number, w: number, h: number];
/** `clip` takes places in the picture of the part to places in another piece, which it only shows up on. */
export type Layer = [part: PartName, picture: string, alpha?: number, clip?: readonly [number, number, number, number]];

const WHOLE = [0, 0, 0, 0] as const;

export class Painter {
  private readonly gl: WebGL2RenderingContext;
  private textures = new Map<string, WebGLTexture>();
  /** Built with the first frame, and again when the system has thrown everything away. */
  private ready = false;
  private program: WebGLProgram | null = null;
  private buffers: Array<WebGLBuffer | null> = [];
  private alpha: WebGLUniformLocation | null = null;
  private clip: WebGLUniformLocation | null = null;

  /** `frame` is the area of the drawing the canvas shows. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly skin: Skin,
    private readonly frame: Frame
  ) {
    // The edges are soft in the pictures already, so there is nothing to smooth.
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) throw new Error("WebGL 2 is not available");
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", this.lost);
  }

  private readonly lost = (e: Event) => {
    // Without this the browser would not bring it back after sleep or a driver reset.
    e.preventDefault();
    this.ready = false;
    this.textures = new Map();
  };

  private prepare() {
    const { gl, skin } = this;
    const program = (this.program = gl.createProgram());
    if (!program) return;
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, "p");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.uniform4fv(gl.getUniformLocation(program, "frame"), this.frame);
    this.alpha = gl.getUniformLocation(program, "alpha");
    this.clip = gl.getUniformLocation(program, "clip");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    const [points, indices] = (this.buffers = [gl.createBuffer(), gl.createBuffer()]);
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferData(gl.ARRAY_BUFFER, skin.points.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, skin.indices, gl.STATIC_DRAW);
    this.ready = true;
  }

  private textureOf(url: string): WebGLTexture | null {
    const known = this.textures.get(url);
    if (known) return known;
    const image = imageOf(url);
    const { gl } = this;
    const texture = image && gl.createTexture();
    if (!texture) return null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    // They are drawn several times smaller than they are painted.
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.set(url, texture);
    return texture;
  }

  /** Sends the mesh as it is bent right now; call it once before painting a frame. */
  pose() {
    if (this.gl.isContextLost()) return;
    if (!this.ready) this.prepare();
    if (this.ready) this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, this.skin.points);
  }

  /** Draws parts of her in order. Returns false while a picture is missing. */
  paint(layers: Layer[]): boolean {
    const { gl, canvas, skin } = this;
    if (!this.ready) return false;
    const pictures = layers.map(([, url]) => this.textureOf(url));
    if (pictures.some((t) => !t)) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let bound: WebGLTexture | null = null;
    layers.forEach(([name, , alpha = 1, clip = WHOLE], i) => {
      const part = skin.parts[name];
      if (!part) return;
      if (pictures[i] !== bound) gl.bindTexture(gl.TEXTURE_2D, (bound = pictures[i]));
      gl.uniform1f(this.alpha, alpha);
      gl.uniform4f(this.clip, ...clip);
      gl.drawElements(gl.TRIANGLES, part.indices, gl.UNSIGNED_SHORT, part.firstIndex * 2);
    });
    return true;
  }

  /** Gives the graphics memory back; the canvas can be used again, for other clothes. */
  close() {
    const { gl, canvas } = this;
    canvas.removeEventListener("webglcontextlost", this.lost);
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.buffers.forEach((b) => gl.deleteBuffer(b));
    gl.deleteProgram(this.program);
    // Browsers allow only so many contexts at a time.
    window.setTimeout(() => {
      if (!canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
    });
  }
}

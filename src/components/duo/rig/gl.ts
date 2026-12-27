import type { PartName, Skin } from "./skin";
import { CUFF_ROW, ELBOW_ROW } from "./arm";

/**
 * Draws a girl straight onto a visible canvas. Every girl has a WebGL context of her own:
 * sharing one would mean copying each frame, which costs more than drawing it.
 */
const VERTEX = `#version 300 es
in vec4 p; uniform vec4 frame; out vec2 uv;
uniform mat3x2 toElbow;
out vec2 joint;
void main() {
  uv = p.zw;
  joint = toElbow * vec3(p.xy, 1.);
  vec2 q = (p.xy - frame.xy) / frame.zw;
  gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., 0, 1);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
in vec2 joint;
uniform sampler2D art;
uniform float alpha;
uniform vec4 clip;
uniform int panel;
uniform vec4 seam;
uniform vec2 fold;
uniform vec3 irisTone;
out vec4 color;
void main() {
  color = texture(art, uv, -0.6) * alpha;
  if (panel == 1) {
    // Open the inner line of the shoulder. Extend only the fabric colour
    // under the neckline, preserving the outer silhouette and its ink.
    float outwards = (uv.x - clip.y) * clip.z;
    float down = (uv.y - clip.w) * clip.x;
    float join = (1. - smoothstep(-.04,.29,down)) * (1. - smoothstep(.03,.32,outwards));
    if (join > .001) {
      vec2 centre = vec2(clip.y, max(uv.y, clip.w));
      vec4 fill = texture(art, centre, -.6);
      float radius = length(vec2(outwards / .235, down / .15));
      float cap = 1. - smoothstep(.90, 1., radius);
      color = mix(color, fill * max(cap, color.a), join);
    }
  } else if (panel == 2 || panel == 3 || panel == 4) {
    // A second, masked pass of the original neckline, including its trim.
    float x = abs(uv.x - clip.y) * clip.z;
    float y = (uv.y - clip.w) * clip.x;
    float edge = 1. - .11 * smoothstep(-.65,.1,y) - .14 * smoothstep(.1,1.2,y);
    float pinafore = .995 - .09 * smoothstep(-.42,-.08,y) + .052 * smoothstep(.0,.9,y);
    if (panel == 3) {
      // The old drawing has a strip of white shirt beside the dark vest.
      // Its exposed contour belongs to the moving sleeve.
      color *= 1. - smoothstep(pinafore + .007, pinafore + .026, x)
                    * smoothstep(-.46,-.32,y) * (1. - smoothstep(.63,.83,y));
    } else {
      if (panel == 4) edge = pinafore;
      float end = panel == 4 ? 1.58 : 1.;
      color *= (1. - smoothstep(edge-.014,edge+.014,x)) * (1. - smoothstep(end-.04,end+.04,y));
    }
  } else if (panel == 6) {
    // Renako's original leg art has a scalloped rose stripe across each knee.
    float height = (uv.y - clip.w) * clip.x;
    float knee = smoothstep(.32,.40,height) * (1.-smoothstep(.47,.53,height));
    if (knee > 0. && color.r > .8 && color.a > .95) {
      vec3 skin = vec3(1.,.881,.807);
      color.rgb = mix(color.rgb, skin * color.a, knee * .87);
    }
  } else if (panel >= 7 && color.a > .4) {
    vec2 q = (uv - clip.xy) * clip.zw;
    vec3 rgb = color.rgb / color.a;
    if (panel == 7) {
      // Warm apricot at the tips of Yu's hair, gold at the roots.
      float gold = smoothstep(.22, .46, rgb.r - rgb.b) * smoothstep(.10, .23, rgb.g - rgb.b);
      float tip = smoothstep(.55, .98, q.y);
      rgb = mix(rgb, rgb * vec3(.99,.95 - .34*tip, .9) + vec3(.01,.0,.19+.07*tip), gold);
    } else if (panel == 8) {
      float silk = smoothstep(.72,.80,q.x) * smoothstep(.63,.82,rgb.g);
      rgb = mix(rgb, vec3(1.,.988,.965), .82*silk);
    } else if (panel == 10) {
      rgb = mix(rgb, vec3(.81,.85,.97), .19 * smoothstep(.21,.55,rgb.r));
    } else if (panel == 11) {
      rgb = mix(rgb, vec3(.115,.09,.122), .38 * (1. - smoothstep(.26,.67,rgb.r)));
    }
    color.rgb = rgb * color.a;
  } else if (panel == 0 && clip.x > 0.) {
    color *= texture(art, uv * clip.xy + clip.zw).a;
    // Keep the white highlights from the original eye cut-out.
    color.rgb = mix(color.rgb * irisTone, color.rgb, smoothstep(.76,.98,color.g));
  }
  if (panel == 1 || panel == 5) {
    // Two capped segments share one outline. Each pass still covers only
    // its own segment so props can sit between the upper arm and the hand.
    vec2 fore = mat2(fold.x, -fold.y, fold.y, fold.x) * joint;
    float upper = length(vec2(joint.x, max(0., joint.y)));
    float lower = length(vec2(fore.x, min(0., fore.y)));
    float along = panel == 1 ? joint.y : -fore.y;
    float outer = min(upper, lower);
    float own = panel == 1 ? upper : lower;
    float aa = clamp(fwidth(own) * .6, .012, .12);
    float blend = smoothstep(-.84, -.12, along);
    if (blend > .0) {
      vec4 fill = textureLod(art, seam.xy, 0.);
      float alphaEdge = 1. - smoothstep(1.-aa, 1.+aa, own);
      float ink = smoothstep(1.-seam.z-aa, 1.-seam.z+aa, outer);
      // A short soft crease only on the inside of a deeply folded sleeve.
      float crease = smoothstep(.55, 1., -fold.x) * smoothstep(.32, .88, -along)
                   * smoothstep(.65, .97, own) * seam.w;
      vec4 joined = mix(fill, vec4(.245,.151,.174,1.), max(ink, crease)) * alphaEdge;
      color = mix(color, joined, blend);
    }
  }
}`;

const images = new Map<string, HTMLImageElement>();
const arrivals = new Set<() => void>();

/** A picture once it is there, or null while it loads. */
export function imageOf(url: string): HTMLImageElement | null {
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
export type Panel = "upper" | "forearm" | "hand" | "collar";
export type Layer = [part: PartName, picture: string, alpha?: number, clip?: readonly [number, number, number, number], panel?: Panel];

const WHOLE = [0, 0, 0, 0] as const;
const hairPanels: Record<string, number> = { yu: 7, haruka: 8, hinako: 10, airi: 11 };

/** Convert atlas coordinates to local drawing units without sampling
 * neighbouring parts of the texture. The two arms share the same mask. */
function seamOf(skin: Skin, name: "armL" | "armR" | "torso") {
  const part = skin.parts[name]!;
  const [u0, v0, u1, v1, left, top, width, height] = part.piece;
  const du = (u1 - u0) / width, dv = (v1 - v0) / height;
  if (name === "torso") {
    const [x, y] = skin.body.shoulder;
    const reach = x + (skin.art === "koito" && skin.outfit === "uniform" ? 17 : 7);
    return [1 / (dv * 95), u0 + (512 - left) * du, 1 / (du * reach), v0 + (y - top) * dv] as const;
  }
  return [1 / (dv * skin.body.elbow), u0 - left * du, (name === "armL" ? -1 : 1) / (u1 - u0), v0 - top * dv] as const;
}

export class Painter {
  private readonly gl: WebGL2RenderingContext;
  private readonly masks: Record<"armL" | "armR" | "torso", ReturnType<typeof seamOf>>;
  private readonly pinafore: boolean;
  private textures = new Map<string, WebGLTexture>();
  /** Built with the first frame, and again when the system has thrown everything away. */
  private ready = false;
  private program: WebGLProgram | null = null;
  private buffers: Array<WebGLBuffer | null> = [];
  private alpha: WebGLUniformLocation | null = null;
  private clip: WebGLUniformLocation | null = null;
  private panel: WebGLUniformLocation | null = null;
  private seam: WebGLUniformLocation | null = null;
  private fold: WebGLUniformLocation | null = null;
  private toElbow: WebGLUniformLocation | null = null;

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
    this.pinafore = skin.art === "koito" && skin.outfit === "uniform";
    this.masks = { armL: seamOf(skin, "armL"), armR: seamOf(skin, "armR"), torso: seamOf(skin, "torso") };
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
    const tone = skin.art === "airi" ? [0.71, 0.87, 0.77] : skin.art === "hinako" ? [0.9, 1.05, 1.16] : [1, 1, 1];
    gl.uniform3fv(gl.getUniformLocation(program, "irisTone"), tone);
    gl.uniform4fv(gl.getUniformLocation(program, "frame"), this.frame);
    this.alpha = gl.getUniformLocation(program, "alpha");
    this.clip = gl.getUniformLocation(program, "clip");
    this.panel = gl.getUniformLocation(program, "panel");
    this.seam = gl.getUniformLocation(program, "seam");
    this.fold = gl.getUniformLocation(program, "fold");
    this.toElbow = gl.getUniformLocation(program, "toElbow");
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
    layers.forEach(([name, , alpha = 1, clip = WHOLE, panel], i) => {
      const part = skin.parts[name];
      if (!part) return;
      if (pictures[i] !== bound) gl.bindTexture(gl.TEXTURE_2D, (bound = pictures[i]));
      gl.uniform1f(this.alpha, alpha);
      const knee = skin.art === "renako" && skin.outfit === "uniform" && (name === "legL" || name === "legR");
      const hair = (name === "front" || name === "back") ? hairPanels[skin.art] : 0;
      let mode = hair || 0;
      if (panel === "upper") mode = 1;
      else if (panel === "forearm") mode = 5;
      else if (panel === "collar") mode = this.pinafore ? 4 : 2;
      else if (name === "torso" && this.pinafore) mode = 3;
      else if (knee) mode = 6;
      gl.uniform1i(this.panel, mode);
      if (mode === 1 || mode === 5) {
        const [u, v, u2, v2, x, y, w, h] = part.piece;
        const [centre, radius, , bare, cut = 0] = skin.seam;
        const du = (u2 - u) / w, dv = (v2 - v) / h;
        const side = name === "armL" ? "L" : "R";
        const { flex } = skin.arms[side]!;
        gl.uniformMatrix3x2fv(this.toElbow, false, skin.elbowFrame[side]);
        gl.uniform2f(this.fold, Math.cos(flex), Math.sin(flex));
        gl.uniform4f(this.seam, u + ((side === "L" ? -centre : centre) - x) * du,
          v + (skin.body.elbow + cut - y) * dv, (bare ? 2.55 : 2.95) / radius, bare ? .08 : .21);
        gl.uniform4f(this.clip, ...this.masks[name === "armL" ? "armL" : "armR"]);
      } else if (hair) {
        const [u, v, u2, v2] = part.piece;
        gl.uniform4f(this.clip, u, v, 1 / (u2 - u), 1 / (v2 - v));
      } else if (knee) {
        gl.uniform4f(this.clip, 1 / (part.piece[3] - part.piece[1]), 0, 0, part.piece[1]);
      } else gl.uniform4f(this.clip, ...(mode >= 2 ? this.masks.torso : clip));
      const row = part.cols * 6;
      const begin = panel === "hand" ? CUFF_ROW - 1 : panel === "forearm" ? ELBOW_ROW : 0;
      const end = panel === "upper" ? ELBOW_ROW : panel === "forearm" ? CUFF_ROW - 1 : part.indices / row;
      gl.drawElements(gl.TRIANGLES, (end - begin) * row, gl.UNSIGNED_SHORT, (part.firstIndex + begin * row) * 2);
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

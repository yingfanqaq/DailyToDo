import { type BufferGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, type ShaderMaterial, SkinnedMesh, type Texture, TextureLoader, Vector3, WebGLRenderer } from "three";
import { clamp, smooth } from "../rig/pose";
import { PROPS, PROPS_PICTURE } from "../rig/rigs";
import type { ModelActor } from "./actor";
import type { Model } from "./asset";
import { Fit } from "./body";
import { SHAPES } from "./faces";
import type { Carried } from "./moves";
import { schoolPaint } from "./school";
import { type Joint, Skeleton } from "./skeleton";
import { SOLID, Springs, STRANDS } from "./springs";
import { toon } from "./toon";

/** What a canvas shows of the plane she stands on, in metres: left, bottom, right, top. */
export type View = [left: number, bottom: number, right: number, top: number];

/** The camera looks from the height of her chest, from far enough away that nothing is distorted. */
const EYE = 1.35;
const FAR = 7;

/** One model on one canvas. */
export class Figure {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(20, 1, 1, 20);
  private readonly skeleton: Skeleton;
  private readonly springs: Springs;
  private readonly face: SkinnedMesh<BufferGeometry, ShaderMaterial>;
  private irisGaze?: Vector3;
  /** What comes and goes with an outfit. */
  private readonly worn: Array<{ mesh: SkinnedMesh; wear: string[] }> = [];
  private readonly crown: Vector3;
  /** Everything that has the shapes of her face, and which is which. */
  private readonly shaped: Array<{ influence: number[]; order: Array<number | undefined> }> = [];
  private readonly lap: Array<{ influence: number[]; index: number }> = [];
  private readonly materials: ShaderMaterial[] = [];
  private readonly prop: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private held: Carried | null = null;
  private grip = 0;
  private outfit = "uniform";

  constructor(private readonly model: Model, canvas: HTMLCanvasElement, view: View) {
    // The canvas has the size it should have already.
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.scene.add(model.root);
    model.root.updateMatrixWorld(true);
    const { figurine } = model;
    this.skeleton = new Skeleton(model.bones, figurine ? new Fit(figurine) : null);
    this.springs = new Springs(this.skeleton, model.bones, figurine?.strands ?? STRANDS, figurine?.solid ?? SOLID);
    this.crown = new Vector3(0, figurine?.crown ?? 1.935, 0);

    const [left, bottom, right, top] = view;
    const { camera } = this;
    camera.position.set((left + right) / 2, EYE, FAR);
    const near = camera.near / FAR;
    const half = ((right - left) / 2) * near;
    camera.projectionMatrix.makePerspective(-half, half, (top - EYE) * near, (bottom - EYE) * near, camera.near, camera.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    // A line of the same strength whatever the size: thin on a small figure, never gone.
    const line = clamp(2.1 / canvas.height, 0.0016, 0.0046);
    for (const { mesh, kind, wear } of model.parts) {
      const cut = kind === "veil" || kind === "cut";
      const clear = kind === "lash";
      const over = kind === "brow";
      const { surface } = mesh.userData;
      const school = figurine?.school && surface ? schoolPaint(figurine, surface) : undefined;
      const paint = toon(model.picture, { shade: kind === "face" || clear || over ? 0 : 1, cut, clear, over, blush: kind === "face" }, school);
      if (figurine) paint.uniforms.cheek.value.set(...figurine.cheek.slice(0, 4));
      if (figurine) paint.uniforms.behind.value = figurine.cheek[4];
      mesh.material = paint;
      if (surface === "ocular") this.irisGaze = paint.uniforms.gaze.value;
      mesh.frustumCulled = false;
      this.materials.push(paint);
      if (wear) this.worn.push({ mesh, wear });
      const names = mesh.morphTargetDictionary;
      if (names && mesh.morphTargetInfluences) {
        const influence = mesh.morphTargetInfluences;
        if (names.seiza !== undefined) this.lap.push({ influence, index: names.seiza });
        if (names.shutL !== undefined) this.shaped.push({ influence, order: SHAPES.map((s) => names[s]) });
      }
      if (kind === "veil" || clear || over || (school && (surface === "iris" || surface === "ocular" || surface === "lip"))) continue;
      const ink = toon(model.picture, { outline: true, cut }, school);
      ink.uniforms.line.value = line * (school?.lineScale ?? 1);
      this.materials.push(ink);
      const outline = new SkinnedMesh(mesh.geometry, ink);
      outline.bind(mesh.skeleton, mesh.bindMatrix);
      outline.morphTargetInfluences = mesh.morphTargetInfluences;
      outline.frustumCulled = false;
      this.scene.add(outline);
      if (wear) this.worn.push({ mesh: outline, wear });
    }
    this.face = model.parts.find((p) => p.kind === "face")?.mesh as SkinnedMesh<BufferGeometry, ShaderMaterial>;

    this.prop = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, alphaTest: 0.35, toneMapped: false }));
    this.prop.visible = false;
    this.prop.frustumCulled = false;
    this.scene.add(this.prop);
  }

  /** Shows what belongs to an outfit; one she doesn't have is her uniform. */
  dress(outfit: string) {
    const has = this.worn.some((w) => w.wear.includes(outfit));
    this.outfit = has ? outfit : "uniform";
    for (const { mesh, wear } of this.worn) mesh.visible = wear.includes(this.outfit);
  }

  /** Puts the actor's pose and face on the model. */
  step(actor: ModelActor, dt: number) {
    actor.self.outfit = this.outfit;
    this.skeleton.solve(actor.shown);
    for (const { influence, index } of this.lap) influence[index] = smooth(this.skeleton.kneel);
    this.springs.step(dt, actor.wind, actor.moved);
    const { weights, blush } = actor.mimic;
    this.irisGaze?.set(weights[SHAPES.indexOf("lookX")], weights[SHAPES.indexOf("lookY")], weights[SHAPES.indexOf("pupil")]);
    for (const { influence, order } of this.shaped) order.forEach((at, i) => { if (at !== undefined) influence[at] = weights[i]; });
    this.face.material.uniforms.blush.value = blush;
    const { head } = this.skeleton.joints;
    actor.tall = head.bring(this.crown, v).y;
    this.carry(actor.carried, dt);
  }

  /** Lets hair and skirt hang still, for a single picture. */
  settle() {
    this.springs.settle();
  }

  private carry(next: Carried | null, dt: number) {
    const swapped = next && this.held && next.what !== this.held.what && !(next.what === "bitten" && this.held.what === "onigiri");
    this.grip = clamp(next && !swapped ? this.grip + dt * 5 : this.grip - dt * 9);
    if (next && (!swapped || this.grip === 0)) this.held = next;
    const { prop, held } = this;
    const piece = held && PROPS[held.what];
    prop.visible = Boolean(piece) && this.grip > 0;
    if (!held || !piece || !prop.visible) return;
    const { joints, fit } = this.skeleton;
    const [x, y, z] = held.off ?? [0, 0, 0];
    prop.quaternion.identity();
    if (held.worn) {
      w.set(x, y, z);
      joints[held.worn].bring(fit?.bring(w) ?? w, prop.position);
      prop.quaternion.copy(joints[held.worn].turn);
    } else {
      const palmOf = (hand: Joint, s: number, out: Vector3) => out.set(0.085 * s, -0.02, 0).multiplyScalar(fit?.arms ?? 1).applyQuaternion(hand.turn).add(hand.at);
      if (held.hand === "both") palmOf(joints.Lhand, -1, v).add(palmOf(joints.Rhand, 1, w)).multiplyScalar(0.5);
      else if (held.hand === "L") palmOf(joints.Lhand, -1, v);
      else palmOf(joints.Rhand, 1, v);
      prop.position.set(v.x + x, v.y + y, v.z + z);
    }
    const [u0, v0, u1, v1, aspect] = piece;
    const size = held.wide * smooth(this.grip);
    prop.scale.set(size, size / aspect, 1);
    prop.rotateZ(((held.turn ?? 0) * -Math.PI) / 180);
    const { map } = prop.material;
    if (!map) {
      if (propsPicture) {
        prop.material.map = propsPicture;
        prop.material.needsUpdate = true;
      } else prop.visible = false;
    }
    const uv = prop.geometry.attributes.uv;
    [u0, 1 - v0, u1, 1 - v0, u0, 1 - v1, u1, 1 - v1].forEach((value, i) => ((uv.array as Float32Array)[i] = value));
    uv.needsUpdate = true;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  close() {
    this.materials.forEach((m) => m.dispose());
    this.prop.geometry.dispose();
    this.prop.material.dispose();
    this.model.picture.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

const v = new Vector3();
const w = new Vector3();
let propsPicture: Texture | null = null;
if (PROPS_PICTURE) new TextureLoader().load(PROPS_PICTURE, (t) => (propsPicture = t));

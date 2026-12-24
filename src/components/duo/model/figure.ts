import { type BufferGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, type ShaderMaterial, SkinnedMesh, type Texture, TextureLoader, Vector3, WebGLRenderer } from "three";
import { clamp, smooth } from "../rig/pose";
import { PROPS, PROPS_PICTURE } from "../rig/rigs";
import type { ModelActor } from "./actor";
import type { Model, PartName } from "./asset";
import { SHAPES } from "./faces";
import type { Carried } from "./moves";
import { type Joint, Skeleton } from "./skeleton";
import { Springs } from "./springs";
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
  private readonly order: number[];
  private readonly materials: ShaderMaterial[] = [];
  private readonly prop: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private held: Carried | null = null;
  private grip = 0;

  constructor(private readonly model: Model, canvas: HTMLCanvasElement, view: View) {
    // The canvas has the size it should have already.
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.scene.add(model.root);
    model.root.updateMatrixWorld(true);
    this.skeleton = new Skeleton(model.bones);
    this.springs = new Springs(this.skeleton, model.bones);

    const [left, bottom, right, top] = view;
    const { camera } = this;
    camera.position.set((left + right) / 2, EYE, FAR);
    const near = camera.near / FAR;
    const half = ((right - left) / 2) * near;
    camera.projectionMatrix.makePerspective(-half, half, (top - EYE) * near, (bottom - EYE) * near, camera.near, camera.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    // A line of the same strength whatever the size: thin on a small figure, never gone.
    const line = clamp(2.1 / canvas.height, 0.0016, 0.0046);
    for (const name of Object.keys(model.parts) as PartName[]) {
      const part = model.parts[name];
      const cut = name === "veil";
      const paint = toon(model.picture, { shade: name === "face" ? 0 : 1, cut, blush: name === "face" });
      part.material = paint;
      part.frustumCulled = false;
      this.materials.push(paint);
      if (cut) continue;
      const ink = toon(model.picture, { outline: true });
      ink.uniforms.line.value = line;
      this.materials.push(ink);
      const outline = new SkinnedMesh(part.geometry, ink);
      outline.bind(part.skeleton, part.bindMatrix);
      outline.morphTargetInfluences = part.morphTargetInfluences;
      outline.frustumCulled = false;
      this.scene.add(outline);
    }
    this.face = model.parts.face as SkinnedMesh<BufferGeometry, ShaderMaterial>;
    const names = this.face.morphTargetDictionary ?? {};
    this.order = SHAPES.map((s) => names[s]);

    this.prop = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, alphaTest: 0.35, toneMapped: false }));
    this.prop.visible = false;
    this.prop.frustumCulled = false;
    this.scene.add(this.prop);
  }

  /** Puts the actor's pose and face on the model. */
  step(actor: ModelActor, dt: number) {
    this.skeleton.solve(actor.shown);
    this.springs.step(dt, actor.wind, actor.moved);
    const { weights, blush } = actor.mimic;
    const influence = this.face.morphTargetInfluences as number[];
    this.order.forEach((at, i) => (influence[at] = weights[i]));
    this.face.material.uniforms.blush.value = blush;
    const { head } = this.skeleton.joints;
    actor.tall = head.bring(CROWN, v).y;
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
    const { Lhand, Rhand } = this.skeleton.joints;
    const palmOf = (hand: Joint, s: number, out: Vector3) => out.set(0.085 * s, -0.02, 0).applyQuaternion(hand.turn).add(hand.at);
    if (held.hand === "both") palmOf(Lhand, -1, v).add(palmOf(Rhand, 1, w)).multiplyScalar(0.5);
    else if (held.hand === "L") palmOf(Lhand, -1, v);
    else palmOf(Rhand, 1, v);
    const [x, y, z] = held.off ?? [0, 0, 0];
    prop.position.set(v.x + x, v.y + y, v.z + z);
    const [u0, v0, u1, v1, aspect] = piece;
    const size = held.wide * smooth(this.grip);
    prop.scale.set(size, size / aspect, 1);
    prop.rotation.z = ((held.turn ?? 0) * -Math.PI) / 180;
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

const CROWN = new Vector3(0, 1.935, 0);
const v = new Vector3();
const w = new Vector3();
let propsPicture: Texture | null = null;
if (PROPS_PICTURE) new TextureLoader().load(PROPS_PICTURE, (t) => (propsPicture = t));

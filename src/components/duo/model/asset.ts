import { type BufferGeometry, type Bone, type Mesh, type Object3D, type SkinnedMesh, type Texture, TextureLoader } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Figurine } from "./body";

// Not part of every copy of the code; those who are missing are drawn, see `cast.ts`.
const FILES = import.meta.glob(["../../../assets/duo/mahoro/mahoro.*", "../../../assets/duo/built/*.glb", "../../../assets/duo/built/*.webp"], { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const urlOf = (art: string, kind: "glb" | "webp") => FILES[`../../../assets/duo/${art === "mahoro3d" ? "mahoro/mahoro" : `built/${art}`}.${kind}`];

/** `cut`: cloth with holes in its picture. `veil`: the same without a line around it. `lash`: what is laid over the face, half clear in places. `brow`: seen through her fringe. */
export type PartKind = "body" | "hair" | "face" | "cut" | "veil" | "lash" | "brow";

export interface Part {
  mesh: SkinnedMesh<BufferGeometry>;
  kind: PartKind;
  /** Only there in these outfits; otherwise always. */
  wear?: string[];
}

export interface Model {
  root: Object3D;
  parts: Part[];
  bones: Record<string, Bone>;
  picture: Texture;
  /** How she is built; 鹿乃 comes without, everything was written for her. */
  figurine?: Figurine;
}

const loading = new Map<string, Promise<{ scene: Object3D; picture: Texture }>>();

function load(art: string) {
  const there = loading.get(art);
  if (there) return there;
  const coming = Promise.all([new GLTFLoader().loadAsync(urlOf(art, "glb")), new TextureLoader().loadAsync(urlOf(art, "webp"))]).then(([gltf, picture]) => {
    picture.flipY = false;
    picture.anisotropy = 4;
    return { scene: gltf.scene, picture };
  });
  coming.catch(() => loading.delete(art));
  loading.set(art, coming);
  return coming;
}

/** A model comes from the disk once; everyone who shows it gets a skeleton of their own. */
export async function loadModel(art: string): Promise<Model> {
  const { scene, picture } = await load(art);
  const root = clone(scene);
  const parts: Part[] = [];
  const bones: Model["bones"] = {};
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) {
      const { kind, wear } = o.userData as { kind?: PartKind; wear?: string[] };
      parts.push({ mesh: o as SkinnedMesh<BufferGeometry>, kind: kind ?? (o.name as PartKind), wear });
    } else if ((o as Bone).isBone || (o as Mesh).type === "Object3D") bones[o.name] = o as Bone;
  });
  const { strands } = scene.userData as Partial<Figurine>;
  // A context of its own needs a texture of its own.
  return { root, parts, bones, picture: picture.clone(), ...(strands && { figurine: scene.userData as Figurine }) };
}

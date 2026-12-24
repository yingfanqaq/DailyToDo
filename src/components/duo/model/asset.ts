import { type BufferGeometry, type Bone, type Mesh, type Object3D, type SkinnedMesh, type Texture, TextureLoader } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import modelUrl from "../../../assets/duo/mahoro/mahoro.glb?url";
import pictureUrl from "../../../assets/duo/mahoro/mahoro.webp?url";

export type PartName = "body" | "hair" | "face" | "veil";

export interface Model {
  root: Object3D;
  parts: Record<PartName, SkinnedMesh<BufferGeometry>>;
  bones: Record<string, Bone>;
  picture: Texture;
}

let loading: Promise<{ scene: Object3D; picture: Texture }> | null = null;

/** The model comes from the disk once; everyone who shows it gets a skeleton of their own. */
export async function loadModel(): Promise<Model> {
  loading ??= Promise.all([new GLTFLoader().loadAsync(modelUrl), new TextureLoader().loadAsync(pictureUrl)]).then(([gltf, picture]) => {
    picture.flipY = false;
    picture.anisotropy = 4;
    return { scene: gltf.scene, picture };
  });
  loading.catch(() => (loading = null));
  const { scene, picture } = await loading;
  const root = clone(scene);
  const parts = {} as Model["parts"];
  const bones: Model["bones"] = {};
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) parts[o.name as PartName] = o as SkinnedMesh<BufferGeometry>;
    else if ((o as Bone).isBone || (o as Mesh).type === "Object3D") bones[o.name] = o as Bone;
  });
  // A context of its own needs a texture of its own.
  return { root, parts, bones, picture: picture.clone() };
}

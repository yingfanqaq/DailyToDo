import type { Pose } from "./pose";
import type { Loose, Skin } from "./skin";
import type { Frame } from "./gl";

export const debugPivots: boolean;
export function mouthAt(move: string, t: number, mood: string, seconds: number): number;
export type HandPose = "relaxed" | "open" | "peace" | "point" | "heart" | "paw" | "fist" | "grip";
export const handPoses: readonly HandPose[];
export function handPicture(art: string, pose?: HandPose | boolean, lineColor?: string): string;
export function handPose(move: string, side: "L" | "R", outer: "L" | "R"): HandPose;
export const palmRig: Readonly<{ reach: number; hold: number; read: number }>;
export const STEP: number;
export function spring(): { at: number; speed: number };
export function pull(state: ReturnType<typeof spring>, goal: number, frequency: number, damping: number, dt: number): void;
export const lampGrip: Readonly<{ palmX: number; below: number; radius: number; inset: number }>;
export function createPuppetDriver(tails?: Loose["tails"]): {
  params: Record<"ParamBreath" | "ParamAngleX" | "ParamAngleY" | "ParamAngleZ" | "ParamBodyAngleZ" |
    "ParamEyeOpen" | "ParamMouthOpenY" | "ParamArmL" | "ParamArmR" | "ParamElbowL" | "ParamElbowR" | "ParamHandL" | "ParamHandR", number> &
    { ParamHairL: number[]; ParamHairR: number[] };
  step(pose: Pose, dt: number, locked: boolean, grip?: Pose, weight?: number): Pose;
  eyes(dt: number): number;
};
export function drawPivots(canvas: HTMLCanvasElement, pivots: Skin["pivots"], frame: Frame): void;

import { lazy, type MutableRefObject, Suspense } from "react";
import type { Expression } from "./Face";
import { ModelActor } from "./model/actor";
import type { View } from "./model/figure";
import type { Actor } from "./rig/actor";
import type { Performer } from "./rig/performer";
import { Puppet } from "./rig/Puppet";

// Everything a model needs is only loaded when one is on stage.
const ModelPuppet = lazy(() => import("./model/ModelPuppet"));

/** Whoever is on stage, drawn or built, on the bottom middle of the element around her. */
export function Body({ actor, couple, outfit, view, frameRef, preferExpression, ...rest }: {
  actor: Performer;
  couple?: string;
  outfit: string;
  expression: Expression;
  preferExpression?: boolean;
  talking?: boolean;
  /** Screen pixels per pixel of the drawings. */
  scale: number;
  shadow?: boolean;
  rates?: [calm: number, lively: number];
  /** For a model: the part of her that can be seen at all, in metres. */
  view?: View;
  /** Runs after each drawn frame, for whatever has to go along with her. */
  frameRef?: MutableRefObject<((actor: Performer) => void) | null>;
}) {
  if (actor instanceof ModelActor) {
    return (
      <Suspense fallback={null}>
        <ModelPuppet actor={actor} outfit={outfit} view={view} frameRef={frameRef} {...rest} />
      </Suspense>
    );
  }
  return <Puppet key={actor.art} actor={actor as Actor} couple={couple} outfit={outfit} frameRef={frameRef} preferExpression={preferExpression} {...rest} />;
}

import { BackSide, DoubleSide, ShaderMaterial, type Texture, Vector3, Vector4 } from "three";
import { SCHOOL_FRAGMENT, type schoolPaint } from "./school";

const VERTEX = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform float line;
varying vec2 vPicture;
varying vec3 vFacing;
varying vec3 vPlace;
#ifdef SCHOOL
  varying vec3 vShape;
#endif
#ifdef USE_COLOR
  varying vec3 vPigment;
#endif
void main() {
  #ifdef USE_COLOR
    vPigment = color.rgb;
  #endif
  vPicture = uv;
  vPlace = position;
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  vFacing = normalize(transformedNormal);
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #ifdef SCHOOL
    vShape = transformed;
  #endif
  #include <skinning_vertex>
  #include <project_vertex>
  #ifdef OUTLINE
    // As wide on screen wherever she stands.
    vec2 away = normalize(vFacing.xy + 1e-5) * line * gl_Position.w;
    #ifdef SCHOOL
      // BackSide reverses normals. Extrude towards the outside of the silhouette.
      away *= -smoothstep(.24,.92,length(vFacing.xy));
    #endif
    gl_Position.xy += away / vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
    gl_Position.z += 0.0006 * gl_Position.w;
  #endif
  #ifdef OVER
    // As if it were a hand's breadth closer.
    gl_Position.z -= 0.0035 * gl_Position.w;
  #endif
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D picture;
uniform vec3 light;
uniform float shade;
uniform vec3 tint;
uniform float blush;
uniform vec4 cheek;
uniform float behind;
varying vec2 vPicture;
varying vec3 vFacing;
varying vec3 vPlace;
void main() {
  vec4 color = texture2D(picture, vPicture);
  #ifdef CUT
    if (color.a < 0.5) discard;
  #endif
  #ifdef BLUSH
    // Cheeks: soft spots under the outer corners of the eyes.
    vec2 spot = (vec2(abs(vPlace.x), vPlace.y) - cheek.xy) / cheek.zw;
    color.rgb = mix(color.rgb, vec3(1.0, 0.55, 0.55), blush * 0.42 * exp(-dot(spot, spot) * 1.4) * step(behind, vPlace.z));
  #endif
  #ifdef OUTLINE
    gl_FragColor = vec4(color.rgb * vec3(0.46, 0.30, 0.34), 1.0);
  #else
    // One soft step from light to shadow, as in cel animation.
    float lit = smoothstep(-0.06, 0.10, dot(normalize(vFacing), light));
    float rim = smoothstep(0.62, 0.95, 1.0 - normalize(vFacing).z) * lit;
    vec3 paint = mix(color.rgb * tint, color.rgb, mix(1.0, lit, shade));
    gl_FragColor = vec4(paint + rim * 0.05 * shade, 1.0);
    #ifdef CLEAR
      gl_FragColor.a = color.a;
    #endif
  #endif
}`;

/** Flat colours with one shadow, the way the picture was painted. */
export function toon(picture: Texture, { shade = 1, cut = false, clear = false, outline = false, blush = false, over = false } = {}, school?: ReturnType<typeof schoolPaint>) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: school ? SCHOOL_FRAGMENT : FRAGMENT,
    vertexColors: school?.vertexColors ?? false,
    defines: { ...(school && { SCHOOL: "" }), ...(cut && { CUT: "" }), ...(clear && { CLEAR: "" }), ...(outline && { OUTLINE: "" }), ...(blush && { BLUSH: "" }), ...(over && { OVER: "" }) },
    uniforms: {
      ...school?.uniforms,
      picture: { value: picture },
      light: { value: new Vector3(-0.35, 0.5, 0.8).normalize() },
      shade: { value: shade },
      tint: { value: new Vector3(0.9, 0.8, 0.86) },
      line: { value: 0.003 },
      blush: { value: 0.4 },
      cheek: { value: new Vector4(0.063, 1.667, 0.034, 0.016) },
      behind: { value: 0.05 }
    },
    transparent: clear,
    depthWrite: !clear,
    side: outline ? BackSide : DoubleSide
  });
}

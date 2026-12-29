import { Vector3 } from "three";
import type { Figurine } from "./body";

const jewel = {
  haruka: [0x682644, 0xffb15c],
  yu: [0x135567, 0x83f9ab],
  mai: [0x192b71, 0x65dfff],
  renako: [0x562685, 0xffa3e4]
};
export type SchoolRole = keyof typeof jewel;

const pigment = (hex: number) => new Vector3(hex >> 16, (hex >> 8) & 255, hex & 255).divideScalar(255);

/** Linear distances come from the bind pose, so the highlights stay on the anatomy. */
export function schoolPaint(model: Figurine, surface: string) {
  const art = model.school!;
  const [deep, clear] = jewel[art];
  const material = ["face", "iris", "lip", "lash", "hair", "plaid", "lace", "knit", "skin", "legs", "metal", "buttons", "portrait", "ocular"].indexOf(surface);
  return {
    vertexColors: !["face", "iris", "lash", "portrait", "ocular"].includes(surface),
    lineScale: surface === "hair" ? 0.82 : surface === "face" || surface === "legs" ? 1.04 : 0.84,
    uniforms: {
      materialId: { value: material },
      sakura: { value: art === "haruka" || art === "yu" },
      irisDeep: { value: pigment(deep) },
      irisClear: { value: pigment(clear) },
      gaze: { value: new Vector3() },
      irisRadius: { value: { haruka: 0.0168, yu: 0.0174, mai: 0.0148, renako: 0.0164 }[art] },
      eyeY: { value: model.eyes },
      kneeY: { value: model.knee }
    }
  };
}

export const SCHOOL_FRAGMENT = /* glsl */ `
uniform sampler2D picture;
uniform vec3 light;
uniform float blush;
uniform vec4 cheek;
uniform float behind;
uniform int materialId;
uniform bool sakura;
uniform vec3 irisDeep;
uniform vec3 irisClear;
uniform vec3 gaze;
uniform float irisRadius;
uniform float eyeY;
uniform float kneeY;
varying vec2 vPicture;
varying vec3 vFacing;
varying vec3 vPlace;
varying vec3 vShape;
#ifdef USE_COLOR
  varying vec3 vPigment;
#endif

float disc(vec2 q, vec2 radius) {
  float r = length(q / radius);
  float aa = max(0.02, fwidth(r) * 0.55);
  return 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
}

vec3 iris(vec2 p) {
  float r = length(p);
  float up = smoothstep(.32,.92,p.y);
  vec3 c = mix(irisClear, irisDeep, smoothstep(-.85,.48,p.y));
  c *= 1.-up*.39;
  float crescent = disc(p+vec2(0.,.29),vec2(.68,.5)) * (1.-disc(p+vec2(0.,.1),vec2(.65,.53)));
  c = mix(c,vec3(1.,.96,.83),.43*crescent);
  vec2 ray = p + vec2(.0,.03);
  float facets = .5 + .5 * cos(19. * atan(ray.y, ray.x) + 3. * r);
  c += irisClear * .16 * facets * smoothstep(.41,.65,r) * (1.-smoothstep(.75,.93,r)) * (1.-up);
  c = mix(c, irisDeep * .47, smoothstep(.77, .97, r) * .9);
  c = mix(c, irisDeep * .38, disc(p-vec2(0.,.04),vec2(.38,.51)));
  vec2 star = p - vec2(-.395,.345);
  float beam = exp(-15.*abs(star.x)-4.*abs(star.y))+exp(-15.*abs(star.y)-4.*abs(star.x));
  c += min(beam,1.) * (sakura ? .14 : .36);
  c = mix(c, vec3(1.), disc(star,vec2(.24,.202)) + disc(p-vec2(.43,-.305),vec2(.097,.081)));
  return mix(c, vec3(1.,.96,.87), disc(p+vec2(.18,.65),vec2(.12,.052))*.72);
}

// Average out stripes narrower than a pixel when she is small on the desktop.
vec2 stripe(vec2 uv, float width) {
  vec2 aa = max(vec2(.001), fwidth(uv) * .53);
  vec2 line = 1.0 - smoothstep(width-aa, width+aa, abs(fract(uv+.5)-.5));
  return mix(line, vec2(width * 2.), smoothstep(.18,.5,aa));
}
vec3 check(vec2 uv) {
  vec2 band = stripe(uv,.178);
  vec2 thread = stripe(uv-.5,.026);
  vec2 edge = stripe(uv-.255,.018) + stripe(uv+.255,.018);
  vec3 c = sakura ? vec3(.462,.675,.827) : vec3(.225,.277,.295);
  c += (sakura ? vec3(.161,.126,.087) : vec3(.22,.21,.20)) * (band.x + band.y);
  c = mix(c, sakura ? vec3(.89,.96,1.) : vec3(.61,.19,.29), max(thread.x,thread.y)*.88);
  return mix(c,vec3(.96,.955,.925), max(edge.x,edge.y)*.73);
}

void main() {
  vec3 n = normalize(vFacing);
  vec2 uv = vPicture;
  #ifdef USE_COLOR
    vec3 base = vPigment;
  #else
    vec4 tex = texture2D(picture, uv);
    vec3 base = tex.rgb;
  #endif
  bool skin = materialId == 0 || materialId == 8 || materialId == 9 || materialId == 12;
  if (materialId == 5) base *= check(uv);
  #ifdef OUTLINE
    vec3 ink = base * vec3(.51,.43,.51);
    if (skin) ink = mix(base,vec3(.72,.33,.31),.81);
    if (materialId == 4) ink = base * vec3(.64,.49,.53);
    gl_FragColor = vec4(ink, 1.);
  #else
    float key = dot(n, light);
    float wrap = .75*smoothstep(.26, .385, key) + .25*smoothstep(.1,.76,key);
    float bright = smoothstep(.67, .95, key);
    vec3 shadow = vec3(.83,.8,.865);
    if (materialId == 0 || materialId == 12) {
      vec2 spot = (vec2(abs(vPlace.x), vPlace.y) - cheek.xy) / cheek.zw;
      float flush = (.087 + blush*.235) * exp(-dot(spot,spot)*.94);
      vec2 nose = vec2(vPlace.x, vPlace.y - cheek.y + (sakura ? .011 : .0155)) / vec2(.006,.003);
      flush += .19*exp(-dot(nose,nose));
      base = mix(base, vec3(1.,.53,.58), flush * step(behind,vPlace.z)*smoothstep(.827,.854,base.g));
      wrap = smoothstep(-.112,-.086,key);
      bright = wrap;
      shadow = vec3(.995,.867,.831);
    } else if (skin) {
      shadow = vec3(.98,.817,.8);
      if (materialId == 9) {
        float warm = (vPlace.y-kneeY)/.021;
        base = mix(base, vec3(1.,.66,.59), .10 * exp(-warm*warm));
      }
    } else if (materialId == 4) {
      // A broad crown band follows the comb direction, broken up at the edges of locks.
      float band = vPlace.y - eyeY - .089 + .019*n.x*n.x + .0025*sin(256.*vPlace.x);
      float halo = 1.-smoothstep(.001,.014,abs(band));
      float strand = smoothstep(-.42,.44,key);
      float sheen = .5+.5*cos(31.416*uv.x + 2.*uv.y);
      float fibre = .5+.5*cos(56.55*uv.x + 2.*uv.y);
      float detail = 1.-smoothstep(.017,.075,fwidth(uv.x));
      base *= .982 + .018*sheen + detail*(.037*fibre-.018);
      base = mix(base, vec3(1.,.99,.927), strand * ((.36+.19*sheen)*halo + .055*bright));
      shadow = vec3(.86,.73,.80);
    } else if (materialId == 6) {
      float lace = disc(vec2(fract(uv.x+.5)-.5, uv.y-.52),vec2(.115,.15));
      base *= 1.-.22*lace;
    } else if (materialId == 7) {
      vec2 rib = stripe(vec2(uv.x*7.+.13*sin(uv.y*130.),uv.y*36.),.21);
      base *= .954 + .048*max(rib.x,rib.y);
    } else if (materialId == 10 || materialId == 11) {
      base += .26 * smoothstep(.9,.98,key);
    }
    vec3 paint = base * mix(shadow,vec3(1.),.92*wrap+.08*bright);
    gl_FragColor = vec4(paint,1.);
    if (materialId == 1) gl_FragColor = vec4(iris(uv*2.-1.),1.);
    if (materialId == 13) {
      // The moving eyelid is the actual aperture. Reconstruct the iris in
      // morphed head space so it does not flatten or slide as she blinks.
      vec2 p = vec2((uv.x-.5)*.045, vShape.y-eyeY) - gaze.xy*vec2(.008,.006);
      p /= vec2(irisRadius, irisRadius*1.17)*(1.-.22*gaze.z);
      vec3 white = mix(vec3(1.,.987,.967),vec3(.923,.866,.889),smoothstep(.78,1.,uv.y));
      gl_FragColor = vec4(mix(white,iris(p),disc(p,vec2(1.))),1.);
    }
    if (materialId == 2) gl_FragColor = vec4(base,1.);
    #ifdef CLEAR
      gl_FragColor = tex;
    #endif
  #endif
}`;

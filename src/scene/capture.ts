import {
  Color,
  DepthTexture,
  DirectionalLight,
  GLSL3,
  HalfFloatType,
  HemisphereLight,
  LinearSRGBColorSpace,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RawShaderMaterial,
  Scene,
  UnsignedIntType,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { CaptureConfig } from "../core/config";
import { facingYaw } from "../core/directions";
import { computeSheetLayout } from "../core/layout";
import { applyPose } from "./animation";
import type { RenderSheetRequest } from "./api";
import { createIsometricCamera } from "./camera";
import { CharacterFactory } from "./character";

const SUPERSAMPLE = 4;
const CREASE_DEPTH = 0.08;
const OUTLINE = new Color(0x33222e);
const SHADOW_RADII = new Vector2(12, 5.5);
const SHADOW_ALPHA = 0.25;

export function createLitScene(): Scene {
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x8088a8, 1.5));
  const key = new DirectionalLight(0xfffaf2, 2);
  key.position.set(-0.4, 3.6, 3.2);
  scene.add(key);
  return scene;
}

const VERTEX = `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAGMENT = `
precision highp float;
precision highp int;
uniform sampler2D colour;
uniform sampler2D depth;
uniform ivec2 origin;
uniform ivec2 size;
uniform float depthRange;
uniform bool outline;
uniform vec3 outlineColour;
uniform vec4 shadow;
uniform float shadowAlpha;
out vec4 result;

vec4 pixel(ivec2 at) {
  if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, size))) return vec4(0.0);
  ivec2 limit = size * ${SUPERSAMPLE} - 1;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < ${SUPERSAMPLE}; y++) {
    for (int x = 0; x < ${SUPERSAMPLE}; x++) {
      ivec2 spot = at * ${SUPERSAMPLE} + ivec2(x, y);
      vec4 texel = texelFetch(colour, spot, 0);
      if (texel.a < 0.5) continue;
      if (!outline) {
        float nearest = 1.0;
        for (int side = 0; side < 4; side++) {
          ivec2 offset = side == 0 ? ivec2(2, 0) : side == 1 ? ivec2(-2, 0) : side == 2 ? ivec2(0, 2) : ivec2(0, -2);
          nearest = min(nearest, texelFetch(depth, clamp(spot + offset, ivec2(0), limit), 0).r);
        }
        if ((texelFetch(depth, spot, 0).r - nearest) * depthRange > ${CREASE_DEPTH}) texel.rgb *= vec3(0.3, 0.26, 0.36);
      }
      sum += vec4(texel.rgb, 1.0);
    }
  }
  return sum.a == 0.0 ? vec4(0.0) : vec4(sum.rgb / sum.a, sum.a / ${SUPERSAMPLE * SUPERSAMPLE}.0);
}

vec3 encoded(vec3 linear) {
  vec3 clamped = clamp(linear, 0.0, 1.0);
  return mix(1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055, clamped * 12.92, vec3(lessThan(clamped, vec3(0.0031308))));
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) - origin;
  vec4 here = pixel(at);
  if (!outline) {
    result = vec4(encoded(here.rgb) * here.a, here.a);
    return;
  }
  float cover = max(here.a, max(max(pixel(at + ivec2(1, 0)).a, pixel(at - ivec2(1, 0)).a), max(pixel(at + ivec2(0, 1)).a, pixel(at - ivec2(0, 1)).a)));
  vec2 fromShadow = (vec2(at) + 0.5 - shadow.xy) / shadow.zw;
  float shade = shadowAlpha * (1.0 - smoothstep(0.8, 1.1, length(fromShadow)));
  result = vec4(outlineColour * cover, cover + shade * (1.0 - cover));
}
`;

interface Studio {
  renderer: WebGLRenderer;
  target: WebGLRenderTarget;
  scene: Scene;
  camera: OrthographicCamera;
  finish: RawShaderMaterial;
  finishScene: Scene;
}

function createStudio(config: CaptureConfig): Studio {
  const { width, height } = config.frameSize;
  const renderer = new WebGLRenderer({ alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  renderer.outputColorSpace = LinearSRGBColorSpace;
  const target = new WebGLRenderTarget(width * SUPERSAMPLE, height * SUPERSAMPLE, {
    type: HalfFloatType,
    depthTexture: new DepthTexture(width * SUPERSAMPLE, height * SUPERSAMPLE, UnsignedIntType),
  });
  const camera = createIsometricCamera(config);
  const finish = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      colour: { value: target.texture },
      depth: { value: target.depthTexture },
      origin: { value: new Vector2() },
      size: { value: new Vector2(width, height) },
      depthRange: { value: camera.far - camera.near },
      outline: { value: false },
      outlineColour: { value: OUTLINE.clone().convertLinearToSRGB() },
      shadow: { value: [config.anchor.x, height - config.anchor.y, SHADOW_RADII.x, SHADOW_RADII.y] },
      shadowAlpha: { value: 0 },
    },
  });
  const finishScene = new Scene();
  const screen = new Mesh(new PlaneGeometry(2, 2), finish);
  screen.frustumCulled = false;
  finishScene.add(screen);
  return { renderer, target, scene: createLitScene(), camera, finish, finishScene };
}

let shared: { key: string; studio: Studio; factory: CharacterFactory } | undefined;

function studioFor(config: CaptureConfig): { studio: Studio; factory: CharacterFactory } {
  const key = JSON.stringify(config);
  if (shared?.key !== key) {
    shared?.studio.renderer.dispose();
    shared?.factory.dispose();
    shared = { key, studio: createStudio(config), factory: new CharacterFactory(config.seed) };
  }
  return shared;
}

/** Renders a sheet with the poses in the first half of each row and their outlines in the second. */
export function renderSheet({ config, poses, body, part }: RenderSheetRequest): string {
  const { studio, factory } = studioFor(config);
  const { renderer, target, scene, camera, finish, finishScene } = studio;
  const layout = computeSheetLayout(config.frameSize, config.directions, poses.length * 2);
  const { sheetSize, frameSize, columns } = layout;
  const rig = factory.buildLayer(body, part);
  scene.add(rig.root);

  renderer.setRenderTarget(null);
  renderer.setSize(sheetSize.width, sheetSize.height, false);
  renderer.clear();
  finish.uniforms.shadowAlpha.value = part ? 0 : SHADOW_ALPHA;

  for (const [row, direction] of config.directions.entries()) {
    rig.root.rotation.y = facingYaw(direction);
    for (const [column, pose] of poses.entries()) {
      applyPose(rig, pose);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      for (const outline of [false, true]) {
        const { x, y } = layout.frames[row * columns + column + (outline ? poses.length : 0)];
        const bottom = sheetSize.height - y - frameSize.height;
        finish.uniforms.outline.value = outline;
        finish.uniforms.origin.value.set(x, bottom);
        renderer.setViewport(x, bottom, frameSize.width, frameSize.height);
        renderer.render(finishScene, camera);
      }
    }
  }

  scene.remove(rig.root);
  rig.skeleton.dispose();
  return renderer.domElement.toDataURL("image/png");
}

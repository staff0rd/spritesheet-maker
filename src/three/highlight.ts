import {
  BackSide,
  DetachedBindMode,
  DoubleSide,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  type Object3D,
  ReplaceStencilOp,
  SkinnedMesh,
} from "three";

/** Outlines are drawn on a layer of their own, which the picker leaves out. */
export const HIGHLIGHT_LAYER = 1;

function overlay(source: SkinnedMesh, material: Material, renderOrder: number): SkinnedMesh {
  const mesh = new SkinnedMesh(source.geometry, material);
  mesh.boundingSphere = source.boundingSphere;
  mesh.bindMode = DetachedBindMode;
  mesh.bind(source.skeleton, new Matrix4());
  mesh.layers.set(HIGHLIGHT_LAYER);
  mesh.renderOrder = renderOrder;
  source.parent!.add(mesh);
  return mesh;
}

/**
 * Outlines one character with a fattened copy of each of its meshes, kept outside the silhouette of them all.
 * The renderer needs a stencil buffer, and each highlight in a scene its own bit of it.
 */
export class Highlight {
  private readonly thickness = { value: 0 };
  private readonly material: MeshBasicMaterial;
  private readonly silhouette: MeshBasicMaterial;
  private overlays: { source: SkinnedMesh; meshes: SkinnedMesh[] }[] = [];
  private object?: Object3D;

  constructor(colour: number, stencilBit: number) {
    const stencil = { stencilWrite: true, stencilRef: stencilBit, stencilFuncMask: stencilBit };
    this.silhouette = new MeshBasicMaterial({
      ...stencil,
      stencilWriteMask: stencilBit,
      stencilZPass: ReplaceStencilOp,
      side: DoubleSide,
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
    });
    this.material = new MeshBasicMaterial({ ...stencil, stencilWriteMask: 0, stencilFunc: NotEqualStencilFunc, color: colour, side: BackSide });
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.thickness = this.thickness;
      shader.vertexShader = `uniform float thickness;\n${shader.vertexShader}`.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed += normalize(normal) * thickness;",
      );
    };
  }

  show(object: Object3D | undefined): void {
    if (object === this.object) return;
    for (const { meshes } of this.overlays) for (const mesh of meshes) mesh.removeFromParent();
    this.object = object;
    const sources: SkinnedMesh[] = [];
    object?.traverse((child) => {
      if (child instanceof SkinnedMesh && child.layers.isEnabled(0)) sources.push(child);
    });
    this.overlays = sources.map((source) => ({
      source,
      meshes: [overlay(source, this.silhouette, 1), overlay(source, this.material, 2)],
    }));
  }

  /** Follows the character's pose; `thickness` is in world units. */
  update(thickness: number): void {
    this.thickness.value = thickness;
    for (const { source, meshes } of this.overlays) for (const mesh of meshes) mesh.skeleton = source.skeleton;
  }
}

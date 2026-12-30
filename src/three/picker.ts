import { type Material, Mesh, MeshBasicMaterial, type Object3D, type PerspectiveCamera, type Scene, WebGLRenderTarget, type WebGLRenderer } from "three";

interface Swap {
  mesh: Mesh;
  shown: Material | Material[];
  flat: MeshBasicMaterial;
}

/** Finds what is under the pointer by drawing that one pixel with a flat colour per target, so poses and occlusion are exact. */
export class Picker {
  private readonly renderer: WebGLRenderer;
  private readonly target = new WebGLRenderTarget(1, 1);
  private readonly backdrop = new MeshBasicMaterial({ color: 0x000000 });
  private readonly flats: MeshBasicMaterial[] = [];
  private swaps: Swap[] = [];

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
  }

  track(scene: Scene, targets: readonly Object3D[]): void {
    const flatFor = new Map<Object3D, MeshBasicMaterial>();
    for (const [index, target] of targets.entries()) {
      this.flats[index] ??= flatColour(index + 1);
      target.traverse((object) => flatFor.set(object, this.flats[index]));
    }
    this.swaps = [];
    scene.traverse((object) => {
      if (object instanceof Mesh) this.swaps.push({ mesh: object, shown: object.material, flat: flatFor.get(object) ?? this.backdrop });
    });
  }

  /** The index of the target at a CSS pixel of the canvas. */
  async pick(scene: Scene, camera: PerspectiveCamera, x: number, y: number): Promise<number | undefined> {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const lens = camera.clone();
    lens.layers.set(0);
    lens.setViewOffset(clientWidth, clientHeight, x, y, 1, 1);
    const { background } = scene;
    scene.background = null;
    for (const { mesh, flat } of this.swaps) mesh.material = flat;
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(scene, lens);
    this.renderer.setRenderTarget(null);
    for (const { mesh, shown } of this.swaps) mesh.material = shown;
    scene.background = background;
    const [red, green, blue] = await this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, 1, 1, new Uint8Array(4));
    const found = (red << 16) | (green << 8) | blue;
    return found === 0 ? undefined : found - 1;
  }
}

function flatColour(value: number): MeshBasicMaterial {
  const material = new MeshBasicMaterial();
  material.color.setRGB(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
  return material;
}

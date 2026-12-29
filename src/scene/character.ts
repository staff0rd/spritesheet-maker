import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  type Material,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SkinnedMesh,
  Sphere,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import type { PartSpec } from "../core/parts";
import { type Anatomy, createAnatomy } from "./parts/anatomy";
import { sculptPart } from "./parts/sculpt";
import { resolveParams, type Sculpt, type Shade } from "./parts/types";
import { bodyShape, BONES, createRig, DEFAULT_BODY_PARAMS, type Rig } from "./rig";
import { meshField } from "./sculpt/mesher";
import { union } from "./sculpt/fields";

const SHADES: Record<Shade, number> = { base: 0.96, detail: 0.68, dark: 0.1, light: 1, upper: 0.78 };
const COVER_DEPTH = 0.006;
const INFLUENCES = 4;
const REACH = new Sphere(new Vector3(0, 1, 0), 1.5);

const SHEET_VOXEL = 0.014;

export interface TintedPart {
  spec: PartSpec;
  tint: number;
}

interface Layer {
  sculpt: Sculpt;
  geometry: BufferGeometry;
}

function skinnedGeometry({ pieces }: Sculpt, voxel: number): BufferGeometry {
  const surfaces = pieces.map((piece) => ({ piece, surface: meshField(piece.field, voxel * (piece.grain ?? 1)) }));
  const count = surfaces.reduce((total, { surface }) => total + surface.positions.length / 3, 0);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colours = new Float32Array(count * 3);
  const joints = new Uint8Array(count * INFLUENCES);
  const weights = new Float32Array(count * INFLUENCES);
  const indices: number[] = [];
  let start = 0;
  for (const { piece, surface } of surfaces) {
    positions.set(surface.positions, start * 3);
    normals.set(surface.normals, start * 3);
    for (const index of surface.indices) indices.push(index + start);
    const size = surface.positions.length / 3;
    colours.fill(SHADES[piece.shade] ** 2.2, start * 3, (start + size) * 3);
    for (let vertex = 0; vertex < size; vertex++) {
      const [x, y, z] = surface.positions.subarray(vertex * 3, vertex * 3 + 3);
      const share = piece.weigh(x, y, z);
      const strongest = BONES.map((name, bone) => ({ bone, weight: share[name] ?? 0 }))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, INFLUENCES);
      const total = strongest.reduce((sum, { weight }) => sum + weight, 0);
      strongest.forEach(({ bone, weight }, slot) => {
        joints[(start + vertex) * INFLUENCES + slot] = bone;
        weights[(start + vertex) * INFLUENCES + slot] = weight / total;
      });
    }
    start += size;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.setAttribute("skinIndex", new Uint8BufferAttribute(joints, INFLUENCES));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, INFLUENCES));
  geometry.setIndex(indices);
  geometry.boundingSphere = REACH;
  return geometry;
}

function reindexed(base: BufferGeometry, index: BufferAttribute): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(base.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(index);
  geometry.boundingSphere = REACH;
  return geometry;
}

function key({ category, id, kind, params }: PartSpec): string {
  return `${category}/${id}:${kind}:${JSON.stringify(params)}`;
}

/** Builds characters from shared geometry: each part is meshed once per body, whatever its tint. */
export class CharacterFactory {
  private readonly anatomies = new Map<string, Anatomy>();
  private readonly layers = new Map<string, Layer>();
  private readonly covered = new Map<string, Uint8Array>();
  private readonly exposed = new Map<string, BufferGeometry>();
  private readonly materials = new Map<number, MeshLambertMaterial>();
  private readonly mask = new MeshBasicMaterial({ colorWrite: false });

  constructor(
    private readonly seed: number,
    private readonly voxel: number = SHEET_VOXEL,
  ) {}

  /** The body alone, or one part drawn over a depth-only mask of the body it leaves showing. */
  buildLayer(body: PartSpec, part?: PartSpec): Rig {
    const rig = createRig(this.anatomy(body).shape);
    if (!part) {
      this.attach(rig, this.layer(body, body).geometry, this.material(0xffffff), body);
      return rig;
    }
    this.attach(rig, this.exposedBody(body, [part]), this.mask, body).renderOrder = -1;
    this.attach(rig, this.layer(body, part).geometry, this.material(0xffffff), part);
    return rig;
  }

  dress(body: TintedPart, parts: readonly TintedPart[]): Rig {
    const rig = createRig(this.anatomy(body.spec).shape);
    this.attach(rig, this.exposedBody(body.spec, parts.map(({ spec }) => spec)), this.material(body.tint), body.spec);
    for (const { spec, tint } of parts) this.attach(rig, this.layer(body.spec, spec).geometry, this.material(tint), spec);
    return rig;
  }

  dispose(): void {
    for (const { geometry } of this.layers.values()) geometry.dispose();
    for (const geometry of this.exposed.values()) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.mask.dispose();
    for (const cache of [this.anatomies, this.layers, this.covered, this.exposed, this.materials]) cache.clear();
  }

  private attach(rig: Rig, geometry: BufferGeometry, material: Material, { category }: PartSpec): SkinnedMesh {
    const mesh = new SkinnedMesh(geometry, material);
    mesh.name = category;
    mesh.boundingSphere = REACH;
    mesh.bind(rig.skeleton, mesh.matrixWorld);
    rig.root.add(mesh);
    return mesh;
  }

  private material(tint: number): MeshLambertMaterial {
    let material = this.materials.get(tint);
    if (!material) {
      material = new MeshLambertMaterial({ color: new Color(tint), vertexColors: true });
      this.materials.set(tint, material);
    }
    return material;
  }

  private anatomy(body: PartSpec): Anatomy {
    const name = key(body);
    let anatomy = this.anatomies.get(name);
    if (!anatomy) {
      anatomy = createAnatomy(bodyShape(resolveParams(DEFAULT_BODY_PARAMS, body.params, `${body.category}/${body.id}`)));
      this.anatomies.set(name, anatomy);
    }
    return anatomy;
  }

  private layer(body: PartSpec, part: PartSpec): Layer {
    const name = `${key(body)}|${key(part)}`;
    let layer = this.layers.get(name);
    if (!layer) {
      const sculpt = sculptPart(part, this.anatomy(body), this.seed);
      layer = { sculpt, geometry: skinnedGeometry(sculpt, this.voxel) };
      this.layers.set(name, layer);
    }
    return layer;
  }

  private coveredBy(body: PartSpec, part: PartSpec): Uint8Array {
    const name = `${key(body)}|${key(part)}`;
    let covered = this.covered.get(name);
    if (!covered) {
      const positions = this.layer(body, body).geometry.getAttribute("position");
      const { sculpt } = this.layer(body, part);
      const field = sculpt.covers ?? union(...sculpt.pieces.map((piece) => piece.field));
      covered = Uint8Array.from({ length: positions.count }, (_, index) =>
        field(positions.getX(index), positions.getY(index), positions.getZ(index)) < -COVER_DEPTH ? 1 : 0,
      );
      this.covered.set(name, covered);
    }
    return covered;
  }

  private exposedBody(body: PartSpec, parts: readonly PartSpec[]): BufferGeometry {
    const name = [body, ...parts].map(key).join("|");
    let geometry = this.exposed.get(name);
    if (!geometry) {
      const base = this.layer(body, body).geometry;
      const covers = parts.map((part) => this.coveredBy(body, part));
      const hidden = (vertex: number): boolean => covers.some((covered) => covered[vertex] === 1);
      const index = base.getIndex()!;
      const kept: number[] = [];
      for (let at = 0; at < index.count; at += 3) {
        const triangle = [index.getX(at), index.getX(at + 1), index.getX(at + 2)];
        if (!triangle.every(hidden)) kept.push(...triangle);
      }
      geometry = reindexed(base, new BufferAttribute(Uint32Array.from(kept), 1));
      this.exposed.set(name, geometry);
    }
    return geometry;
  }
}

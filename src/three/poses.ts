import { DetachedBindMode, Skeleton, SkinnedMesh } from "three";
import { applyPose, blendPose, CLIPS } from "../scene/animation";
import { type BodyShape, BONES, createRig, type Rig } from "../scene/rig";

export const FRAMES_PER_CYCLE = 48;

/** Keeps the matrices it was built with, so three uploads them to the GPU once instead of every frame. */
class FrozenSkeleton extends Skeleton {
  private frozen = false;

  override update(): void {
    if (this.frozen) return;
    super.update();
    this.frozen = true;
  }
}

function freeze(shape: BodyShape, clip: string, frame: number): Skeleton {
  const { poses } = CLIPS.find(({ name }) => name === clip)!;
  const rig = createRig(shape);
  applyPose(rig, blendPose(poses, frame / FRAMES_PER_CYCLE));
  rig.root.scale.setScalar(1);
  rig.root.updateMatrixWorld(true);
  const skeleton = new FrozenSkeleton(BONES.map((name) => rig.bones[name]), rig.skeleton.boneInverses);
  skeleton.update();
  return skeleton;
}

/** Every frame of every clip per body, shared by the whole crowd. */
export class PoseLibrary {
  private readonly skeletons = new Map<string, Map<string, Skeleton>>();

  /** Detaches a rig from its own bones and returns a function that shows a point in a clip's cycle. */
  adopt(rig: Rig): (clip: string, cycle: number) => void {
    const meshes = rig.root.children.filter((child) => child instanceof SkinnedMesh);
    rig.root.remove(rig.bones.hips);
    rig.skeleton.dispose();
    const body = JSON.stringify(rig.shape);
    const poses = this.skeletons.get(body) ?? new Map<string, Skeleton>();
    this.skeletons.set(body, poses);
    for (const mesh of meshes) mesh.bindMode = DetachedBindMode;
    return (clip, cycle) => {
      const frame = Math.floor((((cycle % 1) + 1) % 1) * FRAMES_PER_CYCLE) % FRAMES_PER_CYCLE;
      const key = `${clip}:${frame}`;
      const skeleton = poses.get(key) ?? freeze(rig.shape, clip, frame);
      poses.set(key, skeleton);
      for (const mesh of meshes) mesh.skeleton = skeleton;
    };
  }

  dispose(): void {
    for (const poses of this.skeletons.values()) for (const skeleton of poses.values()) skeleton.dispose();
    this.skeletons.clear();
  }
}

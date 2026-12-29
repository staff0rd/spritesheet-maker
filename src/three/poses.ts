import { DetachedBindMode, Skeleton, SkinnedMesh } from "three";
import { applyPose, clipPose, clipSeconds, findClip } from "../scene/animation";
import { type BodyShape, BONES, createRig, type Rig } from "../scene/rig";

export const FRAMES_PER_CYCLE = 48;
const FRAMES_PER_SECOND = 60;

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
  const rig = createRig(shape);
  applyPose(rig, clipPose(findClip(clip), frame / framesIn(clip)));
  rig.root.scale.setScalar(1);
  rig.root.updateMatrixWorld(true);
  const skeleton = new FrozenSkeleton(BONES.map((name) => rig.bones[name]), rig.skeleton.boneInverses);
  skeleton.update();
  return skeleton;
}

/** Clips that play once move against the furniture, so they get a frame for every screen refresh. */
function framesIn(clip: string): number {
  const found = findClip(clip);
  return found.once ? Math.ceil(clipSeconds(found) * FRAMES_PER_SECOND) : FRAMES_PER_CYCLE;
}

function frameAt(clip: string, cycle: number): number {
  if (findClip(clip).once) return Math.round(Math.min(1, Math.max(0, cycle)) * framesIn(clip));
  return Math.floor((((cycle % 1) + 1) % 1) * FRAMES_PER_CYCLE) % FRAMES_PER_CYCLE;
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
      const frame = frameAt(clip, cycle);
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

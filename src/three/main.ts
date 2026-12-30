import { Color, Group, MathUtils, PerspectiveCamera, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { PART_CATALOG } from "../core/catalog";
import { characterId, parseCharacterId } from "../core/characterId";
import { pickCatalogCharacter } from "../core/compose";
import { DEFAULT_CAPTURE_CONFIG } from "../core/config";
import { element, mountCrowdControls, showError } from "../crowd/controls";
import { MAX_STEP_SECONDS, planCrowd } from "../crowd/plan";
import { LEVEL_COUNT, levelHeight } from "../phaser/crowd";
import { strideLength } from "../scene/animation";
import { createLitScene } from "../scene/capture";
import { CharacterFactory } from "../scene/character";
import type { BodyShape } from "../scene/rig";
import { buildFurniture } from "./furniture";
import { Highlight, HIGHLIGHT_LAYER } from "./highlight";
import { buildLevels } from "./levels";
import { outfitFor } from "./outfit";
import { Picker } from "./picker";
import { mountPlayback } from "./playback";
import { PoseLibrary } from "./poses";
import { mountPreviewPane } from "./previewPane";
import { SEATED_WANDER, seats, TUCKED_CHAIR } from "./seating";
import { blendChair, blendWalker, type ShownPose, startCrowd, stepCrowd, type WalkerState } from "./simulation";
import { Timeline } from "./timeline";
import { unitsPerGrid, UNITS_PER_Z } from "./world";

const MAX_THREE_CROWD = 500;
// Coarser than the sheets: a crowd character is only a few dozen pixels tall.
const CROWD_VOXEL = 0.026;
const FIELD_OF_VIEW = 30;
const ISOMETRIC_YAW = Math.PI / 4;
const TICKS_PER_SECOND = 60;
// Close together, so playing a big crowd in reverse never replays many costly steps in one frame.
const CHECKPOINT_TICKS = 15;
const OUTLINE_PIXELS = 2.5;
const CLICK_SLOP_PIXELS = 4;
const { floor: FLOOR } = SEATED_WANDER;

interface Actor {
  id: string;
  object: Group;
  show: (clip: string, cycle: number) => void;
  shape: BodyShape;
}

function frameDistance(aspect: number): number {
  const halfFov = MathUtils.degToRad(FIELD_OF_VIEW / 2);
  const span = unitsPerGrid(FLOOR) * Math.SQRT2;
  const tall = span * Math.sin(MathUtils.degToRad(DEFAULT_CAPTURE_CONFIG.elevationDegrees)) +
    levelHeight(LEVEL_COUNT - 1) * UNITS_PER_Z;
  return Math.max(tall / 2 / Math.tan(halfFov), span / 2 / (Math.tan(halfFov) * aspect)) * 1.25;
}

function start(): void {
  const stage = element<HTMLDivElement>("stage");
  const scene = createLitScene();
  scene.background = new Color(0x2a2d33);
  scene.add(buildLevels(FLOOR));
  const allSeats = seats(FLOOR);
  const { group: furniture, placeChair } = buildFurniture(FLOOR, allSeats);
  scene.add(furniture);

  const renderer = new WebGLRenderer({ antialias: true, stencil: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.domElement.style.display = "block";
  stage.append(renderer.domElement);

  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 1000);
  camera.layers.enable(HIGHLIGHT_LAYER);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, (levelHeight(LEVEL_COUNT - 1) * UNITS_PER_Z) / 3, 0);
  controls.screenSpacePanning = true;

  const resize = (): void => {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    renderer.setSize(width, height);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
  };
  resize();
  new ResizeObserver(resize).observe(stage);

  const elevation = MathUtils.degToRad(DEFAULT_CAPTURE_CONFIG.elevationDegrees);
  const distance = frameDistance(camera.aspect);
  camera.position.set(
    controls.target.x + distance * Math.cos(elevation) * Math.sin(ISOMETRIC_YAW),
    controls.target.y + distance * Math.sin(elevation),
    controls.target.z + distance * Math.cos(elevation) * Math.cos(ISOMETRIC_YAW),
  );
  controls.update();

  const poses = new PoseLibrary();
  const picker = new Picker(renderer);
  const hover = new Highlight(0xffffff, 1);
  const selection = new Highlight(0xffc83d, 2);
  const playback = mountPlayback();
  let factory = new CharacterFactory(DEFAULT_CAPTURE_CONFIG.seed, CROWD_VOXEL);
  let crowd = new Group();
  let actors: Actor[] = [];
  let timeline = new Timeline<WalkerState[]>([], (states) => states);
  let ticks = 0;
  let crowdSeed = 0;
  let hovered: Actor | undefined;
  let selected: Actor | undefined;
  const pane = mountPreviewPane(() => {
    selected = undefined;
  });

  /** Built from nothing but the id, so what is shown is what the id says. */
  const createActor = (id: string): Actor => {
    const { body, parts } = outfitFor(PART_CATALOG, parseCharacterId(PART_CATALOG, id));
    const rig = factory.dress(body, parts);
    const object = new Group();
    object.add(rig.root);
    return { id, object, show: poses.adopt(rig), shape: rig.shape };
  };

  const select = (actor: Actor | undefined): void => {
    if (!actor) return pane.close();
    selected = actor;
    const { id, object, show } = createActor(actor.id);
    pane.open({ id, object, show, title: `Seed ${crowdSeed} · character ${actors.indexOf(actor) + 1}` });
  };

  const spawn = (seed: number, size: number): void => {
    pane.close();
    hovered = undefined;
    hover.show(undefined);
    selection.show(undefined);
    scene.remove(crowd);
    factory.dispose();
    poses.dispose();
    factory = new CharacterFactory(DEFAULT_CAPTURE_CONFIG.seed, CROWD_VOXEL);
    crowd = new Group();
    crowdSeed = seed;
    const members = planCrowd(
      seed,
      size,
      (random) => characterId(PART_CATALOG, pickCatalogCharacter(PART_CATALOG, random)),
      SEATED_WANDER,
    );
    actors = members.map(({ look }) => createActor(look));
    for (const { object } of actors) crowd.add(object);
    const starting = members.map((member, index) => ({ ...member, stride: strideLength(actors[index].shape) }));
    timeline = new Timeline(startCrowd(starting, allSeats), (states) => stepCrowd(states, 1 / TICKS_PER_SECOND, allSeats), {
      interval: CHECKPOINT_TICKS,
    });
    ticks = 0;
    scene.add(crowd);
    picker.track(scene, actors.map(({ object }) => object));
  };

  const pose = (): ShownPose | undefined => {
    const { from, to, blend } = timeline.at(ticks);
    let selectedPose: ShownPose | undefined;
    for (const seat of allSeats) placeChair(seat, TUCKED_CHAIR);
    for (const [index, actor] of actors.entries()) {
      const { position, yaw, pose } = blendWalker(from[index], to[index], blend);
      actor.object.position.set(position.x, position.y, position.z);
      actor.object.rotation.y = yaw;
      actor.show(pose.clip, pose.cycle);
      if (actor === selected) selectedPose = pose;
      const chair = blendChair(from[index], to[index], blend);
      if (chair) placeChair(chair.seat, chair.out);
    }
    return selectedPose;
  };

  const actorAt = async (x: number, y: number): Promise<Actor | undefined> => {
    const among = actors;
    const index = await picker.pick(scene, camera, x, y);
    return among === actors && index !== undefined ? actors[index] : undefined;
  };

  const canvas = renderer.domElement;
  let pointer: { x: number; y: number } | undefined;
  let pressed: { x: number; y: number } | undefined;
  let picking = false;
  const refreshHover = (): void => {
    if (!pointer || pressed) {
      hovered = undefined;
      return;
    }
    if (picking) return;
    picking = true;
    actorAt(pointer.x, pointer.y)
      .then((actor) => {
        hovered = pointer && !pressed ? actor : undefined;
      })
      .catch(showError)
      .finally(() => {
        picking = false;
      });
  };
  canvas.addEventListener("pointermove", ({ offsetX: x, offsetY: y }) => {
    pointer = { x, y };
  });
  canvas.addEventListener("pointerleave", () => {
    pointer = undefined;
  });
  canvas.addEventListener("pointerdown", ({ offsetX: x, offsetY: y, button }) => {
    pressed = button === 0 ? { x, y } : { x: Infinity, y: Infinity };
  });
  canvas.addEventListener("pointercancel", () => {
    pressed = undefined;
  });
  canvas.addEventListener("pointerup", ({ offsetX: x, offsetY: y }) => {
    const clicked = pressed && Math.hypot(x - pressed.x, y - pressed.y) <= CLICK_SLOP_PIXELS;
    pressed = undefined;
    if (clicked) actorAt(x, y).then(select).catch(showError);
  });

  const outline = (highlight: Highlight, actor: Actor | undefined): void => {
    highlight.show(actor?.object);
    if (!actor) return;
    const pixel = (2 * Math.tan(MathUtils.degToRad(FIELD_OF_VIEW / 2))) / Math.max(1, stage.clientHeight);
    highlight.update(OUTLINE_PIXELS * pixel * camera.position.distanceTo(actor.object.position));
  };

  let frames = 0;
  let fps = 0;
  let since = performance.now();
  let last = since;
  renderer.setAnimationLoop((time) => {
    const seconds = Math.min((time - last) / 1000, MAX_STEP_SECONDS);
    last = time;
    ticks = Math.max(0, ticks + playback.advance(seconds) * TICKS_PER_SECOND);
    playback.showTime(ticks / TICKS_PER_SECOND);
    const selectedPose = pose();
    frames++;
    if (time - since >= 500) {
      fps = (frames * 1000) / (time - since);
      frames = 0;
      since = time;
    }
    controls.update();
    refreshHover();
    canvas.style.cursor = hovered ? "pointer" : "";
    outline(selection, selected);
    outline(hover, hovered === selected ? undefined : hovered);
    renderer.render(scene, camera);
    if (selectedPose) pane.render(selectedPose);
  });

  mountCrowdControls({ max: MAX_THREE_CROWD, spawn, fps: () => fps });
}

try {
  start();
} catch (error) {
  showError(error);
}

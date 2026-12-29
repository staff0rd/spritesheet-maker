import { Color, Group, MathUtils, PerspectiveCamera, WebGLRenderer } from "three";
import type { Random } from "../core/random";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { PART_CATALOG } from "../core/catalog";
import { pickCatalogCharacter } from "../core/compose";
import { DEFAULT_CAPTURE_CONFIG } from "../core/config";
import { facingYaw } from "../core/directions";
import { element, mountCrowdControls, showError } from "../crowd/controls";
import { MAX_STEP_SECONDS, planCrowd } from "../crowd/plan";
import { facingFor, LEVEL_COUNT, levelHeight, stepWander, toGrid, type Wanderer } from "../phaser/crowd";
import { findClip, strideLength } from "../scene/animation";
import { createLitScene } from "../scene/capture";
import { CharacterFactory } from "../scene/character";
import { PoseLibrary } from "./poses";
import { buildFurniture } from "./furniture";
import { buildLevels } from "./levels";
import { outfitFor } from "./outfit";
import {
  ARRIVE_SECONDS,
  headingAt,
  TUCKED_CHAIR,
  routeToSeat,
  type Seat,
  SEATED_WANDER,
  seatPoint,
  seats,
  stayFor,
  visitMoment,
} from "./seating";
import { groundHeight, headingYaw, turnToward } from "./walker";
import { screenToWorld, unitsPerGrid, UNITS_PER_Z } from "./world";

const MAX_THREE_CROWD = 500;
// Coarser than the sheets: a crowd character is only a few dozen pixels tall.
const CROWD_VOXEL = 0.026;
const FIELD_OF_VIEW = 30;
const ISOMETRIC_YAW = Math.PI / 4;

const TURN_SPEED = 3 * Math.PI;
const { floor: FLOOR } = SEATED_WANDER;
const IDLE = findClip("idle");
const SIT_CHANCE = 0.35;
const STARTS_SEATED = 0.6;

interface Walker {
  object: Group;
  show: (clip: string, cycle: number) => void;
  wanderer: Wanderer;
  random: Random;
  phase: number;
  stride: number;
  walking: boolean;
  cycle: number;
  seat?: Seat;
  visit?: { elapsed: number; stay: number };
}

interface Room {
  seats: readonly Seat[];
  taken: Set<Seat>;
  placeChair: (seat: Seat, out: number) => void;
}

function claimSeat(walker: Walker, { seats, taken }: Room): void {
  const { wanderer, random } = walker;
  const free = seats.filter((seat) => !taken.has(seat));
  const found = routeToSeat(FLOOR, wanderer, free, random);
  if (!found) return;
  const [target, ...route] = found.route;
  const direction = facingFor(target.x - wanderer.x, target.y - wanderer.y) ?? wanderer.direction;
  walker.wanderer = { ...wanderer, pause: 0, target, route, direction };
  walker.seat = found.seat;
  taken.add(found.seat);
}

function startVisit(walker: Walker, stay: number, elapsed = 0): void {
  walker.visit = { elapsed, stay };
  walker.cycle = 0;
  walker.walking = false;
}

function advanceVisit(walker: Walker, seat: Seat, visit: { elapsed: number; stay: number }, seconds: number, room: Room): void {
  visit.elapsed += seconds;
  const moment = visitMoment(visit.elapsed, visit.stay);
  if (!moment) {
    room.placeChair(seat, TUCKED_CHAIR);
    room.taken.delete(seat);
    walker.visit = undefined;
    walker.seat = undefined;
    walker.cycle = 0;
    walker.wanderer = { ...walker.wanderer, ...seat.approach, pause: SEATED_WANDER.minPause };
    place(walker);
    return;
  }
  const { object } = walker;
  const { x, z } = seatPoint(seat, moment.feet);
  object.position.set(x, 0, z);
  room.placeChair(seat, moment.chair);
  object.rotation.y = turnToward(object.rotation.y, headingAt(seat, moment.heading), TURN_SPEED * seconds);
  walker.show(moment.clip, moment.walked === undefined ? moment.cycle : moment.walked / walker.stride);
}

function place(walker: Walker): void {
  const { wanderer, object } = walker;
  const { x, z } = screenToWorld(FLOOR, wanderer);
  object.position.set(x, groundHeight(toGrid(FLOOR, wanderer), wanderer.z) * UNITS_PER_Z, z);
}

function advance(walker: Walker, seconds: number, room: Room): void {
  if (walker.seat && walker.visit) return advanceVisit(walker, walker.seat, walker.visit, seconds, room);
  const { pause, level } = walker.wanderer;
  if (pause > 0 && pause <= seconds && level === 0 && walker.random() < SIT_CHANCE) claimSeat(walker, room);
  const before = walker.wanderer;
  const wanderer = stepWander(before, seconds, walker.random, SEATED_WANDER);
  walker.wanderer = wanderer;
  place(walker);
  if (walker.seat && wanderer.pause > 0) return startVisit(walker, stayFor(walker.random));

  const walking = wanderer.pause <= 0;
  if (walking !== walker.walking) {
    walker.walking = walking;
    walker.cycle = 0;
  }
  if (walking) {
    const heading = headingYaw(FLOOR, wanderer, wanderer.target);
    if (heading !== undefined) {
      walker.object.rotation.y = turnToward(walker.object.rotation.y, heading, TURN_SPEED * seconds);
    }
    const from = screenToWorld(FLOOR, before);
    const to = screenToWorld(FLOOR, wanderer);
    walker.cycle += Math.hypot(to.x - from.x, to.z - from.z) / walker.stride;
  } else {
    walker.cycle += (seconds * IDLE.fps) / IDLE.poses.length;
  }
  const cycle = walker.cycle + walker.phase;
  walker.show(walking ? "walk" : "idle", cycle);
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
  const room: Room = { seats: allSeats, taken: new Set(), placeChair };
  scene.add(furniture);

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.domElement.style.display = "block";
  stage.append(renderer.domElement);

  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 1000);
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

  let crowd = new Group();
  let walkers: Walker[] = [];
  let factory = new CharacterFactory(DEFAULT_CAPTURE_CONFIG.seed, CROWD_VOXEL);
  const poses = new PoseLibrary();
  scene.add(crowd);

  const spawn = (seed: number, size: number): void => {
    scene.remove(crowd);
    factory.dispose();
    poses.dispose();
    room.taken.clear();
    for (const seat of allSeats) placeChair(seat, TUCKED_CHAIR);
    factory = new CharacterFactory(DEFAULT_CAPTURE_CONFIG.seed, CROWD_VOXEL);
    crowd = new Group();
    walkers = planCrowd(
      seed,
      size,
      (random) => outfitFor(PART_CATALOG, pickCatalogCharacter(PART_CATALOG, random)),
      SEATED_WANDER,
    ).map(({ look, wanderer, random, phase }) => {
      const rig = factory.dress(look.body, look.parts);
      const object = new Group();
      object.add(rig.root);
      object.rotation.y = facingYaw(wanderer.direction);
      crowd.add(object);
      const walker: Walker = {
        object,
        show: poses.adopt(rig),
        wanderer,
        random,
        phase,
        stride: strideLength(rig.shape),
        walking: false,
        cycle: 0,
      };
      return walker;
    });
    const onGround = walkers.filter(({ wanderer }) => wanderer.level === 0);
    for (const seat of allSeats) {
      const walker = onGround.pop();
      if (!walker) break;
      if (walker.random() >= STARTS_SEATED) continue;
      walker.seat = seat;
      walker.object.rotation.y = seat.yaw;
      room.taken.add(seat);
      const stay = stayFor(walker.random);
      startVisit(walker, stay, ARRIVE_SECONDS + walker.random() * stay);
    }
    for (const walker of walkers) advance(walker, 0, room);
    scene.add(crowd);
  };

  let frames = 0;
  let fps = 0;
  let since = performance.now();
  let last = since;
  renderer.setAnimationLoop((time) => {
    const seconds = Math.min((time - last) / 1000, MAX_STEP_SECONDS);
    last = time;
    for (const walker of walkers) advance(walker, seconds, room);
    frames++;
    if (time - since >= 500) {
      fps = (frames * 1000) / (time - since);
      frames = 0;
      since = time;
    }
    controls.update();
    renderer.render(scene, camera);
  });

  mountCrowdControls({ max: MAX_THREE_CROWD, spawn, fps: () => fps });
}

try {
  start();
} catch (error) {
  showError(error);
}

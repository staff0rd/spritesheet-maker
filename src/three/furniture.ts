import { BoxGeometry, type BufferGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Floor } from "../phaser/crowd";
import { CHAIR, TUCKED_CHAIR, type Seat, seatPoint, TABLE_HALF, tableCentres } from "./seating";

const TABLE_TOP = 0.66;
const TABLE_THICKNESS = 0.045;
const SEAT_TOP = 0.335;
const SEAT_THICKNESS = 0.045;
const CHAIR_BACK_TOP = 0.86;
const CHAIR_LEG = 0.04;

const TABLE_MATERIAL = new MeshLambertMaterial({ color: 0x9c6b3f });
const CHAIR_MATERIAL = new MeshLambertMaterial({ color: 0x6e4a2f });

function box(width: number, height: number, depth: number, x: number, bottom: number, z: number): BufferGeometry {
  return new BoxGeometry(width, height, depth).translate(x, bottom + height / 2, z);
}

function merged(parts: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function tableGeometry(): BufferGeometry {
  const post = TABLE_TOP - TABLE_THICKNESS;
  return merged([
    box(TABLE_HALF * 2, TABLE_THICKNESS, TABLE_HALF * 2, 0, post, 0),
    new CylinderGeometry(0.045, 0.045, post, 12).translate(0, post / 2, 0),
    new CylinderGeometry(0.16, 0.19, 0.03, 20).translate(0, 0.015, 0),
  ]);
}

/** Faces +z like the characters, with its origin under the sitter's hips. */
function chairGeometry(): BufferGeometry {
  const { width, depth, back } = CHAIR;
  const x = (width - CHAIR_LEG) / 2;
  const z = (depth - CHAIR_LEG) / 2;
  const rear = -(depth + back) / 2;
  const legs = SEAT_TOP - SEAT_THICKNESS;
  return merged([
    box(width, SEAT_THICKNESS, depth, 0, legs, 0),
    ...[-x, x].flatMap((side) => [
      box(CHAIR_LEG, legs, CHAIR_LEG, side, 0, z),
      box(CHAIR_LEG, CHAIR_BACK_TOP, back, side, 0, rear),
    ]),
    box(width, 0.12, back * 0.8, 0, CHAIR_BACK_TOP - 0.14, rear),
    box(width, 0.07, back * 0.8, 0, CHAIR_BACK_TOP - 0.29, rear),
  ]);
}

export function buildFurniture(floor: Floor, seats: readonly Seat[]): { group: Group; placeChair: (seat: Seat, out: number) => void } {
  const group = new Group();
  const table = tableGeometry();
  for (const { x, z } of tableCentres(floor)) {
    const mesh = new Mesh(table, TABLE_MATERIAL);
    mesh.position.set(x, 0, z);
    group.add(mesh);
  }
  const geometry = chairGeometry();
  const chairs = new Map(
    seats.map((seat) => {
      const mesh = new Mesh(geometry, CHAIR_MATERIAL);
      mesh.rotation.y = seat.yaw;
      group.add(mesh);
      return [seat, mesh];
    }),
  );
  const placeChair = (seat: Seat, out: number): void => {
    const { x, z } = seatPoint(seat, { out, across: 0 });
    chairs.get(seat)!.position.set(x, 0, z);
  };
  for (const seat of seats) placeChair(seat, TUCKED_CHAIR);
  return { group, placeChair };
}

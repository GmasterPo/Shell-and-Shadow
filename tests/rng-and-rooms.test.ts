import {
  createModeRng,
  createSeededRng,
  createStream,
  towerFloorRng,
  towerFloorSeed,
} from "../src/game/rng";
import {
  DUNGEON_EXIT_ID,
  DUNGEON_START_ID,
  NORTH_WALL_FRONT_ROW,
  NORTH_WALL_TOP_ROW,
  ROOM_COLS,
  ROOM_ROWS,
  ROOM_TEMPLATES,
  TEMPLATE_IDS,
  TileType,
  circleIntersectsRect,
  generateDungeon,
  generateRoom,
  isSolidTile,
  isWalkableTile,
  pointInRect,
  tileAt,
} from "../src/game/roomGenerator";
import { approx, check, section } from "./harness";

section("rng");

{
  const a = createSeededRng("seed-a");
  const b = createSeededRng("seed-a");
  const c = createSeededRng("seed-b");
  const seqA = [a(), a(), a(), a()];
  const seqB = [b(), b(), b(), b()];
  const seqC = [c(), c(), c(), c()];
  check("seeded rng deterministic", seqA.every((v, i) => v === seqB[i]));
  check("different seeds differ", seqA.some((v, i) => v !== seqC[i]));
  check("rng in unit range", seqA.every((v) => v >= 0 && v < 1));

  const story = createModeRng("story");
  const endless = createModeRng("endless");
  check("story default is math random", story.kind === "math-random");
  check("endless default is math random", endless.kind === "math-random");

  const practiceA = createModeRng("story", { seed: "practice" });
  const practiceB = createModeRng("story", { seed: "practice" });
  check("practice seed is deterministic", practiceA.kind === "mulberry32" && practiceA.rng() === practiceB.rng());

  const tower1 = createModeRng("tower", { seed: "ignored", weeklySeed: "week-1" });
  const tower2 = createModeRng("tower", { seed: "other", weeklySeed: "week-1" });
  check("tower ignores player seed", tower1.rng() === tower2.rng());
  check("tower uses weekly seed label", tower1.label === "weekly:week-1");
  let threw = false;
  try {
    createModeRng("tower");
  } catch {
    threw = true;
  }
  check("tower needs weekly seed", threw);

  check("floor seed deterministic", towerFloorSeed("week-1", 3) === towerFloorSeed("week-1", 3));
  check("floor seed changes per floor", towerFloorSeed("week-1", 3) !== towerFloorSeed("week-1", 4));
  check(
    "combat and loot streams are separate",
    towerFloorRng("week-1", 1, "combat")() !== towerFloorRng("week-1", 1, "loot")(),
  );

  const stream = createStream(createSeededRng("stream"));
  check("stream float range", stream.float(2, 3) >= 2 && stream.float(2, 3) <= 3);
  const shuffled = stream.shuffle([1, 2, 3, 4]);
  check("stream shuffle keeps items", shuffled.length === 4 && new Set(shuffled).size === 4);
}

section("room generation");

{
  check("templates include required rooms", [
    "open-arena",
    "twin-hallway",
    "pit-bridges",
    "staggered-crates",
  ].every((id) => (TEMPLATE_IDS as string[]).includes(id)));

  for (const id of TEMPLATE_IDS) {
    const room = generateRoom({ seed: `room-${id}`, template: id });
    const same = generateRoom({ seed: `room-${id}`, template: id });
    check(`room ${id} deterministic`, JSON.stringify(room) === JSON.stringify(same));
    check(`room ${id} grid size`, room.tiles.length === ROOM_COLS * ROOM_ROWS && room.cols === 22 && room.rows === 14);
    let northTop = true;
    let northFront = true;
    for (let tx = 1; tx < ROOM_COLS - 1; tx += 1) {
      // Door arches replace both wall rows on the north edge.
      if (tileAt(room, tx, NORTH_WALL_TOP_ROW) === TileType.DOOR) continue;
      if (tileAt(room, tx, NORTH_WALL_TOP_ROW) !== TileType.WALL_TOP) northTop = false;
      if (tileAt(room, tx, NORTH_WALL_FRONT_ROW) !== TileType.WALL_FRONT) northFront = false;
    }
    check(`room ${id} north wall top above front`, northTop && northFront);
    check(`room ${id} has doors`, room.doors.length > 0);
    check(`room ${id} has spawn points`, room.spawnPoints.length >= 4);
    const badProp = room.props.find((prop) => {
      for (const door of room.doors) {
        if (circleIntersectsRect(prop.x, prop.y, 12, door.trigger)) return true;
      }
      return false;
    });
    check(`room ${id} props clear of doors`, !badProp);
    check(`room ${id} template label`, room.template === id && ROOM_TEMPLATES[id].id === id);
  }

  const seedA = generateRoom({ seed: "variety-a", template: "open-arena" });
  const seedB = generateRoom({ seed: "variety-b", template: "open-arena" });
  check(
    "seed changes procedural props",
    JSON.stringify(seedA.props) !== JSON.stringify(seedB.props) ||
      JSON.stringify(seedA.spawnPoints) !== JSON.stringify(seedB.spawnPoints),
  );

  const pitRoom = generateRoom({ seed: "pit", template: "pit-bridges" });
  check("pit room has pits", pitRoom.tiles.includes(TileType.PIT));
  check("pit room has bridges", pitRoom.bridges.length > 0);
  check("pit blocks movement", isSolidTile(TileType.PIT));
  check("floor is walkable", isWalkableTile(TileType.FLOOR));
  check("door floor is walkable", isWalkableTile(TileType.DOOR));
  check("wall is solid", isSolidTile(TileType.WALL_TOP) && isSolidTile(TileType.WALL_FRONT));

  const dungeonA = generateDungeon("dungeon-seed");
  const dungeonB = generateDungeon("dungeon-seed");
  check("dungeon deterministic", JSON.stringify(dungeonA) === JSON.stringify(dungeonB));
  check("dungeon has four rooms", dungeonA.rooms.length === 4);
  check("dungeon start and exit ids", dungeonA.startRoomId === DUNGEON_START_ID && dungeonA.exitRoomId === DUNGEON_EXIT_ID);
  const ids = new Set(dungeonA.rooms.map((room) => room.id));
  check(
    "dungeon doors link real rooms",
    dungeonA.rooms.every((room) =>
      room.doors.every((door) => door.targetRoomId === null || ids.has(door.targetRoomId)),
    ),
  );
}

section("collision helpers");

{
  const rect = { x: 10, y: 10, width: 20, height: 10 };
  check("pointInRect inside", pointInRect(rect, 15, 15));
  check("pointInRect outside", !pointInRect(rect, 5, 15));
  check("circle rect edge hit", circleIntersectsRect(8, 15, 3, rect));
  check("circle rect miss", !circleIntersectsRect(5, 15, 3, rect));
  check("circle rect corner hit", circleIntersectsRect(8, 8, 4, rect));
  check("approx helper", approx(1, 1.0000001));
}

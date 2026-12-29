/// <reference lib="webworker" />
import init, { type Engine, WorldBuilder } from '@genesis/engine';
import wasmUrl from '@genesis/engine/wasm?url';
import {
  type Act,
  type Annal,
  BRUSHES,
  type Citizen,
  type Destination,
  dateFromTick,
  type Family,
  type Frame,
  type FromWorker,
  type Language,
  type Realm,
  type RoadMap,
  SITE_FIELDS,
  type Site,
  STAGES,
  type ToWorker,
  type WorldData,
  type WorldSettings,
} from '@genesis/protocol';
import { Pacer } from './pacer';
import { Timeline } from './timeline';

declare const self: DedicatedWorkerGlobalScope;

const FRAME_MS = 80;
/** Roads and names change slowly, and are costly to draw anew. */
const ROADS_MS = 900;
const FAMILY_MS = 400;
/** Longest stretch of travel between looks at the message queue. */
const TRAVEL_MS = 45;
const ready = init({ module_or_path: wasmUrl });
const pacer = new Pacer();
let engine: Engine | null = null;
let timeline: Timeline | null = null;
/** The `revision` of the branches that the page has. */
let shownRevision = -1;
/** Settles on arrival, however often the destination changes on the way. */
let journey: Promise<void> | null = null;
/** The person whose details go along with each frame. */
let watched: number | null = null;
/** The person whose family is looked at, and what the page knows of it. */
let watchedFamily: number | null = null;
let lastFamily = { id: -1, tick: -1, at: 0 };
let watchedPlace: number | null = null;
let lastYear = -1;
let lastRoads = { tick: -1, at: 0 };
/** The land that the page has, as the engine tells one from another. */
let shownLand = '';
let shownSettings: WorldSettings | null = null;
/** Whether the brush is on the land. The rivers wait until it is lifted. */
let shaping = false;
/** The latest stroke, whose acts are undone together. */
let lastStroke = -1;
/** The latest request to travel. */
let lastSeek = 0;
/** Raised by each request, so an overtaken generation can stop early. */
let generation = 0;
let timer: ReturnType<typeof setInterval> | null = null;

/** wasm-bindgen always copies results into fresh, transferable buffers. */
const own = <T extends ArrayBufferView>(array: T) => array as T & { buffer: ArrayBuffer };

function send(message: FromWorker, transfer: ArrayBuffer[] = []): void {
  self.postMessage(message, transfer);
}

function frameOf(from: Engine, along: Timeline): Frame {
  const year = dateFromTick(from.tick()).year;
  const history = year === lastYear ? null : (own(from.history()) as Uint32Array<ArrayBuffer>);
  lastYear = year;
  const citizen = watched === null ? undefined : from.citizen(watched);
  const site = watchedPlace === null ? undefined : from.site(watchedPlace);
  const sites = own(from.sites()) as Float32Array<ArrayBuffer>;
  return {
    tick: from.tick(),
    regionsWide: from.regionsWide(),
    regionsHigh: from.regionsHigh(),
    weather: own(from.weather()) as Uint8Array<ArrayBuffer>,
    life: own(from.life()) as Uint8Array<ArrayBuffer>,
    hazards: own(from.hazards()) as Uint8Array<ArrayBuffer>,
    spells: own(from.spells()) as Float32Array<ArrayBuffer>,
    dust: from.dust(),
    ill: from.countIll(),
    undo: along.canUndo,
    people: own(from.people()) as Float32Array<ArrayBuffer>,
    sites,
    roads: roadsOf(from, sites),
    site: site ? (JSON.parse(site) as Site) : null,
    history,
    citizen: citizen ? (JSON.parse(citizen) as Citizen) : null,
    family: familyOf(from),
    warmth: from.climateWarmth(),
    rainfall: from.climateRainfall(),
    branch: along.branch,
    heading: along.heading,
    seek: lastSeek,
  };
}

const familyIsStale = () => {
  const { id, tick, at } = lastFamily;
  if (watchedFamily === null) return false;
  return id !== watchedFamily || (tick !== engine?.tick() && performance.now() - at >= FAMILY_MS);
};

function familyOf(from: Engine): Frame['family'] {
  if (watchedFamily === null || !familyIsStale()) return null;
  const id = watchedFamily;
  lastFamily = { id, tick: from.tick(), at: performance.now() };
  const tree = from.family(id);
  return {
    id,
    tree: tree ? (JSON.parse(tree) as Family) : null,
    kin: own(from.descendants(id)) as Uint32Array<ArrayBuffer>,
  };
}

const roadsAreStale = () =>
  engine?.tick() !== lastRoads.tick && performance.now() - lastRoads.at >= ROADS_MS;

function roadsOf(from: Engine, sites: Float32Array): RoadMap | null {
  const [tick, at] = [from.tick(), performance.now()];
  if (tick === lastRoads.tick || (lastRoads.tick >= 0 && at - lastRoads.at < ROADS_MS)) return null;
  lastRoads = { tick, at };
  const names = new Map<number, string>();
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    const region = sites[i] ?? 0;
    const name = sites[i + 8] ? from.settlementName(region) : undefined;
    if (name) names.set(region, name);
  }
  return {
    points: own(from.roadPoints()) as Float32Array<ArrayBuffer>,
    lengths: own(from.roadLengths()) as Uint32Array<ArrayBuffer>,
    freight: own(from.roadFreight()) as Float32Array<ArrayBuffer>,
    lanes: own(from.lanes()) as Float32Array<ArrayBuffer>,
    harbours: own(from.harbours()) as Float32Array<ArrayBuffer>,
    names,
    realms: JSON.parse(from.realms()) as Realm[],
    annals: JSON.parse(from.annals()) as Annal[],
    speech: {
      places: own(from.speech()) as Float32Array<ArrayBuffer>,
      languages: JSON.parse(from.languages()) as Language[],
    },
  };
}

function sendFrame(): void {
  if (!engine || !timeline) return;
  if (timeline.revision !== shownRevision) {
    shownRevision = timeline.revision;
    send({ type: 'branches', branches: timeline.branches() });
  }
  sendLand();
  const frame = frameOf(engine, timeline);
  send({ type: 'frame', frame }, buffersOf(frame));
}

/** Sends geography if the page has another one. */
function sendLand(): void {
  if (!engine || !shownSettings || shaping || engine.landKey() === shownLand) return;
  engine.refresh();
  const world = worldOf(engine, shownSettings);
  // Roads may have to go another way now.
  lastRoads.tick = -1;
  send({ type: 'land', world }, landBuffersOf(world));
}

function worldOf(from: Engine, settings: WorldSettings): WorldData {
  shownLand = from.landKey();
  shownSettings = settings;
  return {
    settings,
    width: from.width(),
    height: from.height(),
    hash: from.worldHash(),
    terrain: own(from.terrainTexture()),
    climate: own(from.climateTexture()),
    elevation: own(from.elevation()),
    temperature: own(from.temperature()),
    rainfall: own(from.rainfall()),
    discharge: own(from.discharge()),
    biome: own(from.biome()),
    plate: own(from.plate()),
    riverPoints: own(from.riverPoints()),
    riverLengths: own(from.riverLengths()),
  } as WorldData;
}

const landBuffersOf = (world: WorldData) =>
  Object.values(world).flatMap((value) =>
    ArrayBuffer.isView(value) ? [value.buffer as ArrayBuffer] : [],
  );

/** Room around a dab in which the coast may look different, in cells. */
const PATCH_MARGIN = 10;

function perform(act: Act, stroke: number): void {
  if (!engine || !timeline) return;
  if (stroke !== lastStroke) timeline.mark();
  lastStroke = stroke;
  const toll = timeline.act(act);
  if (!BRUSHES.has(act.kind)) {
    sendFrame();
    send({ type: 'toll', act, toll });
    return;
  }
  shaping = true;
  // Rain only shows once the land has been worked out again.
  if (act.kind === 'moisten' || act.kind === 'parch') return;
  const reach = act.radius + PATCH_MARGIN;
  const from = (centre: number) => Math.max(0, Math.floor(centre - reach));
  const to = (centre: number, most: number) => Math.min(most, Math.ceil(centre + reach));
  const [left, top] = [from(act.x), from(act.y)];
  const [width, height] = [to(act.x, engine.width()) - left, to(act.y, engine.height()) - top];
  const terrain = own(engine.terrainPatch(left, top, width, height)) as Uint16Array<ArrayBuffer>;
  send({ type: 'patch', patch: { left, top, width, height, terrain } }, [terrain.buffer]);
}

function buffersOf(frame: Frame): ArrayBuffer[] {
  const { weather, life, hazards, spells, people, sites, roads, history } = frame;
  const network = roads
    ? [roads.points, roads.lengths, roads.freight, roads.lanes, roads.harbours, roads.speech.places]
    : [];
  const kin = frame.family?.kin;
  return [weather, life, hazards, spells, people, sites, ...network, history, kin].flatMap(
    (array) => (array ? [array.buffer] : []),
  );
}

/** Lets waiting messages in. A macrotask is needed: promises would not do. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Goes to where the timeline is heading, showing the days on the way. */
function travel(): Promise<void> {
  journey ??= (async () => {
    while (timeline && timeline.heading !== null) {
      const deadline = performance.now() + TRAVEL_MS;
      while (timeline.heading !== null && performance.now() < deadline) timeline.approach(5);
      // On arrival, the roads and realms have to be of this day as well.
      if (timeline.heading === null) lastRoads.at = -ROADS_MS;
      sendFrame();
      await breathe();
    }
  })().finally(() => {
    journey = null;
    pacer.reset();
  });
  return journey;
}

/** Commands and saves are about the day a person chose, so they wait for it. */
async function arrival(): Promise<void> {
  while (journey) await journey;
}

async function generate(message: Extract<ToWorker, { type: 'generate' }>): Promise<void> {
  const turn = ++generation;
  if (timer) clearInterval(timer);
  timer = null;
  await ready;
  if (turn !== generation) return;

  engine?.free();
  engine = null;
  timeline = null;
  const { settings } = message;
  const builder = new WorldBuilder(
    settings.seed,
    settings.width,
    settings.height,
    settings.plates,
    settings.land,
    settings.warmth,
    settings.rainfall,
    settings.mountains,
    settings.islands,
  );
  while (!builder.advance()) {
    send({
      type: 'progress',
      stage: STAGES[builder.stage()] ?? 'plates',
      fraction: builder.progress(),
    });
    await breathe();
    if (turn !== generation) {
      builder.free();
      return;
    }
  }
  const next = builder.finish();
  engine = next;

  let snapshotRejected: string | null = null;
  try {
    timeline = new Timeline(next, message.snapshot, message.timeline);
  } catch (error) {
    snapshotRejected = error instanceof Error ? error.message : String(error);
    timeline = new Timeline(next);
  }
  shownRevision = timeline.revision;

  watched = null;
  watchedPlace = null;
  watchedFamily = null;
  lastYear = -1;
  lastRoads = { tick: -1, at: 0 };
  shaping = false;
  lastStroke = -1;
  next.refresh();
  const world = worldOf(next, message.settings);
  const frame = frameOf(next, timeline);
  const branches = timeline.branches();
  send({ type: 'world', world, frame, branches, snapshotRejected }, [
    ...landBuffersOf(world),
    ...buffersOf(frame),
  ]);

  pacer.reset();
  timer = setInterval(() => {
    if (!timeline || journey) return;
    if (pacer.run(timeline, performance.now(), () => performance.now())) sendFrame();
    // Time has stopped before the roads could catch up with it.
    else if (roadsAreStale() || familyIsStale()) sendFrame();
  }, FRAME_MS);
  if (message.destination && !message.snapshot) await growTo(message.destination, turn);
}

/** Repeats a history that came with a link, and checks where it ends up. */
async function growTo({ tick, changes, hash }: Destination, turn: number): Promise<void> {
  timeline?.foretell(changes, tick);
  sendFrame();
  await travel();
  // Somebody may have stopped on the way, or gone elsewhere.
  if (turn !== generation || timeline?.branch !== 0 || engine?.tick() !== tick) return;
  send({ type: 'arrived', exact: hash ? engine.stateHash() === hash : null });
}

self.onmessage = async ({ data: message }: MessageEvent<ToWorker>) => {
  try {
    switch (message.type) {
      case 'generate':
        await generate(message);
        break;
      case 'speed':
        pacer.daysPerSecond = message.daysPerSecond;
        break;
      case 'watch':
        watched = message.id;
        // Time may be paused, and then no frame would come by itself.
        sendFrame();
        break;
      case 'watch-family':
        watchedFamily = message.id;
        lastFamily.id = -1;
        sendFrame();
        break;
      case 'watch-place':
        watchedPlace = message.region;
        sendFrame();
        break;
      case 'climate':
        await arrival();
        timeline?.setClimate(message.warmth, message.rainfall);
        sendFrame();
        break;
      case 'act':
        await arrival();
        perform(message.act, message.stroke);
        break;
      case 'settle':
        shaping = false;
        sendFrame();
        break;
      case 'undo':
        await arrival();
        shaping = false;
        lastStroke = -1;
        if (timeline?.undo()) lastYear = -1;
        sendFrame();
        break;
      case 'seek':
        shaping = false;
        // Another branch can have a different past in the same year.
        lastYear = -1;
        lastRoads.tick = -1;
        lastFamily.tick = -1;
        lastSeek = message.request;
        timeline?.seek(message.branch, message.tick, message.grow);
        sendFrame();
        await travel();
        break;
      case 'fork':
        await arrival();
        timeline?.fork();
        sendFrame();
        break;
      case 'rename':
        timeline?.rename(message.branch, message.name);
        sendFrame();
        break;
      case 'remove':
        lastYear = -1;
        lastRoads.tick = -1;
        lastFamily.tick = -1;
        timeline?.remove(message.branch);
        sendFrame();
        await travel();
        break;
      case 'downstream': {
        const route = own(
          engine?.downstream(message.cell) ?? new Float32Array(),
        ) as Float32Array<ArrayBuffer>;
        send({ type: 'downstream', request: message.request, route }, [route.buffer]);
        break;
      }
      case 'moment': {
        await arrival();
        if (!engine || !timeline) throw new Error('There is no world yet');
        // Changes to the land count from when the rivers have found their way.
        engine.refresh();
        const moment = { tick: engine.tick(), changes: timeline.done(), hash: engine.stateHash() };
        send({ type: 'moment', request: message.request, moment });
        break;
      }
      case 'snapshot': {
        await arrival();
        if (!engine || !timeline) throw new Error('There is no world to save yet');
        const bytes = own(engine.snapshot()) as Uint8Array<ArrayBuffer>;
        // The keyframes are copied, not transferred: they are still needed here.
        const saved = timeline.save();
        send({ type: 'snapshot', request: message.request, bytes, timeline: saved }, [
          bytes.buffer,
        ]);
        break;
      }
    }
  } catch (error) {
    send({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};

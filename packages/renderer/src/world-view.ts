// Builds uniform uploads without `eval`, so strict security policies can stay on.
import 'pixi.js/unsafe-eval';
import {
  type Act,
  type Frame,
  HARBOUR_FIELDS,
  type LandPatch,
  SITE_FIELDS,
  type WorldData,
} from '@genesis/protocol';
import {
  BufferImageSource,
  BufferUsage,
  Container,
  Geometry,
  Buffer as GpuBuffer,
  Graphics,
  Mesh,
  MeshGeometry,
  Shader,
  UniformGroup,
  WebGLRenderer,
} from 'pixi.js';
import { Camera, type Point } from './camera';
import { CROWD_FRAGMENT, CROWD_STRIDE, CROWD_VERTEX, Crowd } from './crowd';
import { CameraInput } from './input';
import { Labels } from './labels';
import { BIOME_COLOURS, GROUND, LAYERS, type LayerId, plateColour } from './layers';
import { QualityGovernor } from './quality';
import { drawTerritory, TERRITORY_CELLS } from './realms';
import { buildRibbons, RIVER_FRAGMENT, RIVER_STRIDE, RIVER_VERTEX, type Ribbon } from './rivers';
import {
  HARBOUR_FRAGMENT,
  HARBOUR_VERTEX,
  LANE_FRAGMENT,
  LANE_VERTEX,
  laneRibbons,
  SHIP_FRAGMENT,
  SHIP_VERTEX,
} from './ships';
import { Strikes } from './strikes';
import { softenBorders } from './terrain/ground';
import { TERRAIN_FRAGMENT, TERRAIN_VERTEX } from './terrain/shader';
import { drawTongues } from './tongues';
import { TRADE_FRAGMENT, TRADE_VERTEX, tradeRoutes } from './trade';
import {
  FIELD_FRAGMENT,
  FIELD_VERTEX,
  HOME_FRAGMENT,
  HOME_STRIDE,
  HOME_VERTEX,
  layOutHomes,
  layOutTowns,
  ROAD_FRAGMENT,
  ROAD_VERTEX,
  TOWN_FRAGMENT,
  TOWN_STRIDE,
  TOWN_VERTEX,
} from './village';

const AMBER = 0xf0b35a;
const TRADE_LAYER = LAYERS.findIndex((layer) => layer.id === 'trade');
const REALMS_LAYER = LAYERS.findIndex((layer) => layer.id === 'realms');
const TONGUES_LAYER = LAYERS.findIndex((layer) => layer.id === 'tongues');
/** How long night takes to fall. */
const DUSK_SECONDS = 1.4;
const LAYER_FADE_SECONDS = 0.35;
/** How quickly drawn weather catches up with the simulation, per second. */
const WEATHER_RATE = 7;
/** Spells of weather that the shader has room for. */
const SPELLS = 6;
const SPELL_FIELDS = 6;

export interface WorldViewEvents {
  /** The person picked a cell, or picked nothing (open space beyond the map). */
  onPick(cell: { x: number; y: number } | null): void;
  /** The person picked someone. */
  onPerson(id: number): void;
  /** The person asked for the whole map. */
  onFit(): void;
  /** The person used a tool that acts at once. */
  onStrike(spot: Point): void;
  /** A brush is on the land. Called on every frame until it is lifted. */
  onPaint(spot: Point): void;
  onPaintEnd(): void;
  /** The map was moved by hand, which ends following someone. */
  onPan(): void;
  /** The camera moved. Called at most once per frame. */
  onCamera(camera: Camera): void;
  /** The graphics context was lost and cannot be recovered in place. */
  onLost(): void;
}

export interface WorldViewOptions {
  clouds: boolean;
  /** Shows the land by moonlight, with lights in the windows. */
  night: boolean;
  /** Stops all ambient movement, for screenshots and reduced motion. */
  still: boolean;
}

/** A tool in hand. The next touch of the map uses it. */
export interface Brush {
  /** Cells. */
  radius: number;
  colour: number;
  /** Whether it paints for as long as it is held down. */
  paints: boolean;
  /** Whether to show where it has been, because the land itself will not yet. */
  trail: boolean;
}

/** What to show on the map about the person who is selected. */
export interface Marks {
  person: number;
  /** Where they are going, if they are on a journey. */
  goal: readonly [number, number] | null;
  /** Places they remember. */
  places: readonly (readonly [number, number])[];
}

/** Many copies of one rectangle, drawn together. */
interface Instances {
  mesh: Mesh<Geometry, Shader>;
  buffer: GpuBuffer;
  stride: number;
}

/** Values on their way to the latest state. */
interface Fade {
  now: Float32Array;
  target: Uint8Array;
}

/** Everything that belongs to one world and is thrown away with it. */
interface Scene {
  world: WorldData;
  camera: Camera;
  sources: BufferImageSource[];
  weather: BufferImageSource;
  weatherFade: Fade;
  hazard: BufferImageSource;
  hazardFade: Fade;
  terrain: BufferImageSource;
  climate: BufferImageSource;
  life: BufferImageSource;
  territory: BufferImageSource;
  tongues: BufferImageSource;
  /** Places and their speech, until they are drawn. See `SPEECH_FIELDS`. */
  speech: Float32Array | null;
  crowd: Crowd;
  people: Instances;
  ships: Instances;
  harbours: Instances;
  fields: Instances;
  /** Trodden ground and walls. */
  towns: Instances;
  homes: Instances;
  roads: Mesh<Geometry, Shader> | null;
  /** Goods on the move, drawn over the roads. */
  trade: Mesh<Geometry, Shader> | null;
  /** Lines that boats follow over the water. */
  lanes: Mesh<Geometry, Shader> | null;
  labels: Labels;
  root: Container;
  highlight: Mesh<Geometry, Shader> | null;
}

/**
 * The map: a canvas that draws a world and lets a person move around it.
 *
 * It runs its own frame loop, separate from React. The interface talks to it
 * only through the methods below and the events above.
 */
export class WorldView {
  #renderer: WebGLRenderer;
  #input: CameraInput;
  #scene: Scene | null = null;
  #marker = new Graphics();
  #marked: Point | null = null;
  #marks: Marks | null = null;
  #sketch = new Graphics();
  #following = false;
  /** How far people have got from one simulation frame to the next, 0 to 1. */
  #progress = 1;
  /** Seconds between simulation frames, as measured. */
  #interval = 0.1;
  #sinceFrame = 0;
  #quality = new QualityGovernor();
  #resize: ResizeObserver;
  #frame = 0;
  #last = 0;
  #seconds = 0;
  #options: WorldViewOptions = { clouds: true, night: false, still: false };
  /** How far night has fallen, from 0 to 1. */
  #night = 0;
  #layerFrom = 0;
  #layerTo = 0;
  #layerMix = 1;
  #kin: ReadonlySet<number> | null = null;
  #cameraKey = '';
  #brush: Brush | null = null;
  /** Where the pointer is, in pixels. */
  #pointer: Point | null = null;
  #painting = false;
  #trail: Point[] = [];
  #strikes = new Strikes();

  #uniforms = new UniformGroup({
    uWorld: { value: new Float32Array(2), type: 'vec2<f32>' },
    uCentre: { value: new Float32Array(2), type: 'vec2<f32>' },
    uHalfView: { value: new Float32Array(2), type: 'vec2<f32>' },
    uPixel: { value: 1, type: 'f32' },
    uTime: { value: 0, type: 'f32' },
    uClouds: { value: 1, type: 'f32' },
    uNight: { value: 0, type: 'f32' },
    uLayerFrom: { value: 0, type: 'f32' },
    uLayerTo: { value: 0, type: 'f32' },
    uLayerMix: { value: 1, type: 'f32' },
    uNatural: { value: 1, type: 'f32' },
    uFamily: { value: 0, type: 'f32' },
    uRealmsShown: { value: 0, type: 'f32' },
    uTonguesShown: { value: 0, type: 'f32' },
    uTrade: { value: 0, type: 'f32' },
    uProgress: { value: 1, type: 'f32' },
    uDust: { value: 0, type: 'f32' },
    uSpellAt: { value: new Float32Array(SPELLS * 4), type: 'vec4<f32>', size: SPELLS },
    uSpellKind: { value: new Float32Array(SPELLS * 2), type: 'vec2<f32>', size: SPELLS },
    uStrikeAt: { value: this.#strikes.at, type: 'vec4<f32>', size: Strikes.MOST },
    uStrikeKind: { value: this.#strikes.kind, type: 'vec4<f32>', size: Strikes.MOST },
  });

  private constructor(
    renderer: WebGLRenderer,
    readonly host: HTMLElement,
    readonly events: WorldViewEvents,
  ) {
    this.#renderer = renderer;
    host.append(renderer.canvas);
    this.#input = new CameraInput(host, () => this.#scene?.camera ?? null, {
      onTap: (point) => this.#tap(point),
      onPan: () => {
        if (this.#following) events.onPan();
      },
      onFit: () => events.onFit(),
      tool: () => this.#brush && (this.#brush.paints ? 'brush' : 'other'),
      onPaint: (point) => this.#paint(point),
      onPaintEnd: () => this.#endPaint(),
      onHover: (point) => {
        this.#pointer = point;
      },
    });
    this.#marker.circle(0, 0, 15).fill({ color: AMBER, alpha: 0.14 });
    this.#marker.circle(0, 0, 8).stroke({ color: AMBER, width: 1.75 });
    this.#marker.circle(0, 0, 2.25).fill(AMBER);
    this.#marker.visible = false;

    this.#resize = new ResizeObserver(() => this.#fitCanvas());
    this.#resize.observe(host);
    renderer.canvas.addEventListener('webglcontextlost', () => events.onLost());
    this.#fitCanvas();
    this.#frame = requestAnimationFrame(this.#tick);
  }

  static async create(host: HTMLElement, events: WorldViewEvents): Promise<WorldView> {
    const renderer = new WebGLRenderer();
    await renderer.init({
      background: 0x080c11,
      antialias: false,
      // Lets screenshots read the canvas after a frame is finished.
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
      width: 1,
      height: 1,
    });
    return new WorldView(renderer, host, events);
  }

  destroy(): void {
    cancelAnimationFrame(this.#frame);
    this.#resize.disconnect();
    this.#input.destroy();
    this.#clearScene();
    this.#marker.destroy();
    this.#sketch.destroy();
    this.#renderer.canvas.remove();
    this.#renderer.destroy();
  }

  get camera(): Camera | null {
    return this.#scene?.camera ?? null;
  }

  setOptions(options: Partial<WorldViewOptions>): void {
    this.#options = { ...this.#options, ...options };
    if (this.#scene) this.#scene.camera.reducedMotion = this.#options.still;
  }

  setLayer(id: LayerId): void {
    const index = LAYERS.findIndex((layer) => layer.id === id);
    if (index < 0 || index === this.#layerTo) return;
    this.#layerFrom = this.#layerMix > 0.5 ? this.#layerTo : this.#layerFrom;
    this.#layerTo = index;
    this.#layerMix = this.#options.still ? 1 : 0;
    this.#drawSpeech();
  }

  /** Works out who speaks what where, once somebody looks. */
  #drawSpeech(): void {
    const scene = this.#scene;
    if (!scene?.speech || this.#layerTo !== TONGUES_LAYER) return;
    const { tongues } = scene;
    drawTongues(scene.speech, tongues.width, tongues.height, tongues.resource as Uint8Array);
    tongues.update();
    scene.speech = null;
  }

  /**
   * Replaces the world on screen. If only its land has changed, the camera and
   * whatever is marked stay.
   */
  setWorld(world: WorldData, frame: Frame, reshaped = false): void {
    const [before, marked, marks, following] = [
      reshaped ? this.#scene : null,
      this.#marked,
      this.#marks,
      this.#following,
    ];
    this.#clearScene();
    this.#trail = [];
    if (!reshaped) this.#strikes.clear();
    const { width, height } = world;
    const cells = width * height;

    const ground = new Uint8Array(cells * 4);
    const biomes = new Uint8Array(cells * 4);
    const plates = new Uint8Array(cells * 4);
    for (let i = 0; i < cells; i++) {
      const biome = world.biome[i] ?? 0;
      const natural = GROUND[biome] ?? { colour: [0, 0, 0] as const, trees: 0 };
      ground.set(natural.colour, i * 4);
      ground[i * 4 + 3] = natural.trees * 255;
      biomes.set(BIOME_COLOURS[biome] ?? [0, 0, 0], i * 4);
      biomes[i * 4 + 3] = 255;
      plates.set(plateColour(world.plate[i] ?? 0), i * 4);
      plates[i * 4 + 3] = 255;
    }

    softenBorders(ground, world.biome, width, height);

    const texture = (resource: Uint8Array | Uint16Array, w = width, h = height) =>
      new BufferImageSource({
        resource,
        width: w,
        height: h,
        format: resource instanceof Uint16Array ? 'rgba16float' : 'rgba8unorm',
        alphaMode: 'no-premultiply-alpha',
        scaleMode: 'linear',
        addressMode: 'clamp-to-edge',
        autoGenerateMipmaps: false,
      });
    const climate = texture(world.climate);
    const weather = texture(frame.weather.slice(), frame.regionsWide, frame.regionsHigh);
    const life = texture(frame.life.slice(), frame.regionsWide, frame.regionsHigh);
    const wide = Math.ceil(width / TERRITORY_CELLS);
    const high = Math.ceil(height / TERRITORY_CELLS);
    const territory = texture(new Uint8Array(wide * high * 4), wide, high);
    const tongues = texture(new Uint8Array(wide * high * 4), wide, high);
    const hazard = texture(frame.hazards.slice(), frame.regionsWide, frame.regionsHigh);
    const terrain = texture(world.terrain);
    const sources = {
      uTerrain: terrain,
      uClimate: climate,
      uGround: texture(ground),
      uBiomes: texture(biomes),
      uPlates: texture(plates),
      uWeather: weather,
      uLife: life,
      uRealms: territory,
      uTongues: tongues,
      uHazard: hazard,
    };

    const root = new Container();
    const screen = new MeshGeometry({
      positions: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
      uvs: new Float32Array(8),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    root.addChild(
      new Mesh({
        geometry: screen,
        shader: Shader.from({
          gl: { vertex: TERRAIN_VERTEX, fragment: TERRAIN_FRAGMENT, name: 'terrain' },
          resources: { ...sources, view: this.#uniforms },
        }),
      }),
    );

    const camera = before?.camera ?? new Camera(width, height);
    camera.reducedMotion = this.#options.still;
    camera.resize(this.#viewport());
    if (!before) camera.fit();
    // A wide map in a tall window would be a thin strip. Start closer there.
    const { width: across, height: down } = camera.viewport;
    if (!before && down > across) camera.moveTo(camera.x, camera.y, (down * 0.55) / height);

    const crowd = new Crowd();
    const people = this.#instances(
      CROWD_STRIDE,
      { aMove: ['float32x4', 0], aWho: ['float32x4', 4] },
      { vertex: CROWD_VERTEX, fragment: CROWD_FRAGMENT, name: 'crowd' },
    );
    const ships = this.#instances(
      CROWD_STRIDE,
      { aMove: ['float32x4', 0], aWho: ['float32x4', 4] },
      { vertex: SHIP_VERTEX, fragment: SHIP_FRAGMENT, name: 'ships' },
    );
    const harbours = this.#instances(
      HARBOUR_FIELDS,
      { aShore: ['float32x4', 0], aPort: ['float32x2', 4] },
      { vertex: HARBOUR_VERTEX, fragment: HARBOUR_FRAGMENT, name: 'harbours' },
    );
    fill(harbours, new Float32Array(0));
    const fields = this.#instances(
      SITE_FIELDS,
      { aPlace: ['float32x4', 0], aWork: ['float32x4', 4] },
      { vertex: FIELD_VERTEX, fragment: FIELD_FRAGMENT, name: 'fields' },
      { uTerrain: sources.uTerrain, uClimate: climate, uWeather: weather },
    );
    const towns = this.#instances(
      TOWN_STRIDE,
      { aTown: ['float32x4', 0] },
      { vertex: TOWN_VERTEX, fragment: TOWN_FRAGMENT, name: 'towns' },
      { uTerrain: sources.uTerrain, uClimate: climate },
    );
    const homes = this.#instances(
      HOME_STRIDE,
      { aHome: ['float32x4', 0], aKind: ['float32x2', 4] },
      { vertex: HOME_VERTEX, fragment: HOME_FRAGMENT, name: 'homes' },
    );

    this.#scene = {
      world,
      camera,
      climate,
      life,
      territory,
      tongues,
      speech: null,
      crowd,
      people,
      ships,
      harbours,
      fields,
      towns,
      homes,
      roads: null,
      trade: null,
      lanes: null,
      labels: new Labels(this.host),
      weather,
      weatherFade: fadeTo(frame.weather, before?.weatherFade),
      hazard,
      hazardFade: fadeTo(frame.hazards, before?.hazardFade),
      terrain,
      sources: Object.values(sources),
      root,
      highlight: null,
    };
    root.addChild(fields.mesh);
    root.addChild(this.#ribbonMesh(buildRibbons(world.riverPoints, world.riverLengths), 'river'));
    root.addChild(harbours.mesh);
    root.addChild(towns.mesh);
    root.addChild(homes.mesh);
    root.addChild(ships.mesh);
    root.addChild(people.mesh);
    root.addChild(this.#sketch);
    root.addChild(this.#marker);
    this.#marked = before ? marked : null;
    this.#marks = before ? marks : null;
    this.#following = before !== null && following;
    this.#moveCrowd(this.#scene, frame.people);
    this.#build(this.#scene, frame);
    this.#setSky(frame);
    this.#progress = 1;
    this.#uniforms.uniforms.uWorld = new Float32Array([width, height]);
    this.#cameraKey = '';
  }

  setFrame(frame: Frame): void {
    const scene = this.#scene;
    if (!scene) return;
    scene.weatherFade.target = frame.weather;
    scene.hazardFade.target = frame.hazards;
    (scene.life.resource as Uint8Array).set(frame.life);
    scene.life.update();
    // Aim to arrive just as the next frame is due.
    this.#interval += (Math.min(this.#sinceFrame, 0.4) - this.#interval) * 0.25;
    this.#sinceFrame = 0;
    this.#moveCrowd(scene, frame.people);
    this.#build(scene, frame);
    this.#setSky(frame);
  }

  #setSky({ dust, spells }: Frame): void {
    const { uniforms } = this.#uniforms;
    uniforms.uDust = dust;
    const [at, kind] = [new Float32Array(SPELLS * 4), new Float32Array(SPELLS * 2)];
    // With more than fit, the latest ones are shown.
    const first = Math.max(0, spells.length / SPELL_FIELDS - SPELLS);
    for (let i = 0; i < SPELLS; i++) {
      const spell = spells.subarray((first + i) * SPELL_FIELDS, (first + i + 1) * SPELL_FIELDS);
      if (spell.length < SPELL_FIELDS) break;
      at.set(spell.subarray(0, 4), i * 4);
      kind.set(spell.subarray(4), i * 2);
    }
    uniforms.uSpellAt = at;
    uniforms.uSpellKind = kind;
  }

  /** Shows part of the land as it is while somebody shapes it. */
  patch({ left, top, width, height, terrain }: LandPatch): void {
    const scene = this.#scene;
    if (!scene) return;
    const whole = scene.world.terrain;
    for (let row = 0; row < height; row++) {
      const line = terrain.subarray(row * width * 4, (row + 1) * width * 4);
      whole.set(line, ((top + row) * scene.world.width + left) * 4);
    }
    scene.terrain.update();
  }

  /** Takes a tool in hand, or puts it away. */
  setBrush(brush: Brush | null): void {
    this.#brush = brush;
    if (!brush?.paints) this.#endPaint();
    this.host.style.cursor = brush ? 'crosshair' : '';
  }

  /** Shows somebody's act as it happens. */
  strike(act: Act): void {
    if (!this.#options.still) this.#strikes.add(act);
  }

  #paint(point: Point): void {
    this.#pointer = point;
    this.#painting = true;
  }

  #endPaint(): void {
    if (!this.#painting) return;
    this.#painting = false;
    this.events.onPaintEnd();
  }

  /** Updates what people have built. */
  #build(scene: Scene, { sites, roads }: Frame): void {
    fill(scene.fields, sites);
    fill(scene.towns, layOutTowns(sites));
    fill(
      scene.homes,
      layOutHomes(sites, (x, y) => isWet(scene.world, x, y)),
    );
    if (!roads) return;
    scene.labels.update(sites, roads.names, roads.realms, roads.speech);
    const { territory } = scene;
    drawTerritory(sites, territory.width, territory.height, territory.resource as Uint8Array);
    territory.update();
    scene.speech = roads.speech.places;
    this.#drawSpeech();
    for (const old of [scene.roads, scene.trade, scene.lanes]) {
      old?.geometry.destroy(true);
      old?.shader?.destroy();
      old?.destroy();
    }
    const draw = (points: Float32Array, lengths: Uint32Array, kind: 'road' | 'trade' | 'lane') => {
      if (lengths.length === 0) return null;
      const mesh = this.#ribbonMesh(buildRibbons(points, lengths), kind);
      // Above fields and rivers, which it bridges, and under homes and people.
      scene.root.addChildAt(mesh, scene.root.getChildIndex(scene.towns.mesh));
      return mesh;
    };
    const lanes = laneRibbons(roads.lanes);
    scene.lanes = draw(lanes.points, lanes.lengths, 'lane');
    fill(scene.harbours, roads.harbours);
    scene.roads = draw(roads.points, roads.lengths, 'road');
    const routes = tradeRoutes(roads);
    scene.trade = draw(routes.points, routes.lengths, 'trade');
  }

  #moveCrowd(scene: Scene, people: Float32Array): void {
    scene.crowd.update(people, this.#progress, this.#kin);
    this.#progress = this.#options.still ? 1 : 0;
    fill(scene.people, scene.crowd.data);
    fill(scene.ships, scene.crowd.sailors());
  }

  /** A mesh that draws one rectangle for each record in a buffer. */
  #instances(
    stride: number,
    fields: Record<string, [format: 'float32x2' | 'float32x4', position: number]>,
    gl: { vertex: string; fragment: string; name: string },
    textures: Record<string, BufferImageSource> = {},
  ): Instances {
    const buffer = new GpuBuffer({
      data: new Float32Array(stride),
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const records = Object.entries(fields).map(([name, [format, position]]) => [
      name,
      { buffer, format, stride: stride * 4, offset: position * 4, instance: true },
    ]);
    const geometry = new Geometry({
      attributes: {
        aCorner: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
        ...Object.fromEntries(records),
      },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
      instanceCount: 1,
    });
    const shader = Shader.from({ gl, resources: { ...textures, view: this.#uniforms } });
    return { mesh: new Mesh({ geometry, shader }), buffer, stride };
  }

  /** Lets a family stand out from everybody else. Null shows all alike. */
  setKin(kin: ReadonlySet<number> | null): void {
    this.#kin = kin;
    this.#uniforms.uniforms.uFamily = kin ? 1 : 0;
  }

  /** Marks a person, where they are heading and the places they remember. */
  markPerson(marks: Marks | null): void {
    this.#marks = marks;
    if (!marks) this.#following = false;
  }

  /** Keeps the marked person in the middle of the screen. */
  follow(following: boolean): void {
    this.#following = following && this.#marks !== null;
  }

  /** Moves the camera to someone, close enough to see them. */
  visit(id: number): void {
    const at = this.#scene?.crowd.find(id, this.#progress);
    const camera = this.#scene?.camera;
    if (at && camera) camera.moveTo(at.x, at.y, Math.max(camera.scale, 9));
  }

  /** People are small, so a tap close to someone means them. */
  #tap(point: Point): void {
    const scene = this.#scene;
    if (!scene) return;
    if (this.#brush) {
      if (!this.#cellAt(point)) return;
      const spot = scene.camera.toWorld(point);
      if (!this.#brush.paints) this.events.onStrike(spot);
      else {
        this.events.onPaint(spot);
        this.events.onPaintEnd();
      }
      return;
    }
    const reach = 13 / scene.camera.scale;
    const id = scene.crowd.nearest(scene.camera.toWorld(point), reach, this.#progress);
    if (id === null) this.events.onPick(this.#cellAt(point));
    else this.events.onPerson(id);
  }

  #drawBrush({ camera }: Scene): void {
    const brush = this.#brush;
    if (!brush) return;
    const { colour } = brush;
    const size = brush.radius * camera.scale;
    for (const spot of this.#trail) {
      const { x, y } = camera.toScreen(spot);
      this.#sketch.circle(x, y, size * 0.85).fill({ color: colour, alpha: 0.05 });
    }
    if (!this.#pointer) return;
    const { x, y } = this.#pointer;
    // Dark under light, so that it shows on snow and on the deep sea.
    this.#sketch.circle(x, y, size).stroke({ color: 0x080c11, width: 4, alpha: 0.35 });
    this.#sketch.circle(x, y, size).stroke({ color: colour, width: 1.75, alpha: 0.95 });
    if (this.#painting) this.#sketch.circle(x, y, size).fill({ color: colour, alpha: 0.07 });
    this.#sketch.circle(x, y, 1.75).fill(colour);
  }

  #drawMarks(scene: Scene): void {
    const sketch = this.#sketch.clear();
    this.#drawBrush(scene);
    const { camera, crowd } = scene;
    const marks = this.#marks;
    const at = marks ? crowd.find(marks.person, this.#progress) : null;
    if (!marks || !at) return;
    if (this.#following) {
      // Steady while they potter about, prompt when they travel.
      camera.x += (at.x - camera.x) * 0.12;
      camera.y += (at.y - camera.y) * 0.12;
    }
    const person = camera.toScreen(at);
    for (const [x, y] of marks.places) {
      const place = camera.toScreen({ x, y });
      sketch.circle(place.x, place.y, 9).stroke({ color: 0xe8ecf1, width: 1.25, alpha: 0.55 });
      sketch.circle(place.x, place.y, 1.75).fill({ color: 0xe8ecf1, alpha: 0.7 });
    }
    if (marks.goal) {
      const goal = camera.toScreen({ x: marks.goal[0], y: marks.goal[1] });
      const length = Math.hypot(goal.x - person.x, goal.y - person.y);
      for (let d = 14; d < length - 6; d += 9) {
        const point = (t: number) => ({
          x: person.x + ((goal.x - person.x) * t) / length,
          y: person.y + ((goal.y - person.y) * t) / length,
        });
        const [a, b] = [point(d), point(Math.min(d + 4.5, length - 6))];
        sketch.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      if (length > 20) sketch.stroke({ color: AMBER, width: 1.75, alpha: 0.9 });
    }
    sketch.circle(person.x, person.y, 11).stroke({ color: AMBER, width: 2 });
  }

  /** Marks a cell, and optionally the route its water takes to the sea. */
  mark(cell: Point | null, route: Float32Array | null = null): void {
    const scene = this.#scene;
    if (!scene) return;
    this.#marked = cell ? { x: cell.x + 0.5, y: cell.y + 0.5 } : null;
    if (scene.highlight) {
      scene.highlight.destroy();
      scene.highlight = null;
    }
    const count = route ? route.length / 2 : 0;
    if (!cell || !route || count < 2) return;

    const points = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      points.set(route.subarray(i * 2, i * 2 + 2), i * 3);
    }
    // Start at the marker rather than at the edge of its cell.
    points.set([cell.x + 0.5, cell.y + 0.5], 0);
    const ribbon = buildRibbons(points, new Uint32Array([count]));
    scene.highlight = this.#ribbonMesh(ribbon, 'route');
    scene.root.addChildAt(scene.highlight, scene.root.getChildIndex(scene.homes.mesh));
  }

  /** Draws one frame now and returns it as a PNG. */
  async capture(): Promise<Blob> {
    const picture = document.createElement('canvas');
    const map = this.#renderer.canvas as HTMLCanvasElement;
    picture.width = map.width;
    picture.height = map.height;
    this.paint(picture);
    return new Promise((resolve, reject) => {
      const done = (blob: Blob | null) =>
        blob ? resolve(blob) : reject(new Error('The picture could not be made'));
      picture.toBlob(done, 'image/png');
    });
  }

  /** Draws the map as it is now onto a canvas, names included. */
  paint(picture: HTMLCanvasElement): void {
    if (this.#options.still) this.#arrive();
    this.#draw();
    const pen = picture.getContext('2d');
    if (!pen) return;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.drawImage(this.#renderer.canvas as HTMLCanvasElement, 0, 0, picture.width, picture.height);
    this.#scene?.labels.drawOn(picture, picture.width / this.#viewport().width);
    pen.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** Skips to where everything is heading, instead of easing there. */
  #arrive(): void {
    const scene = this.#scene;
    if (!scene) return;
    this.#progress = 1;
    blend(scene.weather, scene.weatherFade, 1);
    blend(scene.hazard, scene.hazardFade, 1);
  }

  #ribbonMesh(
    ribbon: Ribbon,
    kind: 'river' | 'route' | 'road' | 'trade' | 'lane',
  ): Mesh<Geometry, Shader> {
    const scene = this.#scene;
    if (!scene) throw new Error('Ribbons need a world');
    const buffer = new GpuBuffer({
      data: ribbon.vertices,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const attribute = (format: 'float32' | 'float32x2', position: number) => ({
      buffer,
      format,
      stride: RIVER_STRIDE * 4,
      offset: position * 4,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: attribute('float32x2', 0),
        aNormal: attribute('float32x2', 2),
        aSide: attribute('float32', 4),
        aDischarge: attribute('float32', 5),
        aDistance: attribute('float32', 6),
      },
      indexBuffer: ribbon.indices,
    });
    const river = { vertex: RIVER_VERTEX, fragment: RIVER_FRAGMENT, name: 'rivers' };
    const programs = {
      river,
      route: river,
      road: { vertex: ROAD_VERTEX, fragment: ROAD_FRAGMENT, name: 'roads' },
      lane: { vertex: LANE_VERTEX, fragment: LANE_FRAGMENT, name: 'lanes' },
      trade: { vertex: TRADE_VERTEX, fragment: TRADE_FRAGMENT, name: 'trade' },
    };
    return new Mesh({
      geometry,
      shader: Shader.from({
        gl: programs[kind],
        resources: {
          uClimate: scene.climate,
          uWeather: scene.weather,
          view: this.#uniforms,
          ribbon: { uHighlight: { value: kind === 'route' ? 1 : 0, type: 'f32' } },
        },
      }),
    });
  }

  #clearScene(): void {
    const scene = this.#scene;
    if (!scene) return;
    scene.root.removeChild(this.#marker);
    scene.root.removeChild(this.#sketch);
    scene.labels.destroy();
    for (const child of scene.root.children) {
      if (child instanceof Mesh) {
        child.geometry.destroy(true);
        child.shader?.destroy();
      }
    }
    scene.root.destroy({ children: true });
    for (const source of scene.sources) source.destroy();
    this.#scene = null;
  }

  #viewport() {
    const { clientWidth, clientHeight } = this.host;
    return { width: Math.max(1, clientWidth), height: Math.max(1, clientHeight) };
  }

  #fitCanvas(): void {
    const { width, height } = this.#viewport();
    const sharpness = Math.min(window.devicePixelRatio || 1, 2) * this.#quality.renderScale;
    this.#renderer.resize(width, height, sharpness);
    this.#renderer.canvas.style.width = '100%';
    this.#renderer.canvas.style.height = '100%';
    this.#scene?.camera.resize({ width, height });
  }

  #cellAt(point: Point): { x: number; y: number } | null {
    const scene = this.#scene;
    if (!scene) return null;
    const world = scene.camera.toWorld(point);
    const cell = { x: Math.floor(world.x), y: Math.floor(world.y) };
    const inside =
      cell.x >= 0 && cell.y >= 0 && cell.x < scene.world.width && cell.y < scene.world.height;
    return inside ? cell : null;
  }

  #tick = (time: number): void => {
    this.#frame = requestAnimationFrame(this.#tick);
    const elapsed = this.#last ? time - this.#last : 16;
    this.#last = time;
    const scene = this.#scene;
    if (!scene) return;

    const seconds = Math.min(elapsed / 1000, 0.1);
    if (!this.#options.still) {
      this.#seconds += seconds;
      if (this.#quality.record(elapsed)) this.#fitCanvas();
    }
    this.#input.update(seconds);
    scene.camera.update(seconds);
    this.#layerMix = Math.min(1, this.#layerMix + seconds / LAYER_FADE_SECONDS);
    // Night falls and lifts slowly, unless nothing is to move.
    const dusk =
      (this.#options.still ? 1 : seconds / DUSK_SECONDS) * (this.#options.night ? 1 : -1);
    this.#night = Math.max(0, Math.min(1, this.#night + dusk));
    this.#sinceFrame += elapsed / 1000;
    this.#progress = Math.min(1, this.#progress + seconds / Math.max(this.#interval, 0.03));
    const share = this.#options.still ? 1 : 1 - Math.exp(-WEATHER_RATE * seconds);
    blend(scene.weather, scene.weatherFade, share);
    blend(scene.hazard, scene.hazardFade, share);
    this.#strikes.update(seconds);
    if (this.#painting && this.#pointer) {
      const spot = scene.camera.toWorld(this.#pointer);
      this.events.onPaint(spot);
      const last = this.#trail.at(-1);
      const step = (this.#brush?.radius ?? 0) * 0.2;
      if (this.#brush?.trail && !(last && Math.hypot(last.x - spot.x, last.y - spot.y) < step)) {
        this.#trail.push(spot);
      }
    }
    this.#draw();

    const { x, y, scale } = scene.camera;
    const key = `${x.toFixed(2)} ${y.toFixed(2)} ${scale.toFixed(3)}`;
    if (key !== this.#cameraKey) {
      this.#cameraKey = key;
      this.events.onCamera(scene.camera);
    }
  };

  #draw(): void {
    const scene = this.#scene;
    if (!scene) return;
    const { camera } = scene;
    this.#drawMarks(scene);
    const naming = { [REALMS_LAYER]: 'realms', [TONGUES_LAYER]: 'tongues' } as const;
    scene.labels.place(camera, naming[this.#layerTo] ?? null);
    const { width, height } = camera.viewport;
    const uniforms = this.#uniforms.uniforms;
    const [shakeX, shakeY] = this.#strikes.shake();
    uniforms.uCentre = new Float32Array([
      camera.x + shakeX / camera.scale,
      camera.y + shakeY / camera.scale,
    ]);
    uniforms.uStrikeAt = this.#strikes.at;
    uniforms.uStrikeKind = this.#strikes.kind;
    uniforms.uHalfView = new Float32Array([width / 2 / camera.scale, height / 2 / camera.scale]);
    uniforms.uPixel = 1 / camera.scale;
    uniforms.uProgress = this.#progress;
    // Wrapped well before 32-bit floats lose the fraction that moves water.
    uniforms.uTime = this.#seconds % 7200;
    uniforms.uClouds = this.#options.clouds ? 1 : 0;
    uniforms.uNight = this.#night;
    uniforms.uLayerFrom = this.#layerFrom;
    uniforms.uLayerTo = this.#layerTo;
    uniforms.uLayerMix = this.#layerMix;
    const showing = (layer: number) =>
      (this.#layerFrom === layer ? 1 - this.#layerMix : 0) +
      (this.#layerTo === layer ? this.#layerMix : 0);
    uniforms.uNatural = showing(0);
    uniforms.uTrade = showing(TRADE_LAYER);
    uniforms.uRealmsShown = showing(REALMS_LAYER);
    uniforms.uTonguesShown = showing(TONGUES_LAYER);
    this.#uniforms.update();

    this.#marker.visible = this.#marked !== null;
    if (this.#marked) this.#marker.position.copyFrom(camera.toScreen(this.#marked));
    this.#renderer.render(scene.root);
  }
}

/** Whether a home here would stand in water. Rivers are as wide as drawn. */
function isWet({ width, height, biome, discharge }: WorldData, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const [cx, cy] = [Math.floor(x) + dx, Math.floor(y) + dy];
      if (cx < 0 || cy < 0 || cx >= width || cy >= height) return true;
      const cell = cy * width + cx;
      const inside = dx === 0 && dy === 0;
      if (inside && (biome[cell] ?? 0) < 2) return true;
      const reach = 0.0095 * Math.sqrt(discharge[cell] ?? 0);
      if (reach > 0.1 && Math.hypot(cx + 0.5 - x, cy + 0.5 - y) < reach + 0.3) return true;
    }
  }
  return false;
}

/** Shows these records, one rectangle each. */
function fill({ mesh, buffer, stride }: Instances, data: Float32Array<ArrayBuffer>): void {
  const count = data.length / stride;
  // A buffer without contents cannot be drawn.
  mesh.visible = count > 0;
  if (count === 0) return;
  buffer.data = data;
  mesh.geometry.instanceCount = count;
}

const fadeTo = (target: Uint8Array, before?: Fade): Fade => ({
  now: before?.now ?? Float32Array.from(target),
  target,
});

/** Eases towards the latest state, so that seasons flow instead of stepping. */
function blend(source: BufferImageSource, { now, target }: Fade, share: number): void {
  const pixels = source.resource as Uint8Array;
  let changed = false;
  for (let i = 0; i < now.length; i++) {
    const before = now[i] ?? 0;
    const next = before + ((target[i] ?? 0) - before) * share;
    now[i] = next;
    const rounded = Math.round(next);
    if (pixels[i] !== rounded) {
      pixels[i] = rounded;
      changed = true;
    }
  }
  if (changed) source.update();
}

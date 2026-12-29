import {
  ACTIVITIES,
  type Act,
  type Change,
  DAYS_PER_YEAR,
  type Deed,
  dateFromTick,
  type Frame,
  HARBOUR_FIELDS,
  type Language,
  PERSON_FIELDS,
  REGION_CELLS,
  SITE_FIELDS,
  type Spot,
  type WorldData,
  type WorldSettings,
} from '@genesis/protocol';
import { type LayerId, WorldView } from '@genesis/renderer';
import { EngineClient } from '../engine/client';
import { workBy } from '../engine/timeline';
import { download, fileName, shrink } from '../saves/download';
import { ENDING, packWorld, readWorld } from '../saves/file';
import { loadShowcase } from '../saves/showcase';
import { type Save, SaveStore } from '../saves/store';
import { coveredByPanels } from '../ui/covered';
import { positionOf } from '../ui/person';
import { isJourney, tollText } from '../ui/words';
import { toLink } from './link';
import { fromMomentLink, type MomentLink, toMomentLink, toStep } from './moment-link';
import { type Cell, type Moment, notify, SPEEDS, useStore } from './store';
import { Studio } from './studio';
import { endOf, playhead, sharedUntil } from './timeline';
import { isBrush, toolFor } from './tools';

const set = useStore.setState;
const get = useStore.getState;

/** Person-days that an ordinary computer gets through each second, travelling. */
const WORK_PER_SECOND = 600_000;
const SAME = 'You are there. Everything is as it was, to the last digit.';
const DRIFTED =
  'This is the day, but the link was made with other rules, so history went another way.';

/** Time between touches of a brush that is held down. */
const DAB_MS = 50;
/** A brush works slowly, so that its strength can be felt. */
const DAB_SHARE = 0.6;
/** Acts further back than this are not shown again when time is replayed. */
const REPLAY_DAYS = 60;
const BRUSH_COLOURS: Partial<Record<Deed, number>> = {
  moisten: 0x8ab8e0,
  parch: 0xe0bd80,
  fire: 0xff6b47,
  plague: 0xff6b47,
  quake: 0xff6b47,
  eruption: 0xff6b47,
  meteor: 0xff6b47,
};

/**
 * Connects the engine, the map and the store, and carries out what a person
 * asks for. Components call these methods and never touch the parts directly.
 */
/** What a world can be continued from. */
export type Moored = Pick<Save, 'snapshot' | 'timeline'> & Partial<Pick<Save, 'camera'>>;

export class Session {
  readonly saves = new SaveStore();
  /** Makes films, books and comparisons. */
  readonly studio: Studio;
  #engine: EngineClient;
  #view: WorldView | null = null;
  /** Why there is no map, which no other world can change. */
  #mapless: string | null = null;
  #host: HTMLElement | null = null;
  #pendingCamera: Save['camera'] | null = null;
  #still: boolean;
  /** Kept so that a death can be told by name. */
  #watchedName: string | null = null;
  /** The last day on which they may have been born. */
  #watchedBorn = 0;
  /** The next place to scrub to. At most one request goes out per picture. */
  #scrubFrame: number | null = null;
  #lastSeek = 0;
  /** Numbers the strokes of the brush, and every other act. */
  #stroke = 0;
  #timelineWasOpen = false;
  #lastDab: { spot: Cell; at: number } | null = null;
  /** New land, until there is a frame to draw it with. */
  #newLand: WorldData | null = null;
  /** The day of the latest act by hand, which has been shown already. */
  #actedOn = -1;
  #reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(options: { still: boolean }) {
    this.#still = options.still;
    this.studio = new Studio({
      view: () => this.#view,
      host: () => this.#host,
      still: this.#still || this.#reducedMotion,
      pause: () => this.setPlaying(false),
      goTo: (moment, grow) => this.goTo(moment, grow),
      watch: (person) => this.#engine.watch(person),
    });
    this.#engine = new EngineClient({
      onProgress: (stage, fraction) => {
        const { building } = get();
        if (building) set({ building: { ...building, stage, fraction } });
      },
      onWorld: (world, frame, branches, snapshotRejected) => {
        set({
          world,
          frame,
          building: null,
          failure: this.#mapless,
          selection: null,
          person: null,
          kinOf: null,
          family: null,
          kinShown: false,
          realm: null,
          realms: frame.roads?.realms ?? [],
          languages: frame.roads?.speech.languages ?? [],
          annals: frame.roads?.annals ?? [],
          harbours: frame.roads?.harbours ?? new Float32Array(0),
          following: false,
          history: frame.history,
          branches,
          scrub: null,
          bound: null,
          painting: false,
        });
        this.#newLand = null;
        this.#view?.setKin(null);
        this.#actedOn = -1;
        this.#view?.setWorld(world, frame);
        if (this.#pendingCamera) {
          const { x, y, scale } = this.#pendingCamera;
          this.#view?.camera?.moveTo(x, y, scale);
          this.#pendingCamera = null;
        }
        this.#applySpeed();
        if (snapshotRejected) {
          notify(`The world was rebuilt from its beginning, because ${snapshotRejected}.`);
        }
      },
      onFrame: (frame) => {
        const previous = get().frame;
        if (frame.seek === this.#lastSeek) set({ bound: null });
        set(frame.history ? { frame, history: frame.history } : { frame });
        if (frame.family && frame.family.id === get().kinOf) {
          set({ family: frame.family });
          this.#showKin();
        }
        if (frame.roads) {
          const { realms, annals, harbours, speech } = frame.roads;
          set({ realms, annals, harbours, languages: speech.languages });
        }
        if (this.#newLand) this.#showLand(this.#newLand, frame);
        else this.#view?.setFrame(frame);
        if (frame.seek === this.#lastSeek && frame.heading === null) {
          this.studio.arrived(frame);
        }
        this.#replayActs(frame, previous);
        this.#attend(frame, previous);
      },
      onLand: (world) => {
        this.#newLand = world;
      },
      onPatch: (patch) => this.#view?.patch(patch),
      onToll: (act, toll) => {
        this.#view?.strike(act);
        notify(tollText(act, toll));
      },
      onBranches: (branches) => set({ branches }),
      onArrival: (exact) => {
        set({ destination: null });
        if (exact === null) notify('You are there.');
        else notify(exact ? SAME : DRIFTED);
      },
      onFailure: (failure) => set({ failure, building: null }),
    });
  }

  /** Puts the map into the page. Returns a function that takes it out again. */
  attach(host: HTMLElement): () => void {
    this.#host = host;
    let current = true;
    const events = {
      onPick: (cell: Cell | null) => void this.select(cell),
      onPerson: (id: number) => this.selectPerson(id),
      onStrike: (spot: Cell) => this.#act(spot),
      onPaint: (spot: Cell) => this.#dab(spot),
      onPaintEnd: () => this.#endStroke(),
      onPan: () => this.setFollowing(false),
      onFit: () => this.fit(),
      onCamera: (camera: { scale: number }) => {
        if (Math.abs(get().scale - camera.scale) > camera.scale * 0.01)
          set({ scale: camera.scale });
      },
      onLost: () =>
        this.#loseMap('The graphics card stopped responding. Reload the page to continue.'),
    };
    WorldView.create(host, events).then(
      (view) => {
        if (!current) {
          view.destroy();
          return;
        }
        this.#view = view;
        const { world, frame, layer, clouds, night } = get();
        view.setOptions({ still: this.#still || this.#reducedMotion, clouds, night });
        view.setLayer(layer);
        this.#showTool();
        if (world && frame) view.setWorld(world, frame);
      },
      () => this.#loseMap('This browser cannot draw the map. Genesis needs WebGL 2.'),
    );
    return () => {
      current = false;
      this.#view?.destroy();
      this.#view = null;
      this.#host = null;
    };
  }

  #loseMap(why: string): void {
    this.#mapless = why;
    set({ failure: why });
  }

  destroy(): void {
    this.#engine.destroy();
  }

  open(settings: WorldSettings, from: Moored | null = null, link: MomentLink | null = null): void {
    const destination = link?.destination ?? null;
    this.#pendingCamera = from?.camera ?? link?.look ?? null;
    set({
      building: { stage: 'plates', fraction: 0, settings },
      failure: this.#mapless,
      dialog: null,
      destination: destination && { tick: destination.tick, changes: destination.changes.length },
    });
    // Somebody who follows a link to a day wants to look around there first.
    if (destination) set({ playing: false });
    // The address keeps leading to the same place when the page is reloaded.
    else history.replaceState(null, '', `#${toLink(settings)}`);
    this.#engine.setSpeed(0);
    this.#engine.generate(
      settings,
      from?.snapshot ?? null,
      from?.timeline ?? null,
      link?.destination ?? null,
    );
  }

  /** Opens a world that has grown old already. Returns whether that worked. */
  async openShowcase(): Promise<boolean> {
    try {
      const save = await loadShowcase();
      this.open(save.settings, save);
      return true;
    } catch {
      notify('The old world could not be loaded. Check your connection and try again.');
      return false;
    }
  }

  setLayer(layer: LayerId): void {
    set({ layer });
    this.#view?.setLayer(layer);
  }

  setClouds(clouds: boolean): void {
    set({ clouds });
    this.#view?.setOptions({ clouds });
  }

  setNight(night: boolean): void {
    set({ night });
    this.#view?.setOptions({ night });
  }

  setPlaying(playing: boolean): void {
    set({ playing });
    this.#applySpeed();
  }

  setSpeed(speed: number): void {
    set({ speed, playing: true });
    this.#applySpeed();
  }

  #applySpeed(): void {
    const { playing, speed, scrub, painting } = get();
    const running = playing && !scrub && !painting && !this.#still;
    this.#engine.setSpeed(running ? (SPEEDS[speed]?.days ?? 0) : 0);
  }

  toggleTimeline(): void {
    set({ timelineOpen: !get().timelineOpen });
  }

  /** Travels to a day of a branch. With `grow`, it lives on until then if it has to. */
  goTo({ branch, tick }: Moment, grow = false): void {
    const { branches, frame } = get();
    const line = branches.find(({ id }) => id === branch);
    if (!line) return;
    const until = grow ? tick : Math.min(tick, endOf(line, frame));
    set({ destination: null, bound: { branch, tick: until } });
    this.#lastSeek = this.#engine.seek(branch, tick, grow);
  }

  /** Moves the playhead by whole years, from where it is or is heading. */
  stepYears(years: number): void {
    const from = playhead(get());
    if (!from) return;
    this.goTo({ ...from, tick: Math.max(0, from.tick + years * DAYS_PER_YEAR) });
  }

  /** Goes to the latest day of the branch being watched. */
  goToLatest(): void {
    const from = playhead(get());
    // The page may not have heard of the newest days. The worker stops at the end.
    if (from) this.goTo({ ...from, tick: Number.MAX_SAFE_INTEGER });
  }

  /** Plays the whole of history again. */
  replay(): void {
    const from = playhead(get());
    if (!from) return;
    this.goTo({ ...from, tick: 0 });
    this.setPlaying(true);
  }

  /** Holds the playhead at a moment. Time stops until `endScrub`. */
  scrub(moment: Moment): void {
    const starting = get().scrub === null;
    set({ scrub: moment });
    if (starting) this.#applySpeed();
    this.#scrubFrame ??= requestAnimationFrame(() => {
      this.#scrubFrame = null;
      const { scrub } = get();
      if (scrub) this.goTo(scrub);
    });
  }

  endScrub(): void {
    const { scrub } = get();
    if (!scrub) return;
    if (this.#scrubFrame !== null) cancelAnimationFrame(this.#scrubFrame);
    this.#scrubFrame = null;
    this.goTo(scrub);
    set({ scrub: null });
    this.#applySpeed();
  }

  fork(): void {
    this.#engine.fork();
    notify('A new timeline starts here. The one you left is kept.');
  }

  renameBranch(branch: number, name: string): void {
    this.#engine.rename(branch, name.trim() || null);
  }

  removeBranch(branch: number): void {
    this.#engine.remove(branch);
  }

  setClimate(warmth: number, rainfall: number): void {
    const { frame } = get();
    if (frame) set({ frame: { ...frame, warmth, rainfall } });
    this.#engine.setClimate(warmth, rainfall);
  }

  toggleTools(): void {
    const toolsOpen = !get().toolsOpen;
    if (toolsOpen) {
      // The two share the bottom of the screen, and the map needs the rest.
      this.#timelineWasOpen = get().timelineOpen;
      set({ toolsOpen, timelineOpen: false });
    } else {
      set({ toolsOpen, timelineOpen: this.#timelineWasOpen || get().timelineOpen });
      this.pickTool(null);
    }
  }

  /** Takes a tool in hand. The next touch of the map uses it. */
  pickTool(deed: Deed | null): void {
    const tool = deed && toolFor(deed);
    if (tool) set({ tool: deed, toolRadius: tool.radius, toolStrength: tool.strength });
    else set({ tool: null });
    this.#showTool();
  }

  setTool(change: { toolRadius?: number; toolStrength?: number }): void {
    set(change);
    this.#showTool();
  }

  #showTool(): void {
    const { tool, toolRadius } = get();
    this.#view?.setBrush(
      tool && {
        radius: toolRadius,
        colour: BRUSH_COLOURS[tool] ?? 0xe8ecf1,
        paints: isBrush(tool),
        trail: tool === 'moisten' || tool === 'parch',
      },
    );
  }

  undo(): void {
    if (get().frame?.undo && !get().painting) this.#engine.undo();
  }

  #act(spot: Cell, share = 1): void {
    const { tool, toolRadius, toolStrength, frame } = get();
    if (!tool || !frame) return;
    if (!get().painting) this.#stroke += 1;
    this.#actedOn = frame.tick;
    const act: Act = {
      kind: tool,
      x: toStep('x', spot.x),
      y: toStep('y', spot.y),
      radius: toStep('radius', toolRadius),
      strength: toStep('strength', toolStrength * share),
    };
    this.#engine.act(act, this.#stroke);
  }

  /** Called on every frame that the brush is down. */
  #dab(spot: Cell): void {
    const now = performance.now();
    if (!get().painting) {
      this.#stroke += 1;
      this.#lastDab = null;
      set({ painting: true });
      this.#applySpeed();
    }
    const last = this.#lastDab;
    if (last && now - last.at < DAB_MS) return;
    this.#lastDab = { spot, at: now };
    // A quick stroke leaves no gaps behind.
    const length = last ? Math.hypot(spot.x - last.spot.x, spot.y - last.spot.y) : 0;
    // Slow frames have to make up for the ones that are missing.
    const share = DAB_SHARE * (last ? Math.min(4, (now - last.at) / DAB_MS) : 1);
    const steps = Math.min(8, Math.max(1, Math.round(length / (get().toolRadius * 0.4))));
    for (let i = 1; i <= steps; i++) {
      const along = (from: number, to: number) => from + ((to - from) * i) / steps;
      const from = last?.spot ?? spot;
      this.#act({ x: along(from.x, spot.x), y: along(from.y, spot.y) }, Math.min(1, share / steps));
    }
  }

  #endStroke(): void {
    if (!get().painting) return;
    set({ painting: false });
    this.#engine.settle();
    this.#applySpeed();
  }

  /** Draws land that has been changed, and keeps everything else in place. */
  #showLand(world: WorldData, frame: Frame): void {
    this.#newLand = null;
    set({ world });
    this.#view?.setWorld(world, frame, true);
    const { selection } = get();
    // Its water may take another way now.
    if (selection) void this.select(selection);
  }

  /** Shows what was done to the world again while its history is replayed. */
  #replayActs(frame: Frame, previous: Frame | null): void {
    if (!previous || previous.branch !== frame.branch || get().scrub || frame.heading !== null)
      return;
    const days = frame.tick - previous.tick;
    if (days <= 0 || days > REPLAY_DAYS) return;
    const changes = get().branches.find(({ id }) => id === frame.branch)?.changes ?? [];
    const recent = (change: Change) =>
      change.tick >= previous.tick && change.tick < frame.tick && change.tick !== this.#actedOn;
    for (const change of changes) {
      if (change.kind !== 'climate' && recent(change)) this.#view?.strike(change);
    }
  }

  async select(cell: Cell | null): Promise<void> {
    this.selectPerson(null);
    set({ realm: null });
    const { world } = get();
    if (!cell || !world) {
      set({ selection: null });
      this.#engine.watchPlace(null);
      this.#view?.mark(null);
      return;
    }
    set({ selection: { ...cell, route: null } });
    this.#engine.watchPlace(regionAt(world, cell));
    this.#view?.mark(cell);
    const index = cell.y * world.width + cell.x;
    if (world.biome[index] === 0) return;
    const route = await this.#engine.downstream(index).catch(() => null);
    const { selection } = get();
    // Another place may have been picked while waiting.
    if (selection?.x !== cell.x || selection.y !== cell.y || get().world !== world) return;
    set({ selection: { ...cell, route } });
    this.#view?.mark(cell, route);
  }

  /** Looks at a person. With `visit`, the map goes to them too. */
  selectPerson(id: number | null, visit = false): void {
    if (id === get().person) {
      if (id === null) return;
    } else {
      this.#watchedName = null;
      this.#engine.watch(id);
    }
    if (id === null) {
      set({ person: null, following: false });
      this.#view?.markPerson(null);
      return;
    }
    set({ person: id, selection: null, realm: null });
    this.#view?.mark(null);
    this.#view?.markPerson({ person: id, goal: null, places: [] });
    if (visit) {
      this.#view?.visit(id);
      this.setFollowing(true);
    } else {
      this.#view?.follow(get().following);
    }
  }

  /** Looks at a realm, with its borders on the map. */
  selectRealm(id: number | null): void {
    void this.select(null);
    set({ realm: id });
    if (id !== null) this.setLayer('realms');
  }

  /** Shows the map of languages, around where most people speak one. */
  visitLanguage({ spot }: Language): void {
    set({ dialog: null });
    this.setLayer('tongues');
    this.look(spot, 4);
  }

  /** Looks into the family of somebody, who may be long dead. */
  openFamily(id: number): void {
    if (id !== get().kinOf) {
      set({ kinOf: id, family: null, kinShown: false });
      this.#showKin();
      this.#engine.watchFamily(id);
    }
    set({ dialog: 'family' });
  }

  /** Lets their descendants stand out on the map, or forgets about them. */
  showKin(shown: boolean): void {
    if (shown) set({ kinShown: true, dialog: null });
    else {
      set({ kinShown: false, kinOf: null, family: null });
      this.#engine.watchFamily(null);
    }
    this.#showKin();
  }

  #showKin(): void {
    const { family, kinShown } = get();
    this.#view?.setKin(kinShown && family ? new Set([family.id, ...family.kin]) : null);
  }

  setFollowing(following: boolean): void {
    set({ following });
    this.#view?.follow(following);
  }

  /** Picks a grown-up at random and goes to see them. */
  meetSomeone(): void {
    const people = get().frame?.people;
    if (!people) return;
    const follower = ACTIVITIES.indexOf('follow');
    const grown: number[] = [];
    for (let i = 0; i < people.length; i += PERSON_FIELDS) {
      if (people[i + 3] !== follower) grown.push(people[i] ?? 0);
    }
    const id = grown[Math.floor(Math.random() * grown.length)];
    if (id !== undefined) this.selectPerson(id, true);
  }

  /** Goes to the settlement where most people live. */
  visitLargest(): void {
    const { frame, world } = get();
    if (!frame || !world) return;
    let best: { spot: Cell; people: number } | null = null;
    for (let i = 0; i < frame.sites.length; i += SITE_FIELDS) {
      const [, x = 0, y = 0, people = 0] = frame.sites.subarray(i, i + 4);
      const named = frame.sites[i + 8] === 1;
      if (named && people > (best?.people ?? 0)) {
        best = { spot: { x: Math.floor(x), y: Math.floor(y) }, people };
      }
    }
    if (best) this.visitPlace(best.spot);
  }

  /** Shows a spot and the country around it. */
  overlook([x, y]: Spot): void {
    this.#view?.camera?.moveTo(x, y, 2.6);
    this.#view?.camera?.keepInside();
  }

  /** Shows the harbour that most people live by, and the sea before it. */
  visitHarbour(): void {
    const { harbours } = get();
    let best = 0;
    for (let i = 0; i < harbours.length; i += HARBOUR_FIELDS) {
      if ((harbours[i + 4] ?? 0) > (harbours[best + 4] ?? 0)) best = i;
    }
    const [x, y, seawardX = 0, seawardY = 0] = harbours.subarray(best);
    if (x === undefined || y === undefined) return;
    this.look([x + 8 * seawardX, y + 8 * seawardY], 20);
  }

  /** Brings a spot into view, near enough to see the towns around it. */
  look([x, y]: Spot, scale?: number): void {
    const camera = this.#view?.camera;
    if (camera) camera.moveTo(x, y, scale ?? Math.min(Math.max(camera.scale, 5), 12));
  }

  /** Goes to a place and shows what is there. */
  visitPlace(spot: Cell): void {
    this.#view?.camera?.moveTo(spot.x, spot.y, 26);
    void this.select(spot);
  }

  /** Keeps the map's marks in step with the person being looked at. */
  #attend(frame: Frame, previous: Frame | null): void {
    const { citizen, people, tick, branch } = frame;
    const { person, following, branches } = get();
    if (person === null) return;
    if (previous && previous.branch !== branch) {
      // Ids are given out in order of birth, so after a split the same id can
      // belong to somebody else. Only those born before it live in both.
      if (this.#watchedBorn >= sharedUntil(branches, previous.branch, branch)) {
        if (this.#watchedName) notify(`${this.#watchedName} was never born in this timeline.`);
        this.selectPerson(null);
        return;
      }
    }
    if (citizen?.who.id === person) {
      this.#watchedName = citizen.who.name;
      this.#watchedBorn = tick - citizen.age * DAYS_PER_YEAR;
      this.#view?.markPerson({
        person,
        goal: isJourney(citizen.activity) ? citizen.goal : null,
        places: citizen.places.map((place) => place.spot),
      });
      this.#view?.follow(following);
    } else if (positionOf(people, person) === null) {
      const travelled = previous?.branch !== branch || previous.tick > tick || get().scrub !== null;
      if (this.#watchedName) {
        notify(
          travelled
            ? `${this.#watchedName} is not alive at this time.`
            : `${this.#watchedName} has died.`,
        );
      }
      this.selectPerson(null);
    }
  }

  zoom(factor: number): void {
    this.#view?.camera?.zoomBy(factor);
  }

  fit(): void {
    this.#view?.camera?.fit(coveredByPanels());
  }

  focusMap(): void {
    this.#host?.focus();
  }

  async save(): Promise<void> {
    const { world, frame } = get();
    const camera = this.#view?.camera;
    if (!world || !frame || !camera) return;
    try {
      const { bytes, timeline } = await this.#engine.snapshot();
      const picture = await this.#view?.capture();
      await this.saves.put({
        id: crypto.randomUUID(),
        savedAt: Date.now(),
        tick: get().frame?.tick ?? frame.tick,
        settings: world.settings,
        snapshot: bytes,
        timeline,
        camera: { x: camera.x, y: camera.y, scale: camera.scale },
        thumbnail: picture ? await (await shrink(picture, 480)).arrayBuffer() : null,
      });
      notify('World saved in this browser.');
    } catch {
      notify('The world could not be saved. This browser may be blocking storage.');
    }
  }

  /** Puts a saved world into a file, with everything that ever happened in it. */
  async downloadWorld(save: Save): Promise<void> {
    try {
      const { year } = dateFromTick(save.tick);
      download(await packWorld(save), `${fileName(save.settings.seed)}-year-${year}${ENDING}`);
    } catch {
      notify('The file could not be made.');
    }
  }

  async openFile(file: File): Promise<void> {
    try {
      const save = await readWorld(file);
      this.open(save.settings, save);
    } catch {
      notify('This file does not hold a world that can be opened.');
    }
  }

  /** Works out links to this day and to this world, and offers both. */
  async share(): Promise<void> {
    const { world, layer, branches, frame, destination } = get();
    const line = branches.find(({ id }) => id === frame?.branch);
    if (!world || !line) return;
    if (destination) {
      notify('The world is still on its way. Wait for it, or stop it here.');
      return;
    }
    const { settings } = world;
    try {
      const moment = await this.#engine.moment();
      const camera = this.#view?.camera;
      const look = camera ? { x: camera.x, y: camera.y, scale: camera.scale, layer } : null;
      const at = (link: string) => `${location.href.split('#')[0]}#${link}`;
      const link = toMomentLink(settings, moment, look);
      set({
        links: {
          moment: link && at(link),
          world: at(toLink(settings)),
          tick: moment.tick,
          changes: moment.changes.length,
          wait: workBy(line, moment.tick) / WORK_PER_SECOND,
        },
        dialog: 'share',
      });
    } catch {
      notify('The link could not be made.');
    }
  }

  async copy(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      notify('Link copied.');
    } catch {
      notify('The browser did not allow it. Select the link and copy it yourself.');
    }
  }

  /** Opens whatever a link leads to. Returns whether that is a moment in history. */
  follow(hash: string): boolean {
    const link = fromMomentLink(hash);
    if (!link) return false;
    const { settings, destination, look, damaged } = link;
    this.open(settings, null, link);
    if (look) this.setLayer(look.layer);
    if (damaged) notify('This link is damaged, so it only leads to the beginning of its world.');
    return destination !== null;
  }

  /** Settles for the day that has been reached on the way. */
  stopGrowing(): void {
    set({ destination: null });
    this.goToLatest();
  }

  async downloadPicture(): Promise<void> {
    const { world } = get();
    const picture = await this.#view?.capture();
    if (world && picture) download(picture, `${fileName(world.settings.seed)}.png`);
  }
}

/** The region that a cell lies in, numbered as the engine does. */
function regionAt(world: WorldData, { x, y }: Cell): number {
  return (
    Math.floor(y / REGION_CELLS) * Math.ceil(world.width / REGION_CELLS) +
    Math.floor(x / REGION_CELLS)
  );
}

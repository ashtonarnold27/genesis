import type {
  Act,
  Branch,
  Destination,
  Frame,
  FromWorker,
  LandPatch,
  SavedTimeline,
  Stage,
  Toll,
  ToWorker,
  WorldData,
  WorldSettings,
} from '@genesis/protocol';

export interface EngineEvents {
  onProgress(stage: Stage, fraction: number): void;
  onWorld(
    world: WorldData,
    frame: Frame,
    branches: Branch[],
    snapshotRejected: string | null,
  ): void;
  onBranches(branches: Branch[]): void;
  onLand(world: WorldData): void;
  onPatch(patch: LandPatch): void;
  onToll(act: Act, toll: Toll): void;
  onFrame(frame: Frame): void;
  onArrival(exact: boolean | null): void;
  onFailure(message: string): void;
}

/** The page's handle on the simulation worker. */
export class EngineClient {
  #worker: Worker;
  #requests = new Map<number, PromiseWithResolvers<FromWorker>>();
  #nextRequest = 1;

  constructor(readonly events: EngineEvents) {
    this.#worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.#worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.#receive(data);
    this.#worker.onerror = (event) =>
      events.onFailure(event.message || 'The simulation could not start');
  }

  destroy(): void {
    this.#worker.terminate();
  }

  generate(
    settings: WorldSettings,
    snapshot: Uint8Array<ArrayBuffer> | null = null,
    timeline: SavedTimeline | null = null,
    destination: Destination | null = null,
  ): void {
    this.#send({ type: 'generate', settings, snapshot, timeline, destination });
  }

  setSpeed(daysPerSecond: number): void {
    this.#send({ type: 'speed', daysPerSecond });
  }

  watch(id: number | null): void {
    this.#send({ type: 'watch', id });
  }

  watchFamily(id: number | null): void {
    this.#send({ type: 'watch-family', id });
  }

  watchPlace(region: number | null): void {
    this.#send({ type: 'watch-place', region });
  }

  setClimate(warmth: number, rainfall: number): void {
    this.#send({ type: 'climate', warmth, rainfall });
  }

  act(act: Act, stroke: number): void {
    this.#send({ type: 'act', act, stroke });
  }

  settle(): void {
    this.#send({ type: 'settle' });
  }

  undo(): void {
    this.#send({ type: 'undo' });
  }

  /** Returns the number that `Frame.seek` will have once this is under way. */
  seek(branch: number, tick: number, grow = false): number {
    const request = this.#nextRequest++;
    this.#send({ type: 'seek', request, branch, tick, grow });
    return request;
  }

  fork(): void {
    this.#send({ type: 'fork' });
  }

  rename(branch: number, name: string | null): void {
    this.#send({ type: 'rename', branch, name });
  }

  remove(branch: number): void {
    this.#send({ type: 'remove', branch });
  }

  async downstream(cell: number): Promise<Float32Array> {
    const reply = await this.#ask((request) => ({ type: 'downstream', request, cell }));
    return reply.type === 'downstream' ? reply.route : new Float32Array();
  }

  /** The day being shown, and all it takes to come back to it. */
  async moment(): Promise<Destination> {
    const reply = await this.#ask((request) => ({ type: 'moment', request }));
    if (reply.type !== 'moment') throw new Error('The day could not be read');
    return reply.moment;
  }

  async snapshot(): Promise<{ bytes: Uint8Array<ArrayBuffer>; timeline: SavedTimeline }> {
    const reply = await this.#ask((request) => ({ type: 'snapshot', request }));
    if (reply.type !== 'snapshot') throw new Error('The world could not be read');
    return { bytes: reply.bytes, timeline: reply.timeline };
  }

  #ask(build: (request: number) => ToWorker): Promise<FromWorker> {
    const request = this.#nextRequest++;
    const waiting = Promise.withResolvers<FromWorker>();
    this.#requests.set(request, waiting);
    this.#send(build(request));
    return waiting.promise;
  }

  #send(message: ToWorker): void {
    this.#worker.postMessage(message);
  }

  #receive(message: FromWorker): void {
    switch (message.type) {
      case 'progress':
        this.events.onProgress(message.stage, message.fraction);
        break;
      case 'world':
        this.events.onWorld(
          message.world,
          message.frame,
          message.branches,
          message.snapshotRejected,
        );
        break;
      case 'frame':
        this.events.onFrame(message.frame);
        break;
      case 'land':
        this.events.onLand(message.world);
        break;
      case 'patch':
        this.events.onPatch(message.patch);
        break;
      case 'toll':
        this.events.onToll(message.act, message.toll);
        break;
      case 'branches':
        this.events.onBranches(message.branches);
        break;
      case 'arrived':
        this.events.onArrival(message.exact);
        break;
      case 'failed':
        for (const waiting of this.#requests.values()) waiting.reject(new Error(message.message));
        this.#requests.clear();
        this.events.onFailure(message.message);
        break;
      default:
        this.#requests.get(message.request)?.resolve(message);
        this.#requests.delete(message.request);
    }
  }
}

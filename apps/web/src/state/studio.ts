import {
  type Citizen,
  DAYS_PER_YEAR,
  dateFromTick,
  type Frame,
  PERSON_FIELDS,
} from '@genesis/protocol';
import type { WorldView } from '@genesis/renderer';
import { gather } from '../book/gather';
import { toPages } from '../book/pages';
import { gather as compare } from '../compare/gather';
import { planFilm } from '../film/plan';
import { Recorder } from '../film/recorder';
import { download, fileName } from '../saves/download';
import { type Making, type Moment, notify, useStore } from './store';
import { dayFor, endOf, rivalOf } from './timeline';

const set = useStore.setState;
const get = useStore.getState;

/** What the studio needs from the session that it works for. */
export interface Stage {
  view(): WorldView | null;
  host(): HTMLElement | null;
  /** Whether clouds and water stand still for this person anyway. */
  still: boolean;
  pause(): void;
  goTo(moment: Moment, grow?: boolean): void;
  watch(person: number | null): void;
}

/**
 * Makes things that take a journey through history: films, books and
 * comparisons. Each travels from day to day, looks at what is there, and then
 * goes back to where the person was.
 */
export class Studio {
  /** Who waits for the day that was asked for last. */
  #arrived: ((frame: Frame) => void) | null = null;

  constructor(readonly stage: Stage) {}

  /** To be called when a day that was travelled to is on the map. */
  arrived(frame: Frame): void {
    this.#arrived?.(frame);
    this.#arrived = null;
  }

  /**
   * Makes a film of this timeline, from its first day to its last.
   *
   * The engine lives through it again, and every picture waits for its day. So
   * the film runs smoothly even where the simulation does not.
   */
  async film(): Promise<void> {
    const { world, frame, branches, making } = get();
    const view = this.stage.view();
    const host = this.stage.host();
    const line = branches.find(({ id }) => id === frame?.branch);
    if (!world || !frame || !view || !line || !host || making) return;
    const from: Moment = { branch: line.id, tick: frame.tick };
    const last = endOf(line, frame);
    if (last < DAYS_PER_YEAR) {
      notify('Let a year or more go by first.');
      return;
    }
    this.stage.pause();
    const { ticks, pace } = planFilm(0, last);
    const box = host.getBoundingClientRect();
    // Encoders want even numbers, and nobody needs more than this.
    const share = Math.min(1920, Math.max(1280, box.width)) / box.width;
    const even = (length: number) => 2 * Math.round((length * share) / 2);
    const picture = document.createElement('canvas');
    [picture.width, picture.height] = [even(box.width), even(box.height)];
    set({
      making: { what: 'film', done: 0 },
      selection: null,
      person: null,
      realm: null,
      following: false,
    });
    view.setOptions({ still: true });
    view.camera?.keepInside();
    let recorder: Recorder | null = null;
    try {
      recorder = await Recorder.open(picture.width, picture.height, pace);
      for (const [i, tick] of ticks.entries()) {
        const shown = await this.#arrive({ branch: line.id, tick });
        if (!get().making) return;
        view.paint(picture);
        caption(picture, world.settings.seed, shown);
        await recorder.add(picture);
        set({ making: { what: 'film', done: (i + 1) / ticks.length } });
      }
      const film = await recorder.finish();
      download(film, `${fileName(world.settings.seed)}.webm`);
      notify(`Film saved. It lasts ${Math.round(ticks.length / pace)} seconds.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'The film could not be made.');
    } finally {
      recorder?.cancel();
      set({ making: null });
      view.setOptions({ still: this.stage.still });
      this.stage.goTo(from);
    }
  }

  /**
   * Writes a book about this timeline. Like a film, it is made by travelling
   * through history, but it only stops once for each chapter.
   */
  async book(): Promise<void> {
    const { world, frame, branches } = get();
    const line = branches.find(({ id }) => id === frame?.branch);
    if (!world || !frame || !line) return;
    const last = endOf(line, frame);
    if (last < DAYS_PER_YEAR) {
      notify('Let a year or more go by first.');
      return;
    }
    await this.#travel('book', async (view, journey) => {
      const material = await gather({
        ...journey,
        world,
        view,
        last,
        arrive: (tick) => this.#arrive({ branch: line.id, tick }),
        meet: (id) => this.#lookInto(id),
      });
      if (!material) return;
      const name = `${fileName(world.settings.seed)}-history.html`;
      set({ book: { pages: toPages(material), name }, dialog: 'book' });
    });
  }

  /** Holds this timeline against another one, by default the one it left. */
  async compare(rival?: number): Promise<void> {
    const { world, frame, branches } = get();
    const line = branches.find(({ id }) => id === frame?.branch);
    if (!world || !frame || !line) return;
    const other =
      rival === undefined ? rivalOf(branches, line) : branches.find((b) => b.id === rival);
    if (!other || other === line) return;
    // The older one goes to the left.
    const pair = other.id < line.id ? ([other, line] as const) : ([line, other] as const);
    const tick = dayFor({ branches, frame }, line, other);
    await this.#travel('comparison', async (view, journey) => {
      const arrive = (moment: Moment) => this.#arrive(moment, true);
      const comparison = await compare({ ...journey, world, view, tick, pair, arrive });
      if (comparison) set({ comparison, dialog: 'compare' });
    });
  }

  /** Goes through history for some purpose, and puts everything back after. */
  async #travel(
    what: Making['what'],
    job: (
      view: WorldView,
      journey: { report: (done: number) => void; stopped: () => boolean },
    ) => Promise<void>,
  ): Promise<void> {
    const { frame, making, layer, clouds, night } = get();
    const view = this.stage.view();
    const camera = view?.camera;
    if (!frame || !view || !camera || making) return;
    const from: Moment = { branch: frame.branch, tick: frame.tick };
    this.stage.pause();
    const { x, y, scale } = camera;
    set({
      making: { what, done: 0 },
      dialog: null,
      ...{ selection: null, person: null, realm: null, following: false },
    });
    view.markPerson(null);
    view.setOptions({ still: true, clouds: false, night: false });
    try {
      await job(view, {
        report: (done) => get().making && set({ making: { what, done } }),
        stopped: () => get().making === null,
      });
    } catch {
      notify(`The ${what} could not be made.`);
    } finally {
      set({ making: null });
      this.stage.watch(null);
      view.setOptions({ still: this.stage.still, clouds, night });
      view.setLayer(layer);
      view.camera?.moveTo(x, y, scale);
      this.stage.goTo(from);
    }
  }

  downloadBook(): void {
    const { book } = get();
    if (book) download(new Blob([book.pages], { type: 'text/html' }), book.name);
  }

  /** Waits until the engine has told what is on somebody's mind. */
  async #lookInto(id: number): Promise<Citizen | null> {
    this.stage.watch(id);
    for (let tries = 0; tries < 60; tries++) {
      const citizen = get().frame?.citizen;
      if (citizen?.who.id === id) return citizen;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  }

  stop(): void {
    const { frame } = get();
    set({ making: null });
    // Whoever waits to arrive somewhere looks up now, and sees that it is over.
    if (frame) this.arrived(frame);
  }

  /** Travels to a day, and waits until it is on the map. */
  #arrive(moment: Moment, grow = false): Promise<Frame> {
    return new Promise((resolve) => {
      this.#arrived = resolve;
      this.stage.goTo(moment, grow);
    });
  }
}

/** Writes which world this is, and when, into the corner of a picture. */
function caption(picture: HTMLCanvasElement, seed: string, frame: Frame): void {
  const pen = picture.getContext('2d');
  if (!pen) return;
  const size = picture.height / 26;
  const left = size * 1.1;
  const bottom = picture.height - size * 1.2;
  const shade = pen.createLinearGradient(0, picture.height - size * 6, 0, picture.height);
  shade.addColorStop(0, 'rgb(4 7 10 / 0)');
  shade.addColorStop(1, 'rgb(4 7 10 / 0.72)');
  pen.fillStyle = shade;
  pen.fillRect(0, picture.height - size * 6, picture.width, size * 6);
  pen.textBaseline = 'alphabetic';
  pen.letterSpacing = '0px';
  pen.fillStyle = '#eef2f6';
  pen.font = `600 ${size * 1.25}px "Hanken Grotesk Variable", sans-serif`;
  pen.fillText(`Year ${dateFromTick(frame.tick).year}`, left, bottom - size * 1.05);
  pen.fillStyle = '#c3ccd7';
  pen.font = `400 ${size * 0.62}px "Hanken Grotesk Variable", sans-serif`;
  const people = frame.people.length / PERSON_FIELDS;
  pen.fillText(`${people.toLocaleString()} people in ${seed}`, left, bottom);
}

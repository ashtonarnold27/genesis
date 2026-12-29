import type { SavedTimeline, WorldSettings } from '@genesis/protocol';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';

/**
 * A saved world. Geography is not stored: it is rebuilt from the settings, so
 * a save holds only the weather, the people and their history.
 */
export interface Save {
  id: string;
  savedAt: number;
  tick: number;
  settings: WorldSettings;
  /** Simulation state and command log, in the engine's own format. */
  snapshot: Uint8Array<ArrayBuffer>;
  /** All branches of history. Missing in saves from before time travel. */
  timeline?: SavedTimeline;
  /** Null shows the whole map. */
  camera: { x: number; y: number; scale: number } | null;
  /**
   * An encoded picture. Safari cannot keep a `Blob` in the database of a private
   * window, so only saves from before that was known have one.
   */
  thumbnail: ArrayBuffer | Blob | null;
}

interface Schema extends DBSchema {
  saves: { key: string; value: Save; indexes: { savedAt: number } };
}

export class SaveStore {
  #db: Promise<IDBPDatabase<Schema>> | null = null;

  constructor(readonly name = 'genesis') {}

  #open(): Promise<IDBPDatabase<Schema>> {
    this.#db ??= openDB<Schema>(this.name, 1, {
      upgrade(db) {
        db.createObjectStore('saves', { keyPath: 'id' }).createIndex('savedAt', 'savedAt');
      },
    });
    return this.#db;
  }

  async put(save: Save): Promise<void> {
    await (await this.#open()).put('saves', save);
  }

  /** Newest first. */
  async list(): Promise<Save[]> {
    return (await (await this.#open()).getAllFromIndex('saves', 'savedAt')).reverse();
  }

  async remove(id: string): Promise<void> {
    await (await this.#open()).delete('saves', id);
  }
}

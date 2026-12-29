import { type Block, toWebM } from './webm';

const CODECS = [
  ['vp09.00.41.08', 'V_VP9'],
  ['vp8', 'V_VP8'],
] as const;
/** Pictures between those that stand alone. */
const KEY_EVERY = 45;
/** Pictures that may wait to be encoded before more are drawn. */
const QUEUE = 4;

export const canFilm = () => typeof VideoEncoder !== 'undefined';

/**
 * Turns drawn pictures into a video file.
 *
 * Every picture is given its time by hand, instead of recording the screen as
 * it goes. The film is smooth however long each one took to make.
 */
export class Recorder {
  #blocks: Block[] = [];
  #count = 0;
  #failure: Error | null = null;

  private constructor(
    readonly width: number,
    readonly height: number,
    readonly pace: number,
    readonly codec: 'V_VP8' | 'V_VP9',
    readonly encoder: VideoEncoder,
  ) {}

  static async open(width: number, height: number, pace: number): Promise<Recorder> {
    for (const [codec, name] of CODECS) {
      const config = { codec, width, height, bitrate: 10_000_000, framerate: pace };
      const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({
        supported: false,
      }));
      if (!supported) continue;
      let recorder: Recorder | null = null;
      const encoder = new VideoEncoder({
        output: (chunk) => {
          if (recorder) recorder.#keep(chunk);
        },
        error: (error) => {
          if (recorder) recorder.#failure = error;
        },
      });
      encoder.configure(config);
      recorder = new Recorder(width, height, pace, name, encoder);
      return recorder;
    }
    throw new Error('This browser cannot make films.');
  }

  #keep(chunk: EncodedVideoChunk): void {
    const bytes = new Uint8Array(chunk.byteLength);
    chunk.copyTo(bytes);
    this.#blocks.push({
      time: Math.round(chunk.timestamp / 1000),
      key: chunk.type === 'key',
      bytes,
    });
  }

  async add(picture: HTMLCanvasElement): Promise<void> {
    if (this.#failure) throw this.#failure;
    const length = 1_000_000 / this.pace;
    const frame = new VideoFrame(picture, {
      timestamp: Math.round(this.#count * length),
      duration: Math.round(length),
    });
    this.encoder.encode(frame, { keyFrame: this.#count % KEY_EVERY === 0 });
    frame.close();
    this.#count += 1;
    while (this.encoder.encodeQueueSize > QUEUE && this.encoder.state === 'configured') {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async finish(): Promise<Blob> {
    await this.encoder.flush();
    if (this.#failure) throw this.#failure;
    this.encoder.close();
    const { codec, width, height } = this;
    const duration = (this.#count * 1000) / this.pace;
    return new Blob([toWebM({ codec, width, height, duration }, this.#blocks)], {
      type: 'video/webm',
    });
  }

  cancel(): void {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}

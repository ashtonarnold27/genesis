/** Writes a video track into a WebM file: nested elements, each with its size. */

export interface Block {
  /** Milliseconds from the start. */
  time: number;
  /** Whether the picture stands on its own, so that a player can jump to it. */
  key: boolean;
  bytes: Uint8Array;
}

export interface Track {
  codec: 'V_VP8' | 'V_VP9';
  width: number;
  height: number;
  /** Milliseconds. */
  duration: number;
}

type Content = Uint8Array | Element[];
type Element = [id: number, content: Content];

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** A whole number, always in eight bytes, so that sizes never depend on it. */
function whole(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(Math.round(value)));
  return bytes;
}

function real(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return bytes;
}

function idBytes(id: number): number[] {
  const bytes: number[] = [];
  for (let rest = id; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);
  return bytes;
}

/** Sizes take eight bytes too. The leading one says how many there are. */
const SIZE_BYTES = 8;

function sizeOf([id, content]: Element): number {
  return idBytes(id).length + SIZE_BYTES + contentSize(content);
}

const contentSize = (content: Content): number =>
  content instanceof Uint8Array
    ? content.length
    : content.reduce((sum, element) => sum + sizeOf(element), 0);

function write(elements: Element[], into: Uint8Array, start: number): number {
  let at = start;
  for (const [id, content] of elements) {
    into.set(idBytes(id), at);
    at += idBytes(id).length;
    into.set(whole(contentSize(content)), at);
    into[at] = 0x01;
    at += SIZE_BYTES;
    if (content instanceof Uint8Array) {
      into.set(content, at);
      at += content.length;
    } else {
      at = write(content, into, at);
    }
  }
  return at;
}

function simpleBlock({ time, key, bytes }: Block, clusterTime: number): Element {
  const content = new Uint8Array(4 + bytes.length);
  content[0] = 0x81; // the first track
  new DataView(content.buffer).setInt16(1, time - clusterTime);
  content[3] = key ? 0x80 : 0;
  content.set(bytes, 4);
  return [0xa3, content];
}

/** Puts the pictures of a film into one file. The first has to stand alone. */
export function toWebM(
  { codec, width, height, duration }: Track,
  blocks: Block[],
): Uint8Array<ArrayBuffer> {
  // A cluster begins with each picture that stands alone.
  const clusters: { time: number; blocks: Block[] }[] = [];
  for (const block of blocks) {
    if (block.key || clusters.length === 0) clusters.push({ time: block.time, blocks: [] });
    clusters.at(-1)?.blocks.push(block);
  }
  const film = clusters.map(
    ({ time, blocks }): Element => [
      0x1f43b675,
      [[0xe7, whole(time)], ...blocks.map((block) => simpleBlock(block, time))],
    ],
  );
  const info: Element = [
    0x1549a966,
    [
      [0x2ad7b1, whole(1_000_000)], // one step of time is a millisecond
      [0x4489, real(duration)],
      [0x4d80, text('Genesis')],
      [0x5741, text('Genesis')],
    ],
  ];
  const tracks: Element = [
    0x1654ae6b,
    [
      [
        0xae,
        [
          [0xd7, whole(1)],
          [0x73c5, whole(1)],
          [0x83, whole(1)], // video
          [0x9c, whole(0)],
          [0x86, text(codec)],
          [
            0xe0,
            [
              [0xb0, whole(width)],
              [0xba, whole(height)],
            ],
          ],
        ],
      ],
    ],
  ];
  // Where each cluster is, so that a player can jump. Its own size is needed
  // to know that, and does not depend on the numbers in it.
  const cuesFor = (positions: number[]): Element => [
    0x1c53bb6b,
    clusters.map(
      ({ time }, i): Element => [
        0xbb,
        [
          [0xb3, whole(time)],
          [
            0xb7,
            [
              [0xf7, whole(1)],
              [0xf1, whole(positions[i] ?? 0)],
            ],
          ],
        ],
      ],
    ),
  ];
  let position = sizeOf(info) + sizeOf(tracks) + sizeOf(cuesFor([]));
  const positions = film.map((cluster) => {
    const at = position;
    position += sizeOf(cluster);
    return at;
  });
  const file: Element[] = [
    [
      0x1a45dfa3,
      [
        [0x4286, whole(1)],
        [0x42f7, whole(1)],
        [0x42f2, whole(4)],
        [0x42f3, whole(8)],
        [0x4282, text('webm')],
        [0x4287, whole(4)],
        [0x4285, whole(2)],
      ],
    ],
    [0x18538067, [info, tracks, cuesFor(positions), ...film]],
  ];
  const bytes = new Uint8Array(contentSize(file));
  write(file, bytes, 0);
  return bytes;
}

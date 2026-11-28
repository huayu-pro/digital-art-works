export const RING_CONTROL_WORDS = 4;
export const RING_CONTROL_BYTES = RING_CONTROL_WORDS * 4;
export const RING_WRITE_INDEX = 0;
export const RING_READ_INDEX = 1;

function nextPowerOfTwo(value: number): number {
  let capacity = 1;
  while (capacity < value) capacity *= 2;
  return capacity;
}

/**
 * Zero-allocation single-producer/single-consumer byte ring.
 *
 * Layout: four Int32 control words followed by a power-of-two byte payload.
 * Index publication uses Atomics.load/store; the payload views are allocated
 * once in the constructor and never sliced/recreated in write/read.
 */
export class SpscRingBuffer {
  private readonly control: Int32Array;
  private readonly controlView: Int32Array;
  private readonly payload: Uint8Array;
  public readonly capacity: number;

  public constructor(buffer: SharedArrayBuffer) {
    if (buffer.byteLength <= RING_CONTROL_BYTES) {
      throw new RangeError("SPSC ring must contain control block and payload");
    }
    const rawCapacity = buffer.byteLength - RING_CONTROL_BYTES;
    const capacity = nextPowerOfTwo(rawCapacity);
    if (capacity !== rawCapacity) {
      throw new RangeError("SPSC ring payload must be a power of two bytes");
    }
    this.capacity = capacity;
    this.controlView = new Int32Array(buffer, 0, RING_CONTROL_WORDS);
    this.control = this.controlView;
    this.payload = new Uint8Array(buffer, RING_CONTROL_BYTES, capacity);
  }

  public static allocate(payloadCapacity: number): SpscRingBuffer {
    if (
      !Number.isInteger(payloadCapacity) ||
      payloadCapacity <= 0 ||
      (payloadCapacity & (payloadCapacity - 1)) !== 0
    ) {
      throw new RangeError("payload capacity must be a positive power of two");
    }
    return new SpscRingBuffer(new SharedArrayBuffer(RING_CONTROL_BYTES + payloadCapacity));
  }

  public get writeIndex(): number {
    return Atomics.load(this.control, RING_WRITE_INDEX) >>> 0;
  }

  public get readIndex(): number {
    return Atomics.load(this.control, RING_READ_INDEX) >>> 0;
  }

  public availableToWrite(): number {
    const write = Atomics.load(this.control, RING_WRITE_INDEX) >>> 0;
    const read = Atomics.load(this.control, RING_READ_INDEX) >>> 0;
    return this.capacity - ((write - read) >>> 0);
  }

  public availableToRead(): number {
    const write = Atomics.load(this.control, RING_WRITE_INDEX) >>> 0;
    const read = Atomics.load(this.control, RING_READ_INDEX) >>> 0;
    return (write - read) >>> 0;
  }

  /** Write an initial segment; returns the number of bytes accepted. */
  public write(source: Uint8Array): number {
    const write = Atomics.load(this.control, RING_WRITE_INDEX) >>> 0;
    const read = Atomics.load(this.control, RING_READ_INDEX) >>> 0;
    const free = this.capacity - ((write - read) >>> 0);
    const count = source.length < free ? source.length : free;
    if (count === 0) return 0;

    const start = write & (this.capacity - 1);
    const first = Math.min(count, this.capacity - start);
    for (let i = 0; i < first; i += 1) {
      this.payload[start + i] = source[i] ?? 0;
    }
    for (let i = first; i < count; i += 1) {
      this.payload[i - first] = source[i] ?? 0;
    }
    Atomics.store(this.control, RING_WRITE_INDEX, (write + count) | 0);
    Atomics.notify(this.control, RING_WRITE_INDEX, 1);
    return count;
  }

  /** Copy a segment into destination; returns the number of bytes read. */
  public read(destination: Uint8Array): number {
    const write = Atomics.load(this.control, RING_WRITE_INDEX) >>> 0;
    const read = Atomics.load(this.control, RING_READ_INDEX) >>> 0;
    const available = (write - read) >>> 0;
    const count = destination.length < available ? destination.length : available;
    if (count === 0) return 0;

    const start = read & (this.capacity - 1);
    const first = Math.min(count, this.capacity - start);
    for (let i = 0; i < first; i += 1) {
      destination[i] = this.payload[start + i] ?? 0;
    }
    for (let i = first; i < count; i += 1) {
      destination[i] = this.payload[i - first] ?? 0;
    }
    Atomics.store(this.control, RING_READ_INDEX, (read + count) | 0);
    Atomics.notify(this.control, RING_READ_INDEX, 1);
    return count;
  }

  public static controlBuffer(buffer: SharedArrayBuffer): Int32Array {
    return new Int32Array(buffer, 0, RING_CONTROL_WORDS);
  }
}
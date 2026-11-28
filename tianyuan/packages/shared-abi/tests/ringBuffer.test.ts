import { describe, expect, it } from "vitest";
import { RING_CONTROL_BYTES, SpscRingBuffer } from "../src/index";

function bytes(values: readonly number[]): Uint8Array {
  return Uint8Array.from(values);
}

describe("lock-free SPSC shared-memory ring", () => {
  it("reports the documented control/payload layout", () => {
    const ring = SpscRingBuffer.allocate(32);
    expect(ring.capacity).toBe(32);
    expect(RING_CONTROL_BYTES).toBe(16);
    expect(ring.availableToRead()).toBe(0);
    expect(ring.availableToWrite()).toBe(32);
  });

  it("writes, reads, wraps and preserves order", () => {
    const ring = SpscRingBuffer.allocate(16);
    const output = new Uint8Array(16);
    expect(ring.write(bytes([0, 1, 2, 3, 4, 5]))).toBe(6);
    expect(ring.availableToRead()).toBe(6);
    expect(ring.read(output)).toBe(6);
    expect([...output.slice(0, 6)]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ring.write(bytes([6, 7, 8, 9, 10, 11, 12, 13]))).toBe(8);
    expect(ring.availableToWrite()).toBe(8);
    expect(ring.write(bytes([14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]))).toBe(8);
    expect(ring.write(bytes([25]))).toBe(0);
    expect(ring.read(output)).toBe(16);
    expect([...output]).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]);
    expect(ring.availableToRead()).toBe(0);
    expect(ring.read(output)).toBe(0);
  });

  it("never overwrites unread data and rejects partial-index allocation", () => {
    const ring = SpscRingBuffer.allocate(8);
    expect(ring.write(bytes([1, 2, 3, 4, 5, 6, 7, 8]))).toBe(8);
    expect(ring.write(bytes([9]))).toBe(0);
    expect(ring.availableToRead()).toBe(8);
    expect(() => SpscRingBuffer.allocate(3)).toThrow();
    expect(() => new SpscRingBuffer(new SharedArrayBuffer(RING_CONTROL_BYTES + 6))).toThrow();
  });

  it("accepts multiple writes and partial destination reads", () => {
    const ring = SpscRingBuffer.allocate(8);
    expect(ring.write(bytes([1, 2, 3]))).toBe(3);
    expect(ring.write(bytes([4, 5]))).toBe(2);
    const small = new Uint8Array(3);
    expect(ring.read(small)).toBe(3);
    expect([...small]).toEqual([1, 2, 3]);
    expect(ring.read(small)).toBe(2);
    expect([...small.slice(0, 2)]).toEqual([4, 5]);
  });

  it("works across a SharedArrayBuffer with independent facades", () => {
    const buffer = new SharedArrayBuffer(RING_CONTROL_BYTES + 8);
    const producer = new SpscRingBuffer(buffer);
    const consumer = new SpscRingBuffer(buffer);
    expect(producer.write(bytes([42, 43, 44]))).toBe(3);
    expect(consumer.availableToRead()).toBe(3);
    const output = new Uint8Array(3);
    expect(consumer.read(output)).toBe(3);
    expect([...output]).toEqual([42, 43, 44]);
    expect(producer.availableToWrite()).toBe(8);
  });
});
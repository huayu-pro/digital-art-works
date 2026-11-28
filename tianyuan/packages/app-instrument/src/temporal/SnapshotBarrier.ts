import {
  SNAPSHOT_SECTIONS,
  buildSnapshot,
  makeSection,
  type SnapshotHeader,
  type SnapshotSection,
  type UniverseSnapshotV2,
} from "./UniverseSnapshot.ts";

/**
 * Round 15 — `SnapshotBarrier`.
 *
 * Every capture of the universe — a physical keyframe, a Polyglot V2 export,
 * a Ship-Gate check — goes through the same barrier, so all of them observe
 * *one* consistent frame.
 *
 * The sequence is fixed:
 *
 *   1. remember the user's pause state and freeze the simulation;
 *   2. wait for the in-flight render, the pending measurements and the
 *      export readbacks to finish;
 *   3. record the frame index and the cycle, then capture the VM RAM;
 *   4. issue the GPU state copies;
 *   5. compute the per-section hashes and the total physical hash;
 *   6. write the snapshot, release the freeze and restore the pause state.
 *
 * Any failure aborts: a half-written snapshot is never published.
 */

export type SectionBytes = Uint8Array | Promise<Uint8Array>;

export interface SnapshotCollector {
  /** The VM's full state bytes (RAM + registers + PC + cycles). */
  readonly vm: () => SectionBytes;
  /** Quantized cells, wear map and damage log. */
  readonly world?: () => SectionBytes;
  /** MPM + TDSE state. */
  readonly continuum?: () => SectionBytes;
  /** NCA state. */
  readonly nca?: () => SectionBytes;
  /** FDTD pressure field, walls and voices. */
  readonly acoustic?: () => SectionBytes;
  /** The Qi ink field. */
  readonly qi?: () => SectionBytes;
  /** Camera, realm, five-strata state and the polarity transition. */
  readonly view?: () => SectionBytes;
  /** The deterministic input log for this frame. */
  readonly input?: () => SectionBytes;
  /** Cosmic clock, seed and export timestamp (excluded from the physical hash). */
  readonly metadata?: () => SectionBytes;
}

export interface SnapshotRestorer {
  readonly vm: (bytes: Uint8Array) => void | Promise<void>;
  readonly world?: (bytes: Uint8Array) => void | Promise<void>;
  readonly continuum?: (bytes: Uint8Array) => void | Promise<void>;
  readonly nca?: (bytes: Uint8Array) => void | Promise<void>;
  readonly acoustic?: (bytes: Uint8Array) => void | Promise<void>;
  readonly qi?: (bytes: Uint8Array) => void | Promise<void>;
  readonly view?: (bytes: Uint8Array) => void | Promise<void>;
  readonly input?: (bytes: Uint8Array) => void | Promise<void>;
}

export interface BarrierFreeze {
  /** Freeze the simulation; returns a token that releases it. */
  readonly freeze: () => () => void;
  /** Wait for the in-flight GPU work and readbacks. */
  readonly drain?: () => Promise<void>;
}

export interface SnapshotCaptureResult {
  readonly snapshot: UniverseSnapshotV2;
  readonly elapsedMs: number;
}

export class SnapshotBarrier {
  private busy: Promise<unknown> | null = null;
  private frozen = false;

  public get isFrozen(): boolean {
    return this.frozen;
  }

  /** Serialise the barrier: only one capture or restore runs at a time. */
  private async serialise<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.busy;
    let done = (): void => {};
    const gate = new Promise<void>((resolve) => {
      done = resolve;
    });
    this.busy = gate;
    if (previous !== null) await previous;
    try {
      return await fn();
    } finally {
      done();
      if (this.busy === gate) this.busy = null;
    }
  }

  /**
   * Capture one consistent frame of the universe.
   *
   * The barrier never leaves the simulation frozen: if any collector throws,
   * the freeze is released and the error is re-thrown.
   */
  public capture(
    collector: SnapshotCollector,
    header: SnapshotHeader,
    freeze: BarrierFreeze,
  ): Promise<SnapshotCaptureResult> {
    return this.serialise(async () => {
      const started = performance.now();
      const release = freeze.freeze();
      this.frozen = true;
      try {
        if (freeze.drain !== undefined) await freeze.drain();
        const sections: SnapshotSection[] = [];
        sections.push(makeSection(SNAPSHOT_SECTIONS.vm, await collector.vm()));
        if (collector.world !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.world, await collector.world()));
        }
        if (collector.continuum !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.continuum, await collector.continuum()));
        }
        if (collector.nca !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.nca, await collector.nca()));
        }
        if (collector.acoustic !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.acoustic, await collector.acoustic()));
        }
        if (collector.qi !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.qi, await collector.qi()));
        }
        if (collector.view !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.view, await collector.view()));
        }
        if (collector.input !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.input, await collector.input()));
        }
        if (collector.metadata !== undefined) {
          sections.push(makeSection(SNAPSHOT_SECTIONS.metadata, await collector.metadata()));
        }
        const snapshot = buildSnapshot(header, sections);
        return { snapshot, elapsedMs: performance.now() - started };
      } finally {
        this.frozen = false;
        release();
      }
    });
  }

  /** Restore a snapshot. The VM is restored first, then the physics. */
  public restore(snapshot: UniverseSnapshotV2, restorer: SnapshotRestorer): Promise<void> {
    return this.serialise(async () => {
      const byName = new Map(snapshot.sections.map((s) => [s.name, s.bytes]));
      const vm = byName.get(SNAPSHOT_SECTIONS.vm);
      if (vm === undefined) throw new Error("Snapshot has no VM section");
      await restorer.vm(vm);
      if (restorer.world !== undefined) {
        const bytes = byName.get(SNAPSHOT_SECTIONS.world);
        if (bytes !== undefined) await restorer.world(bytes);
      }
      if (restorer.continuum !== undefined) {
        const bytes = byName.get(SNAPSHOT_SECTIONS.continuum);
        if (bytes !== undefined) await restorer.continuum(bytes);
      }
      if (restorer.nca !== undefined) {
        const bytes = byName.get(SNAPSHOT_SECTIONS.nca);
        if (bytes !== undefined) await restorer.nca(bytes);
      }
      if (restorer.acoustic !== undefined) {
        const bytes = byName.get(SNAPSHOT_SECTIONS.acoustic);
        if (bytes !== undefined) await restorer.acoustic(bytes);
      }
      if (restorer.qi !== undefined) {
        const bytes = byName.get(SNAPSHOT_SECTIONS.qi);
        if (bytes !== undefined) await restorer.qi(bytes);
      }
      if (restorer.view !== undefined) {
        const bytes = byName.get(SNAPSHOT_SECTIONS.view);
        if (bytes !== undefined) await restorer.view(bytes);
      }
      if (restorer.input !== undefined) {
        const bytes = byName.get(SNAPSHOT_SECTIONS.input);
        if (bytes !== undefined) await restorer.input(bytes);
      }
    });
  }
}

export interface AudioWorkletProcessorMessagePort {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

export declare class AudioWorkletProcessorBase {
  readonly port: AudioWorkletProcessorMessagePort;
  constructor(options?: unknown);
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

export interface WorkletGlobalScopeLike {
  AudioWorkletProcessor?: typeof AudioWorkletProcessorBase;
  registerProcessor?: (
    name: string,
    processorCtor: new (options?: unknown) => AudioWorkletProcessorBase,
  ) => void;
  sampleRate?: number;
}

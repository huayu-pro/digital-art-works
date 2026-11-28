export interface SqlStorageCursorLike<T = Record<string, unknown>> {
  toArray(): T[];
}

export interface SqlStorageLike {
  exec<T = Record<string, unknown>>(
    query: string,
    ...bindings: unknown[]
  ): SqlStorageCursorLike<T>;
}

export interface DurableObjectStorageLike {
  readonly sql: SqlStorageLike;
  transactionSync?<R>(fn: () => R): R;
}

export interface DurableObjectStateLike {
  readonly storage: DurableObjectStorageLike;
  acceptWebSocket?(ws: WebSocket): void;
  getWebSockets?(): WebSocket[];
}

export interface DurableObjectStubLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

export interface AssetFetcherLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface EdgeWorkerEnv {
  readonly TIANYUAN_SHARD: DurableObjectNamespaceLike;
  readonly ASSETS?: AssetFetcherLike;
}

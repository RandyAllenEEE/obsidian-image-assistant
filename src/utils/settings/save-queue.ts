/** One writer per plugin. A batch includes all edits made before its snapshot. */
function batch() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject, restores: [] as Array<() => void> };
}

export class SaveQueue<T> {
  private revision = 0;
  private saved = 0;
  private retried = -1;
  private active?: ReturnType<typeof batch>;
  private pending?: ReturnType<typeof batch>;
  private timer?: ReturnType<typeof setTimeout>;
  private failure?: Error;
  private closed = false;
  private readonly lifetime = new AbortController();
  get signal(): AbortSignal { return this.lifetime.signal; }
  private retryReported = false;

  constructor(
    private readonly snapshot: () => T,
    private readonly persist: (snapshot: T) => Promise<void>,
    private readonly report?: (retry: boolean, restored?: boolean) => void,
    private readonly clone: (value: T) => T = (value) => JSON.parse(JSON.stringify(value)) as T
  ) {}

  isClosed(): boolean {
    return this.closed;
  }

  hasPendingChanges(): boolean {
    return this.revision !== this.saved;
  }

  request(delay = 0, restore?: () => void): Promise<void> {
    if (this.closed) return Promise.reject(new SaveError());
    this.revision++;
    const next = this.pending ?? (this.pending = batch());
    if (restore) next.restores.push(restore);
    this.cancelTimer();
    if (delay > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.start();
      }, delay);
    } else {
      this.start();
    }
    return next.promise;
  }

  flush(): Promise<void> {
    this.cancelTimer();
    if (!this.hasPendingChanges()) return Promise.resolve();
    if (!this.pending && !this.active) {
      if (this.retried === this.revision) return Promise.reject(this.failure);
      this.retried = this.revision;
      this.pending = batch();
    }
    const last = this.pending ?? this.active;
    this.start();
    if (!last) return Promise.resolve();
    const target = this.revision;
    return last.promise.catch((error) => {
      // A close can arrive while the first attempt is still writing.
      if (this.revision === target && (this.retried !== target || this.active)) return this.flush();
      throw error;
    });
  }

  stop(): Promise<void> {
    this.closed = true;
    this.lifetime.abort();
    return this.flush();
  }

  private cancelTimer() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private start() {
    if (this.active || !this.pending || this.timer !== undefined) return;
    this.active = this.pending;
    this.pending = undefined;
    void this.run(this.active, this.revision);
  }

  private async run(current: ReturnType<typeof batch>, revision: number) {
    try {
      await this.persist(this.clone(this.snapshot()));
      this.saved = revision;
      this.failure = undefined;
      this.retryReported = false;
      current.resolve();
    } catch {
      // Restore explicit edits before the next snapshot. Promise catch handlers run too late.
      let rollbackFailed = false;
      for (const restore of current.restores.reverse()) {
        try { restore(); } catch { rollbackFailed = true; }
      }
      if (rollbackFailed) {
        // We cannot safely persist a partial rollback. Settle every waiter and
        // suppress automatic flushes of this revision until another explicit edit.
        this.cancelTimer();
        this.retried = this.revision;
        this.failure = new SaveError();
        current.reject(this.failure);
        this.pending?.reject(this.failure);
        this.pending = undefined;
        this.report?.(true);
        return;
      }
      // Never forward a raw filesystem exception containing paths or private input.
      const retry = this.retried === revision;
      const notify = !this.failure || (retry && !this.retryReported);
      if (retry) this.retryReported = true;
      this.failure = new SaveError();
      current.reject(this.failure);
      if (notify || current.restores.length) this.report?.(retry, current.restores.length > 0);
    } finally {
      this.active = undefined;
      this.start();
    }
  }
}

/** Also restore on a synchronous validation failure or a closed writer. */
export async function commitSettings(
  save: (restore: () => void) => Promise<void>,
  rollback: () => void
): Promise<void> {
  let pending = true;
  const restore = () => {
    if (!pending) return;
    pending = false;
    rollback();
  };
  try {
    await save(restore);
  } catch (error) {
    restore();
    throw error;
  }
}

export class SaveError extends Error {
  constructor() {
    super("Settings could not be saved");
  }
}

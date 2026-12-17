/** One writer per plugin. A batch includes all edits made before its snapshot. */
function batch() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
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

  constructor(
    private readonly snapshot: () => T,
    private readonly persist: (snapshot: T) => Promise<void>,
    private readonly report?: (retry: boolean) => void,
    private readonly clone: (value: T) => T = value => JSON.parse(JSON.stringify(value)) as T
  ) {}

  hasPendingChanges(): boolean {
    return this.revision !== this.saved;
  }

  request(delay = 0): Promise<void> {
    if (this.closed) return Promise.reject(new Error("Settings writer closed"));
    this.revision++;
    const next = this.pending ?? (this.pending = batch());
    this.cancelTimer();
    if (delay > 0) {
      this.timer = setTimeout(() => { this.timer = undefined; this.start(); }, delay);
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
    return last!.promise;
  }

  stop(): Promise<void> {
    this.closed = true;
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
      current.resolve();
    } catch {
      // Never forward a raw filesystem exception containing paths or private input.
      const retry = this.retried === revision;
      const notify = !this.failure || retry;
      this.failure = new SaveError();
      current.reject(this.failure);
      if (notify) this.report?.(retry);
    } finally {
      this.active = undefined;
      this.start();
    }
  }
}

export class SaveError extends Error {
  constructor() { super("Settings could not be saved"); }
}

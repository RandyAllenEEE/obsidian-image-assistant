import { expect, test } from "vitest";
import type { Plugin, Tasks } from "obsidian";
import { watchExit } from "../../src/utils/settings/lifecycle";
import { SaveQueue } from "../../src/utils/settings/save-queue";

function gate() {
    let open!: () => void;
    const wait = new Promise<void>((resolve) => {
        open = resolve;
    });
    return { open, wait };
}

test("quit waits only for unsaved settings and skips an idle queue", async () => {
    let quit!: (tasks: Pick<Tasks, "addPromise">) => void;
    const workspace = {
        on(event: string, handler: typeof quit) {
            expect(event).toBe("quit");
            quit = handler;
        }
    };
    const owner = { app: { workspace }, registerEvent() {} } as unknown as Plugin;
    const writes: Promise<unknown>[] = [];
    const tasks = { addPromise: (promise: Promise<unknown>) => writes.push(promise) };
    const disk = gate();
    let started = false;
    const queue = new SaveQueue(
        () => ({}),
        () => {
            started = true;
            return disk.wait;
        }
    );
    watchExit(owner, queue);

    quit(tasks);
    expect(writes).toHaveLength(0);

    const edit = queue.request(500);
    quit(tasks);
    expect(started).toBe(true);
    expect(writes).toHaveLength(1);
    disk.open();
    await Promise.all([edit, ...writes]);

    quit(tasks);
    expect(writes).toHaveLength(1);
});

test("keeps stable snapshots and resolves edits only after the corresponding write", async () => {
    const state = { group: { a: 0, b: 0 } };
    const first = gate();
    const last = gate();
    const writes: number[][] = [];
    let busy = 0,
        peak = 0,
        done = false;
    const queue = new SaveQueue(
        () => state,
        async (snapshot) => {
            busy++;
            peak = Math.max(peak, busy);
            await (writes.length ? last : first).wait;
            writes.push([snapshot.group.a, snapshot.group.b]);
            busy--;
        }
    );
    const start = queue.request();
    const jobs = [];
    for (let i = 1; i <= 100; i++) {
        state.group.a = i;
        jobs.push(queue.request());
        state.group.b = -i;
        jobs.push(queue.request());
    }
    const end = Promise.all(jobs).then(() => {
        done = true;
    });
    const flushes = [queue.flush(), queue.flush()];
    expect(queue.hasPendingChanges()).toBe(true);
    first.open();
    await start;
    expect(done).toBe(false);
    expect(writes).toEqual([[0, 0]]);
    last.open();
    await Promise.all([...flushes, end]);
    expect(peak).toBe(1);
    expect(writes).toEqual([
        [0, 0],
        [100, -100]
    ]);
    expect(queue.hasPendingChanges()).toBe(false);
});

test("debounce belongs to the plugin, flush cancels the timer and awaits the shared batch", async () => {
    const disk = gate();
    let calls = 0,
        early = false;
    const queue = new SaveQueue(
        () => ({ value: 1 }),
        async () => {
            calls++;
            await disk.wait;
        }
    );
    const one = queue.request(150).then(() => {
        early = true;
    });
    const two = queue.request(150);
    await Promise.resolve();
    expect(calls).toBe(0);
    const close = queue.flush();
    expect(calls).toBe(1);
    expect(early).toBe(false);
    disk.open();
    await Promise.all([one, two, close, queue.flush()]);
    expect(calls).toBe(1);
});

test("a failed version stays dirty, has one close retry and recovers with the next edit", async () => {
    const state = { a: 1, b: 0 };
    const saved: (typeof state)[] = [];
    const failures: boolean[] = [];
    const queue = new SaveQueue(
        () => state,
        async (data) => {
            saved.push(data);
            if (saved.length <= 2) throw Error("simulated");
        },
        (retry) => failures.push(retry)
    );
    await expect(queue.request()).rejects.toThrow();
    expect(queue.hasPendingChanges()).toBe(true);
    await Promise.all([queue.flush(), queue.flush()].map((p) => expect(p).rejects.toThrow()));
    await expect(queue.flush()).rejects.toThrow();
    expect(saved.length).toBe(2);
    expect(failures).toEqual([false, true]);
    state.b = 2;
    await queue.request();
    expect(saved[2]).toEqual({ a: 1, b: 2 });
    expect(queue.hasPendingChanges()).toBe(false);
});

test("new writes waiting behind a failed batch still drain and shutdown rejects late edits", async () => {
    const disk = gate();
    let calls = 0;
    const queue = new SaveQueue(
        () => ({}),
        async () => {
            if (++calls === 1) {
                await disk.wait;
                throw Error("first");
            }
        }
    );
    const first = queue.request();
    const second = queue.request(150);
    const closing = queue.stop();
    disk.open();
    await expect(first).rejects.toThrow();
    await Promise.all([second, closing]);
    await expect(queue.request()).rejects.toThrow();
    expect(calls).toBe(2);
});

test("a close during a failing write shares exactly one recovery attempt", async () => {
    const disk = gate();
    let attempts = 0;
    const queue = new SaveQueue(
        () => ({ enabled: true }),
        async () => {
            if (++attempts === 1) {
                await disk.wait;
                throw Error("offline");
            }
        }
    );
    const edit = queue.request();
    const closing = Promise.all([queue.flush(), queue.stop()]);
    disk.open();
    await expect(edit).rejects.toThrow();
    await closing;
    expect(attempts).toBe(2);
    expect(queue.hasPendingChanges()).toBe(false);
});

test("an explicit rollback precedes the next snapshot and preserves unrelated edits", async () => {
  const state = { list: ["A", "B"], show: false };
  const writes: (typeof state)[] = [];
  const disk = gate();
  const queue = new SaveQueue(() => state, async data => {
    writes.push(data);
    if (writes.length === 1) {
      await disk.wait;
      throw Error("offline");
    }
  });
  const original = state.list;
  const changed = state.list.slice(1);
  state.list = changed;
  const first = queue.request(0, () => {
    if (state.list === changed) state.list = original;
  });
  state.show = true;
  const second = queue.request();
  disk.open();
  await expect(first).rejects.toThrow();
  await second;
  expect(writes[1]).toEqual({ list: ["A", "B"], show: true });
  expect(queue.hasPendingChanges()).toBe(false);
});

test("a failed submission cannot overwrite a newer value for the same field", async () => {
  const state = { value: 2 };
  const disk = gate();
  const queue = new SaveQueue(() => state, async data => {
    if (data.value === 2) { await disk.wait; throw Error("offline"); }
  });
  const first = queue.request(0, () => {
    if (state.value === 2) state.value = 1;
  });
  state.value = 3;
  const second = queue.request();
  disk.open();
  await expect(first).rejects.toThrow();
  await second;
  expect(state.value).toBe(3);
});

test('a throwing rollback rejects both waiters and cannot flush partial state', async () => {
  const disk = gate();
  let attempts = 0;
  const queue = new SaveQueue(() => 1, async () => {
    attempts++;
    await disk.wait;
    throw Error('offline');
  });
  const first = queue.request(0, () => { throw Error('private'); });
  const next = queue.request();
  const closing = queue.stop();
  disk.open();
  const results = await Promise.allSettled([first, next, closing]);
  expect(results.map(r => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
  expect(attempts).toBe(1);
});

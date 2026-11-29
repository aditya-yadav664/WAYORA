// A consumer can cancel independently. The underlying read stops when all consumers leave.
export const diagnostics = {};
export function measure(name, value) {
  if (import.meta.env?.DEV) {
    const d = (diagnostics[name] ??= { count: 0, total: 0 });
    d.count++;
    d.total += value;
  }
}
export function sharedReads() {
  const pending = new Map();
  return function read(key, signal, start) {
    signal?.throwIfAborted();
    let task = pending.get(key);
    if (!task) {
      const c = new AbortController();
      task = { c, users: 0 };
      pending.set(key, task);
      const current = task;
      task.promise = Promise.resolve()
        .then(() => start(c.signal))
        .finally(() => {
          if (pending.get(key) === current) pending.delete(key);
        });
    } else measure("reads reused", 1);
    task.users++;
    return new Promise((resolve, reject) => {
      let done = false;
      function finish(fn, arg) {
        if (done) return;
        done = true;
        signal?.removeEventListener("abort", abort);
        task.users--;
        fn(arg);
      }
      function abort() {
        finish(reject, signal.reason);
        if (!task.users) {
          task.c.abort();
          if (pending.get(key) === task) pending.delete(key);
        }
      }
      signal?.addEventListener("abort", abort, { once: true });
      task.promise.then(
        (v) => finish(resolve, v),
        (e) => finish(reject, e),
      );
    });
  };
}
let quotaPauseUntil = 0;
export async function fetchJson(url, signal, body) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    if (Date.now() < quotaPauseUntil)
      throw Error("Geoapify usage limit reached. Please retry later.");
    const res = await fetch(url, {
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
      signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
    });
    if (res.ok) return res.json();
    if (res.status === 429) quotaPauseUntil = Date.now() + 30000;
    if (attempt >= 2 || ![502, 503, 504].includes(res.status))
      throw Error("Geoapify request failed (" + res.status + "). Try again.");
    await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
  }
}

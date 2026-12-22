// Each open editor owns a random recovery ID. Never take over an ID read
// from disk: another window may still be editing that copy.
const idleMs = 600, maxWaitMs = 3500;

export function autosave({ write, update, committed, failed }) {
  const editors = new Map();
  const pending = new Set();
  let enabled;

  function pause(slot) {
    clearTimeout(slot.timer);
    clearTimeout(slot.deadline);
    slot.timer = slot.deadline = null;
  }

  function paint(slot) {
    if (editors.get(slot.kind) === slot) update(slot.kind);
  }

  function schedule(slot) {
    if (enabled !== true) return;
    clearTimeout(slot.timer);
    slot.timer = setTimeout(() => flushOne(slot), idleMs);
    slot.deadline ??= setTimeout(() => flushOne(slot), maxWaitMs);
  }

  async function persist(slot, leaving) {
    // Changes during an in-flight write replace the queued input, never
    // the acknowledged one. Only the newest response may mark it saved.
    while (enabled && pending.has(slot)) {
      pause(slot);
      const { id, kind, data, name, revision } = slot;
      slot.error = null;
      paint(slot);
      try {
        const saved = await write({ id, kind, data, name, revision }, leaving);
        if (saved.id !== id || saved.revision !== revision) throw new Error("Invalid save receipt");
        if (slot.revision === revision) {
          pending.delete(slot);
          slot.data = null;
          slot.savedAt = saved.savedAt;
        }
        committed(saved);
      } catch (error) {
        if (slot.revision !== revision) continue;
        // A lost response may have committed the previous revision.
        slot.revision++;
        slot.error = error;
        failed(slot);
        return false;
      } finally {
        paint(slot);
      }
    }
    return !pending.has(slot);
  }

  function flushOne(slot, leaving = false) {
    if (enabled !== true || !pending.has(slot)) return Promise.resolve(!pending.has(slot));
    slot.writing ??= persist(slot, leaving).finally(() => {
      slot.writing = null;
    });
    return slot.writing;
  }

  return {
    edit(kind, name, data) {
      if (enabled === false || !data) return;
      let slot = editors.get(kind);
      if (!slot) {
        slot = { id: crypto.randomUUID(), kind, revision: 0 };
        editors.set(kind, slot);
      }
      Object.assign(slot, { data, name, revision: slot.revision + 1, error: null });
      pending.add(slot);
      schedule(slot);
      paint(slot);
    },
    // Rotate only after a confirmed replacement. Pending writes retain their
    // captured input independently of the new editor and may still be retried.
    separate(kind) {
      const slot = editors.get(kind);
      editors.delete(kind);
      if (slot) flushOne(slot);
      update(kind);
    },
    configure(value) {
      if (value === enabled) return;
      enabled = value;
      if (!enabled) {
        for (const slot of pending) pause(slot);
        pending.clear();
        editors.clear();
      } else {
        for (const slot of pending) schedule(slot);
      }
      update();
    },
    async flush(leaving = false) {
      if (enabled === false) return true;
      const saved = await Promise.all([...pending].map((slot) => flushOne(slot, leaving)));
      return saved.every(Boolean) && pending.size === 0;
    },
    get enabled() { return enabled; },
    get errors() { return [...pending].filter((slot) => slot.error); },
    get dirty() { return pending.size > 0; },
    current: (kind) => editors.get(kind),
    forget(id) {
      for (const [kind, slot] of editors) {
        if (slot.id === id && !pending.has(slot)) {
          editors.delete(kind);
          update(kind);
        }
      }
    },
    state(kind) {
      if (enabled === false) return "off";
      const slot = editors.get(kind);
      if (!slot) return "idle";
      if (slot.error) return "error";
      return pending.has(slot) ? "pending" : "saved";
    },
  };
}

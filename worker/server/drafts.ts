// Workbench-only, private local copies. Never replay a ticket, a checked
// preview or a model action. Each editor must validate restored inputs anew.
import { object, type Row } from "./rpc.ts";
import { IS_WIN, join, Mutex, STATE_HOME } from "./util.ts";

const manual = join(STATE_HOME, "drafts");
const recovery = join(STATE_HOME, "recovery");
const writes = new Mutex();
const stale = "恢复副本已更新，请刷新列表后重试。";
const disabled = "自动保存已关闭，请先在设置中开启。";
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const kinds = ["design", "compare", "paper"];
const recoveryKinds = [...kinds, "quick", "math"];
const revisionNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const missing = "草稿不存在或已损坏，请刷新列表。";
const invalid = "草稿格式无效，请检查输入。";
const inaccessible = "无法访问本机草稿，请检查目录权限和可用空间。";
export const draftBytes = 8 * 1024 * 1024;
export const draftTooLarge = "每份本机草稿不能超过 8 MiB。";
export class DraftError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const only = (a: Row, keys: string[]) =>
  Object.keys(a).every((key) => keys.includes(key));
const isRow = (value: unknown) => object(value) === value;

// An unfinished table or empty title can be saved before it passes analysis.
function validData(kind: unknown, value: unknown) {
  if (!isRow(value)) return false;
  const a = object(value);
  const fields = (strings: string[], extras: string[] = []) =>
    only(a, [...strings, ...extras]) &&
    strings.every((key) => typeof a[key] === "string");
  if (kind === "quick") return fields(["goal"]);
  if (kind === "math") {
    return fields(["question", "mode", "parallel", "model", "pack"]);
  }
  if (kind === "design") {
    return fields(["goal", "hypothesis", "rounds", "budget"], [
      "sources",
      "inputs",
      "table",
    ]) &&
      ["0", "1", "2", "3"].includes(String(a.rounds)) &&
      Array.isArray(a.sources) && a.sources.every(isRow) &&
      Array.isArray(a.inputs) && a.inputs.every(isRow) &&
      (a.table === undefined || isRow(a.table));
  }
  if (kind === "compare") {
    return fields(["csv", "metric", "unit", "direction", "kind"]) &&
      ["sample", "sample-edited", "file", "edited"].includes(String(a.kind)) &&
      ["minimize", "maximize"].includes(String(a.direction));
  }
  if (kind === "paper") {
    const keys = ["source", "language", "goal", "draft", "venue"];
    if (a.language !== "en" && a.language !== "zh-CN") return false;
    switch (a.source) {
      case "demo":
        return fields(keys);
      case "run":
        return fields([...keys, "runId", "head"]);
      case "table":
        return fields(keys, ["table"]) && isRow(a.table);
      case "evidence":
        return fields(keys, ["evidence", "archiveSha256"]) &&
          isRow(a.evidence) &&
          (a.archiveSha256 === undefined ||
            (typeof a.archiveSha256 === "string" &&
              /^[a-f0-9]{64}$/.test(a.archiveSha256)));
    }
  }
  return false;
}

function validName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 200 && !!name.trim() &&
    !/\p{Cc}/u.test(name) &&
    Array.from(name).length <= 100;
}

function privatePath(info: Deno.FileInfo, folder = false) {
  if (
    (folder ? !info.isDirectory : !info.isFile) ||
    (!IS_WIN &&
      ((info.mode! & 0o077) !== 0 || info.uid !== Deno.uid() ||
        (!folder && info.nlink !== 1)))
  ) {
    throw new DraftError(inaccessible);
  }
}

// JSON Lines keeps the index with its data, but listing 30 copies only reads
// their first lines, never all the attached datasets or manuscript bodies.
function readCopy(directory: string, id: string, full: boolean) {
  if (!uuid.test(id)) throw new DraftError(missing);
  const path = join(directory, id + ".jsonl");
  privatePath(Deno.lstatSync(path));
  using file = Deno.openSync(path);
  const info = file.statSync();
  privatePath(info);
  if (info.size > draftBytes) throw new DraftError(missing);
  const bytes = new Uint8Array(Math.min(info.size, full ? draftBytes : 1024));
  let offset = 0;
  while (offset < bytes.length) {
    const size = file.readSync(bytes.subarray(offset));
    if (!size) throw new DraftError(missing);
    offset += size;
  }
  const end = bytes.indexOf(10);
  if (end < 0) throw new DraftError(missing);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const meta = object(JSON.parse(decoder.decode(bytes.subarray(0, end))));
  const { name, savedAt, kind, revision } = meta;
  const automatic = directory === recovery;
  if (
    meta.id !== id || typeof kind !== "string" ||
    !(automatic ? recoveryKinds : kinds).includes(kind) ||
    (automatic && !revisionNumber(revision)) ||
    !validName(name) || typeof savedAt !== "number" ||
    !Number.isSafeInteger(savedAt)
  ) {
    throw new DraftError(missing);
  }
  const header = {
    id,
    kind,
    name,
    savedAt,
    ...(automatic && revisionNumber(revision) ? { revision } : {}),
  };
  if (!full) return header;
  const data = JSON.parse(decoder.decode(bytes.subarray(end + 1)));
  if (!validData(kind, data)) throw new DraftError(missing);
  return { ...header, data };
}

function ids(directory: string) {
  return Array.from(Deno.readDirSync(directory))
    .filter((item) => item.isFile && item.name.endsWith(".jsonl"))
    .map((item) => item.name.slice(0, -6)).filter((id) => uuid.test(id));
}

function existsPrivate(path: string) {
  try {
    privatePath(Deno.lstatSync(path));
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

// A private, empty marker persists opt-out. Creating or removing one file
// commits the preference atomically, without touching any saved copies.
function enabled(next?: boolean) {
  const off = join(recovery, ".disabled");
  const current = !existsPrivate(off);
  if (next === undefined || next === current) return current;
  if (next) Deno.removeSync(off);
  else Deno.writeTextFileSync(off, "", { createNew: true, mode: 0o600 });
  return next;
}

async function save(directory: string, a: Row) {
  const { kind, name, data, revision } = a;
  const automatic = directory === recovery;
  const id = automatic ? a.id : crypto.randomUUID();
  if (!validName(name)) throw new DraftError("草稿名称需为 1 至 100 个字符。");
  if (
    typeof id !== "string" || !uuid.test(id) || typeof kind !== "string" ||
    !(automatic ? recoveryKinds : kinds).includes(kind) ||
    (automatic && !revisionNumber(revision)) ||
    !only(a, [
      "kind",
      "name",
      "data",
      ...(automatic ? ["id", "revision"] : ["confirm"]),
    ]) ||
    !validData(kind, data)
  ) throw new DraftError(invalid);
  if (automatic && !enabled()) throw new DraftError(disabled, 403);
  const target = join(directory, id + ".jsonl");
  if (existsPrivate(target)) {
    if (!automatic) throw new DraftError(inaccessible);
    const current = readCopy(directory, id, false);
    if (
      current.kind !== kind || !revisionNumber(revision) ||
      current.revision === undefined || revision <= current.revision
    ) {
      throw new DraftError(stale, 409);
    }
  } else if (ids(directory).length >= 30) {
    throw new DraftError(
      automatic
        ? "已有 30 份恢复副本，请先删除不需要的副本。"
        : "已有 30 份本机草稿，请先手动删除不需要的草稿。",
    );
  }
  const header = {
    id,
    kind,
    name: name.trim(),
    savedAt: Date.now(),
    ...(automatic ? { revision } : {}),
  };
  const bytes = new TextEncoder().encode(
    JSON.stringify(header) + "\n" + JSON.stringify(data),
  );
  if (bytes.length > draftBytes) throw new DraftError(draftTooLarge);
  const pending = Deno.makeTempFileSync({ dir: directory, prefix: ".saving-" });
  try {
    {
      using file = await Deno.open(pending, { write: true });
      let offset = 0;
      while (offset < bytes.length) {
        const written = await file.write(bytes.subarray(offset));
        if (!written) throw new DraftError(inaccessible);
        offset += written;
      }
      await file.sync();
    }
    Deno.renameSync(pending, target);
  } catch (error) {
    Deno.removeSync(pending);
    throw error;
  }
  return header;
}

// Serialize preference changes, version checks and writes across windows
// and processes. Readers see either the previous complete copy or the new one.
async function mutate(directory: string, op: string, a: Row) {
  const path = join(directory, ".lock");
  existsPrivate(path);
  using lock = Deno.openSync(path, {
    create: true,
    read: true,
    write: true,
    mode: 0o600,
  });
  privatePath(lock.statSync());
  await lock.lock(true);
  if (
    op === "recovery-settings" && typeof a.enabled === "boolean" &&
    only(a, ["enabled", "confirm"])
  ) {
    return { enabled: enabled(a.enabled) };
  }
  if (op.endsWith("-save")) return await save(directory, a);
  const { id, revision } = a;
  if (op.endsWith("-delete") && typeof id === "string" && uuid.test(id)) {
    if (directory === recovery) {
      if (
        !only(a, ["id", "revision", "confirm"]) || !revisionNumber(revision)
      ) throw new DraftError(invalid);
      if (readCopy(directory, id, false).revision !== revision) {
        throw new DraftError(stale, 409);
      }
    } else if (!only(a, ["id", "confirm"])) throw new DraftError(invalid);
    const file = join(directory, id + ".jsonl");
    privatePath(Deno.lstatSync(file));
    Deno.removeSync(file);
    return { deleted: true };
  }
  throw new DraftError(invalid);
}

export async function draftOperation(op: string, a: Row) {
  const automatic = op.startsWith("recovery-");
  const directory = automatic ? recovery : manual;
  const list = op.endsWith("-list") && only(a, []);
  try {
    if (op.endsWith("-save") || op === "recovery-settings") {
      Deno.mkdirSync(directory, { recursive: true, mode: 0o700 });
    }
    privatePath(Deno.lstatSync(directory), true);
    if (list) {
      const drafts = ids(directory).flatMap((id) => {
        // An unreadable copy must not prevent recovery of the others.
        try {
          return [readCopy(directory, id, false)];
        } catch {
          return [];
        }
      });
      return {
        ...(automatic ? { enabled: enabled() } : {}),
        drafts: drafts.sort((a, b) => b.savedAt - a.savedAt),
      };
    }
    if (op.endsWith("-read")) {
      if (!only(a, ["id"]) || typeof a.id !== "string" || !uuid.test(a.id)) {
        throw new DraftError(invalid);
      }
      return readCopy(directory, a.id, true);
    }
    if (op.endsWith("-list")) throw new DraftError(invalid);
    return await writes.run(() => mutate(directory, op, a));
  } catch (error) {
    if (error instanceof DraftError) throw error;
    if (error instanceof Deno.errors.NotFound && list) {
      return { ...(automatic ? { enabled: true } : {}), drafts: [] };
    }
    // Don't return paths, raw JSON fragments or filesystem errors to clients.
    throw new DraftError(
      op.endsWith("-read") || error instanceof Deno.errors.NotFound
        ? missing
        : inaccessible,
    );
  }
}

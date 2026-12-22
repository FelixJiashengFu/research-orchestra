// Workbench-only, explicit local copies. Never replay a ticket, a checked
// preview or a model action. Each editor must validate restored inputs anew.
import { object, type Row } from "./rpc.ts";
import { IS_WIN, join, Mutex, STATE_HOME } from "./util.ts";

const directory = join(STATE_HOME, "drafts");
const saves = new Mutex();
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const kinds = ["design", "compare", "paper"];
const missing = "草稿不存在或已损坏，请刷新列表。";
const invalid = "草稿格式无效，请检查输入。";
const inaccessible = "无法访问本机草稿，请检查目录权限和可用空间。";
export const draftBytes = 8 * 1024 * 1024;
export const draftTooLarge = "每份本机草稿不能超过 8 MiB。";
export class DraftError extends Error {}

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
function readCopy(id: string, full: boolean) {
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
  const { name, savedAt, kind } = meta;
  if (
    meta.id !== id || typeof kind !== "string" || !kinds.includes(kind) ||
    !validName(name) || typeof savedAt !== "number" ||
    !Number.isSafeInteger(savedAt)
  ) {
    throw new DraftError(missing);
  }
  const header = { id, kind, name, savedAt };
  if (!full) return header;
  const data = JSON.parse(decoder.decode(bytes.subarray(end + 1)));
  if (!validData(kind, data)) throw new DraftError(missing);
  return { ...header, data };
}

function ids() {
  return Array.from(Deno.readDirSync(directory))
    .filter((item) => item.isFile && item.name.endsWith(".jsonl"))
    .map((item) => item.name.slice(0, -6)).filter((id) => uuid.test(id));
}

async function save(a: Row) {
  const { kind, name, data } = a;
  if (!validName(name)) throw new DraftError("草稿名称需为 1 至 100 个字符。");
  if (!only(a, ["kind", "name", "data", "confirm"]) || !validData(kind, data)) {
    throw new DraftError(invalid);
  }
  // Independent Mac and browser processes can share this directory.
  const path = join(directory, ".lock");
  try {
    privatePath(Deno.lstatSync(path));
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  using lock = Deno.openSync(path, {
    create: true,
    read: true,
    write: true,
    mode: 0o600,
  });
  privatePath(lock.statSync());
  await lock.lock(true);
  const existing = ids();
  if (existing.length >= 30) {
    throw new DraftError("已有 30 份本机草稿，请先手动删除不需要的草稿。");
  }
  const id = crypto.randomUUID();
  const target = join(directory, id + ".jsonl");
  try {
    Deno.lstatSync(target);
    throw new DraftError(inaccessible);
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  const header = { id, kind, name: name.trim(), savedAt: Date.now() };
  const bytes = new TextEncoder().encode(
    JSON.stringify(header) + "\n" + JSON.stringify(data),
  );
  if (bytes.length > draftBytes) throw new DraftError(draftTooLarge);
  const pending = Deno.makeTempFileSync({ dir: directory, prefix: ".saving-" });
  try {
    await Deno.writeFile(pending, bytes, { create: false });
    Deno.renameSync(pending, target);
  } catch (error) {
    Deno.removeSync(pending);
    throw error;
  }
  return header;
}

export async function draftOperation(op: string, a: Row) {
  try {
    if (op === "draft-save") {
      Deno.mkdirSync(directory, { recursive: true, mode: 0o700 });
    }
    privatePath(Deno.lstatSync(directory), true);
    if (op === "draft-save") return await saves.run(() => save(a));
    if (op === "draft-list" && only(a, [])) {
      const drafts = ids().flatMap((id) => {
        // An unreadable copy must not prevent recovery of the others.
        try {
          return [readCopy(id, false)];
        } catch {
          return [];
        }
      });
      return { drafts: drafts.sort((a, b) => b.savedAt - a.savedAt) };
    }
    const { id } = a;
    if (typeof id !== "string" || !uuid.test(id)) throw new DraftError(invalid);
    if (op === "draft-read" && only(a, ["id"])) return readCopy(id, true);
    if (op === "draft-delete" && only(a, ["id", "confirm"])) {
      const path = join(directory, id + ".jsonl");
      privatePath(Deno.lstatSync(path));
      Deno.removeSync(path);
      return { deleted: true };
    }
    throw new DraftError(invalid);
  } catch (error) {
    if (error instanceof DraftError) throw error;
    if (
      error instanceof Deno.errors.NotFound && op === "draft-list" &&
      only(a, [])
    ) {
      return { drafts: [] };
    }
    // Don't return paths, raw JSON fragments or filesystem errors to clients.
    throw new DraftError(
      op === "draft-read" || error instanceof Deno.errors.NotFound
        ? missing
        : inaccessible,
    );
  }
}

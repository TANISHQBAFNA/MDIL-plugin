// Writing a shared folder: one command at a time, and whole files only.
import { renameSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

/** Write beside the target, then rename, so a reader sees the old file or the new one, never half of one. */
export function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

// ponytail: one lock per folder on one machine; two Macs writing a synced folder at the same moment are not covered
/** SQLite's file lock: the system frees it when a process dies, so a crash leaves nothing stale. */
export async function withLock(file, fn, waitMs = 120_000) {
  const { DatabaseSync } = await import('node:sqlite'); // here, so reads never load it
  const db = new DatabaseSync(file);
  try {
    for (const end = Date.now() + waitMs; ;) {
      try { db.exec('BEGIN EXCLUSIVE'); break; } catch (e) {
        if (e.errcode !== 5 || Date.now() > end) throw new Error(`could not lock ${file}: ${e.message}. If another mdil command is writing this folder, try again when it has finished.`);
        await sleep(50); // async, so a caller in this same process can finish
      }
    }
    return await fn();
  } finally { db.close(); }
}

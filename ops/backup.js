// ── ops/backup.js ──────────────────────────────────────────────────────────
//  Snapshot ./data/*.json into ./backups/<timestamp>/ with retention, and restore.
//  CLI:  node ops/backup.js            (take a backup now)
//        node ops/backup.js list
//        node ops/backup.js restore <folder-name>
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

export function backupNow({ dataDir = "./data", backupDir = "./backups", keep = 14 } = {}) {
  if (!fs.existsSync(dataDir)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(backupDir, stamp);
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  for (const f of fs.readdirSync(dataDir).filter(f => f.endsWith(".json"))) {
    fs.copyFileSync(path.join(dataDir, f), path.join(dest, f));
  }
  const all = listBackups(backupDir);
  for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(backupDir, old), { recursive: true, force: true });
  return dest;
}

export function listBackups(backupDir = "./backups") {
  if (!fs.existsSync(backupDir)) return [];
  return fs.readdirSync(backupDir).filter(d => fs.statSync(path.join(backupDir, d)).isDirectory()).sort();
}

/** Restore a snapshot. Current data is first saved to <backupDir>/pre-restore-<ts>. */
export function restore(name, { dataDir = "./data", backupDir = "./backups" } = {}) {
  const src = path.join(backupDir, name);
  if (!name || name.includes("..") || !fs.existsSync(src)) throw new Error(`Backup not found: ${name}`);
  backupNow({ dataDir, backupDir: path.join(backupDir, "_pre-restore"), keep: 5 });
  fs.mkdirSync(dataDir, { recursive: true });
  for (const f of fs.readdirSync(src).filter(f => f.endsWith(".json"))) {
    JSON.parse(fs.readFileSync(path.join(src, f), "utf-8")); // refuse corrupt snapshots
    fs.copyFileSync(path.join(src, f), path.join(dataDir, f));
  }
  return src;
}

export function scheduleBackups(everyMs = 6 * 3600_000) {
  backupNow();
  const t = setInterval(() => { try { backupNow(); } catch (e) { console.error("backup failed", e.message); } }, everyMs);
  t.unref?.();
  return t;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "list") console.log(listBackups().join("\n") || "(none)");
  else if (cmd === "restore") console.log("Restored from", restore(arg));
  else console.log("Backup written to", backupNow());
}

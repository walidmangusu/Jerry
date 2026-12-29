// Consistent SQLite backup:  node scripts/backup-db.js            → backups/jerry-<ts>.db
//                            node scripts/backup-db.js restore <file>   (stop the server first)
import Database from "better-sqlite3"; import fs from "fs"; import path from "path";
const DB = "./data/jerry.db", DIR = "./backups", KEEP = 14;
const [cmd, file] = process.argv.slice(2);
fs.mkdirSync(DIR, { recursive: true });
if (cmd === "restore") {
  if (!file || !fs.existsSync(file)) { console.error("usage: restore <backup file>"); process.exit(1); }
  const t = new Database(file, { readonly: true }); const ok = t.pragma("integrity_check", { simple: true }); t.close();
  if (ok !== "ok") { console.error("Backup failed integrity_check — refusing to restore"); process.exit(1); }
  if (fs.existsSync(DB)) fs.copyFileSync(DB, `${DIR}/pre-restore-${Date.now()}.db`);
  for (const ext of ["-wal", "-shm"]) fs.rmSync(DB + ext, { force: true });
  fs.copyFileSync(file, DB); console.log("Restored", file);
} else {
  const dest = path.join(DIR, `jerry-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
  const db = new Database(DB, { readonly: true }); await db.backup(dest); db.close(); console.log("Backup written:", dest);
  const all = fs.readdirSync(DIR).filter(f => /^jerry-.*\.db$/.test(f)).sort();
  for (const old of all.slice(0, -KEEP)) fs.rmSync(path.join(DIR, old));
}

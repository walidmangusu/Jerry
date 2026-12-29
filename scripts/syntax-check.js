// Fails on any JS syntax error (CI lint step).
import { execFileSync } from "child_process"; import fs from "fs"; import path from "path";
const skip = new Set(["node_modules", ".git", "data", "backups", "releases"]);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => skip.has(e.name) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".js") ? [path.join(d, e.name)] : []);
let bad = 0;
for (const f of walk(".")) { try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); } catch (e) { bad++; console.error("✖", f, "\n", e.stderr?.toString()); } }
console.log(bad ? `${bad} file(s) failed` : "✔ syntax OK"); process.exit(bad ? 1 : 0);

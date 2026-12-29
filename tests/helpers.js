import fs from "fs"; import os from "os"; import path from "path";
export function sandbox() { const d = fs.mkdtempSync(path.join(os.tmpdir(), "jerry-test-")); process.chdir(d); return d; }

// ── index.js ───────────────────────────────────────────────────────────────
import "dotenv/config";
import { startTelegramBot } from "./telegram.js";

console.log("⚡ Jerry Contract Interactor starting...\n");
startTelegramBot();

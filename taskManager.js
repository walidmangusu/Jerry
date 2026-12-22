// ── taskManager.js ─────────────────────────────────────────────────────────
//
//  Task Manager for Jerry Bot
//  Handles: scheduled tasks, trigger types, task list, stop all
//
//  Trigger types:
//    • instant  — fire immediately when triggered
//    • time     — fire at a specific time/date
//    • block    — fire at a specific block number
//    • mempool  — fire when tx detected in mempool
//
// ──────────────────────────────────────────────────────────────────────────

import fs       from "fs";
import { ethers } from "ethers";

const FILE = "./data/tasks.json";
if (!fs.existsSync("./data")) fs.mkdirSync("./data", { recursive: true });

// ── Active timers in memory ────────────────────────────────────────────────
const activeTimers = new Map(); // taskId → timer ref

// ── Store ──────────────────────────────────────────────────────────────────
function load() {
  try { if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, "utf-8")); }
  catch {}
  return {};
}

function save(data) { fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); }

function getStore() { return load(); }

// ── Task ID ────────────────────────────────────────────────────────────────
function makeId() { return Math.random().toString(36).slice(2, 9).toUpperCase(); }

// ── Trigger type labels ────────────────────────────────────────────────────
export const TRIGGER_TYPES = {
  instant: { label: "⚡ Instant",  desc: "Fire immediately"             },
  time:    { label: "🕐 Time",     desc: "Fire at a scheduled time"     },
  block:   { label: "📦 Block",    desc: "Fire at a specific block"     },
  mempool: { label: "👁 Mempool",  desc: "Fire on mempool detection"    },
};

// ── Create a task ──────────────────────────────────────────────────────────
export function createTask(userId, cfg, triggerValue = null) {
  const store  = load();
  if (!store[userId]) store[userId] = [];

  const taskId = makeId();
  const task   = {
    id:           taskId,
    userId,
    ca:           cfg.ca,
    chain:        cfg.chain,
    params:       cfg.params,
    payable:      cfg.payable,
    mintingGwei:  cfg.mintingGwei,
    priorityGwei: cfg.priorityGwei,
    gasLimit:     cfg.gasLimit,
    spamTxs:      cfg.spamTxs,
    delayMs:      cfg.delayMs,
    triggerType:  cfg.triggerType || "instant",
    triggerValue,
    status:       "pending",   // pending | running | done | stopped
    createdAt:    new Date().toISOString(),
    firedAt:      null,
  };

  store[userId].push(task);
  save(store);
  return task;
}

// ── Get all tasks for user ─────────────────────────────────────────────────
export function getUserTasks(userId) {
  return (load()[userId] || []).filter(t => t.status !== "stopped");
}

// ── Stop a specific task ───────────────────────────────────────────────────
export function stopTask(userId, taskId) {
  const store = load();
  if (!store[userId]) return false;

  const task = store[userId].find(t => t.id === taskId);
  if (!task) return false;

  task.status = "stopped";
  save(store);

  // Clear timer if active
  if (activeTimers.has(taskId)) {
    clearTimeout(activeTimers.get(taskId));
    activeTimers.delete(taskId);
  }

  return true;
}

// ── Stop all tasks for a user ──────────────────────────────────────────────
export function stopAllTasks(userId) {
  const store = load();
  if (!store[userId]) return 0;

  let count = 0;
  store[userId].forEach(task => {
    if (task.status === "pending" || task.status === "running") {
      task.status = "stopped";
      count++;
      if (activeTimers.has(task.id)) {
        clearTimeout(activeTimers.get(task.id));
        activeTimers.delete(task.id);
      }
    }
  });

  save(store);
  return count;
}

// ── Schedule a time-based task ─────────────────────────────────────────────
export function scheduleTask(task, onFire) {
  if (task.triggerType !== "time" || !task.triggerValue) return;

  const fireAt = new Date(task.triggerValue).getTime();
  const now    = Date.now();
  const delay  = fireAt - now;

  if (delay <= 0) {
    onFire(task);
    return;
  }

  const timer = setTimeout(() => {
    onFire(task);
    activeTimers.delete(task.id);
    // Mark as done
    const store = load();
    const t     = store[task.userId]?.find(t => t.id === task.id);
    if (t) { t.status = "done"; t.firedAt = new Date().toISOString(); save(store); }
  }, delay);

  activeTimers.set(task.id, timer);
}

// ── Format task list ───────────────────────────────────────────────────────
export function formatTaskList(userId) {
  const tasks = getUserTasks(userId);
  if (tasks.length === 0) return "📭 No active tasks.";

  const lines = tasks.map((t, i) => {
    const status = t.status === "running" ? "🟡" : t.status === "done" ? "✅" : "🟢";
    const short  = t.ca ? `${t.ca.slice(0,8)}...${t.ca.slice(-4)}` : "No CA";
    const trig   = TRIGGER_TYPES[t.triggerType]?.label || t.triggerType;
    return `${i+1}. ${status} \`${t.id}\` · ${short}\n   ${trig} · ${t.chain} · ${t.spamTxs} txs`;
  });

  return `📋 *Active Tasks (${tasks.length}):*\n\n${lines.join("\n\n")}`;
}

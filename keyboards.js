// ── keyboards.js ───────────────────────────────────────────────────────────
//
//  All Telegram inline keyboards for Jerry v3
//
// ──────────────────────────────────────────────────────────────────────────

// ── Main dashboard ─────────────────────────────────────────────────────────
export function mainKeyboard(cfg) {
  const atIcon = cfg.autoTrigger ? "✅" : "❌";
  const fbIcon = cfg.fbRetries   ? "✅ On" : "Off";
  const chain  = cfg.chain || "ETH";
  const ttype  = cfg.triggerType || "instant";

  return {
    inline_keyboard: [
      [
        { text: `⚙️ Chain : ${chain}`,                    callback_data: "set_chain"         },
        { text: `🔗 RPC : ${cfg.rpc}`,                    callback_data: "set_rpc"           },
      ],
      [
        { text: `⚙️ Funding Wallet`,                       callback_data: "funding_wallet"    },
        { text: `⚙️ Minting Wallet`,                       callback_data: "minting_wallet"    },
      ],
      [
        { text: `🎀 Wallet Group : ${cfg.walletGroup}`,   callback_data: "wallet_group"      },
      ],
      [
        { text: `💳 Wallets To Use : ${cfg.walletsToUse}`,callback_data: "set_wallets_to_use"},
      ],
      [
        { text: `💰 Funds Management`,                     callback_data: "funds_management"  },
      ],
      [
        { text: `📦 Module : ${cfg.module}`,               callback_data: "set_module"        },
      ],
      [
        { text: `🔧 Method ID : ${cfg.methodId}`,         callback_data: "set_method_id"     },
      ],
      [
        { text: `✏️ CA: ${cfg.ca ? cfg.ca.slice(0,8)+"..."+cfg.ca.slice(-4) : "Not Set"}`,
          callback_data: "set_ca" },
      ],
      [
        { text: `✏️ Params: ${cfg.params ? cfg.params.slice(0,12)+"..." : "Not Set"}`,
          callback_data: "set_params" },
      ],
      [
        { text: `💸 Payable Amount: ${cfg.payable} ETH`,  callback_data: "set_payable"       },
      ],
      [
        { text: `🔴 Minting Gwei: ${cfg.mintingGwei}`,    callback_data: "set_minting_gwei"  },
        { text: `🎯 Priority: ${cfg.priorityGwei}`,        callback_data: "set_priority"      },
      ],
      [
        { text: `⚙️ Gas Limit : ${cfg.gasLimit}`,         callback_data: "set_gas_limit"     },
      ],
      [
        { text: `🔁 Spam : ${cfg.spamTxs}`,               callback_data: "set_spam"          },
        { text: `⏱ Delay : ${cfg.delayMs}ms`,             callback_data: "set_delay"         },
      ],
      [
        { text: `🔄 FB Retries : ${fbIcon}`,              callback_data: "toggle_fb"         },
        { text: `⚡ Turbo : ${cfg.turbo === false ? "Off" : "On"}`, callback_data: "toggle_turbo" },
      ],
      [
        { text: `${atIcon} Auto Trigger`,                  callback_data: "toggle_auto"       },
        { text: `Trigger Type : ${ttype}`,                callback_data: "set_trigger_type"  },
        { text: `📋 Tasks`,                               callback_data: "view_tasks"        },
      ],
      [
        { text: `🌊 OpenSea Mint Setup (via CA)`,          callback_data: "opensea_setup"     },
      ],
      [
        { text: `📤 Share Config`,                        callback_data: "share_config"      },
      ],
      [
        { text: `🚀 Fire Tx`,                             callback_data: "fire_tx"           },
        { text: `🔴 Stop All Tasks`,                      callback_data: "stop_all_tasks"    },
      ],
      [
        { text: `👁 Wallet Trackers`,                     callback_data: "open_trackers"     },
        { text: `💼 My Wallets`,                          callback_data: "my_wallets"        },
      ],
    ],
  };
}

// ── Chain selector ─────────────────────────────────────────────────────────
export const chainKeyboard = {
  inline_keyboard: [
    [
      { text: "⟠ ETH",          callback_data: "chain_ETH"          },
      { text: "⚡ ETH-FLASHBOT", callback_data: "chain_ETH-FLASHBOT" },
    ],
    [
      { text: "🔵 BASE",         callback_data: "chain_BASE"         },
      { text: "🟣 POLYGON",      callback_data: "chain_POLYGON"      },
    ],
    [
      { text: "🔷 ARBITRUM",     callback_data: "chain_ARBITRUM"     },
      { text: "🟡 BSC",          callback_data: "chain_BSC"          },
    ],
    [{ text: "← Back",           callback_data: "back_main"          }],
  ],
};

// ── RPC selector ───────────────────────────────────────────────────────────
export const rpcKeyboard = {
  inline_keyboard: [
    [
      { text: "🟢 Default",  callback_data: "rpc_Default" },
      { text: "⚡ Alchemy",  callback_data: "rpc_Alchemy" },
    ],
    [
      { text: "🔷 Infura",   callback_data: "rpc_Infura"  },
      { text: "🟠 Ankr",     callback_data: "rpc_Ankr"    },
    ],
    [{ text: "← Back",       callback_data: "back_main"   }],
  ],
};

// ── Trigger type selector ──────────────────────────────────────────────────
export const triggerTypeKeyboard = {
  inline_keyboard: [
    [
      { text: "⚡ Instant",  callback_data: "trigger_instant" },
      { text: "🕐 Time",     callback_data: "trigger_time"    },
    ],
    [
      { text: "📦 Block",    callback_data: "trigger_block"   },
      { text: "👁 Mempool",  callback_data: "trigger_mempool" },
    ],
    [{ text: "← Back",       callback_data: "back_main"       }],
  ],
};

// ── Tasks keyboard ─────────────────────────────────────────────────────────
export function tasksKeyboard(tasks = []) {
  const rows = tasks.slice(0, 8).map(t => [{
    text:          `🟢 ${t.id} · ${t.chain} · ${t.spamTxs} txs`,
    callback_data: `task_info_${t.id}`,
  }]);
  return {
    inline_keyboard: [
      ...rows,
      [{ text: "🔴 Stop All Tasks", callback_data: "stop_all_tasks" }],
      [{ text: "← Back",            callback_data: "back_main"      }],
    ],
  };
}

// ── Single task keyboard ───────────────────────────────────────────────────
export function taskInfoKeyboard(taskId) {
  return {
    inline_keyboard: [
      [{ text: `🔴 Stop Task ${taskId}`, callback_data: `stop_task_${taskId}` }],
      [{ text: "← Tasks",               callback_data: "view_tasks"           }],
    ],
  };
}

// ── Fire Tx confirmation ───────────────────────────────────────────────────
export const fireTxKeyboard = {
  inline_keyboard: [[
    { text: "✓ Yes", callback_data: "fire_confirm" },
    { text: "✗ No",  callback_data: "fire_cancel"  },
  ]],
};

// ── Wallet group ───────────────────────────────────────────────────────────
export function walletGroupKeyboard(groups = []) {
  return {
    inline_keyboard: [
      ...groups.map(g => [{ text: `🎀 ${g}`, callback_data: `select_group_${g}` }]),
      [{ text: "➕ New Group",  callback_data: "new_group"   }],
      [{ text: "← Back",       callback_data: "back_main"   }],
    ],
  };
}

// ── Wallet manager ─────────────────────────────────────────────────────────
export function walletManagerKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "💳 Generate Wallet",    callback_data: "gen_wallet"          }],
      [
        { text: "🔑 Import Private Key", callback_data: "import_privkey"     },
        { text: "🌱 Import Seed Phrase", callback_data: "import_seed"        },
      ],
      [
        { text: "⬆️ Export",            callback_data: "export_wallets"      },
        { text: "🗑 Delete All",        callback_data: "delete_all_wallets"  },
      ],
      [{ text: "← Back",               callback_data: "back_main"           }],
    ],
  };
}

// ── My wallets (imported via key/seed) ────────────────────────────────────
export function myWalletsKeyboard(wallets = []) {
  const rows = wallets.slice(0, 8).map((w, i) => [{
    text:          `${w.source === "mnemonic" ? "🌱" : "🔑"} ${w.address.slice(0,10)}...${w.address.slice(-4)}`,
    callback_data: `mywallet_${i}`,
  }]);
  return {
    inline_keyboard: [
      ...rows,
      [
        { text: "🔑 Add Private Key",  callback_data: "import_privkey" },
        { text: "🌱 Add Seed Phrase",  callback_data: "import_seed"    },
      ],
      [{ text: "🗑 Delete All",        callback_data: "delete_my_wallets" }],
      [{ text: "← Back",              callback_data: "back_main"          }],
    ],
  };
}

// ── Single imported wallet ─────────────────────────────────────────────────
export function myWalletInfoKeyboard(index) {
  return {
    inline_keyboard: [
      [{ text: "🔴 Delete This Wallet", callback_data: `del_mywallet_${index}` }],
      [{ text: "💰 Check Balance",      callback_data: `mywal_bal_${index}`    }],
      [{ text: "📋 Recent Txns",        callback_data: `mywal_txns_${index}`   }],
      [{ text: "🚀 Use For Next Fire",  callback_data: `mywal_use_${index}`    }],
      [{ text: "← My Wallets",          callback_data: "my_wallets"            }],
    ],
  };
}

// ── Funds management ───────────────────────────────────────────────────────
export const fundsKeyboard = {
  inline_keyboard: [
    [
      { text: "💸 Disperse ETH",   callback_data: "disperse_eth"   },
      { text: "🏦 Collect ETH",    callback_data: "collect_eth"    },
    ],
    [{ text: "📊 Check Balances",  callback_data: "check_balances" }],
    [{ text: "← Back",             callback_data: "back_main"      }],
  ],
};

// ── Back only ──────────────────────────────────────────────────────────────
export const backKeyboard = {
  inline_keyboard: [[{ text: "← Back", callback_data: "back_main" }]],
};

// ── Track confirmations ────────────────────────────────────────────────────
export function trackKeyboard(txHash, chain) {
  const explorers = {
    ETH: "https://etherscan.io/tx/", "ETH-FLASHBOT": "https://etherscan.io/tx/",
    BASE: "https://basescan.org/tx/", POLYGON: "https://polygonscan.com/tx/",
    ARBITRUM: "https://arbiscan.io/tx/", BSC: "https://bscscan.com/tx/",
  };
  return {
    inline_keyboard: [
      [{ text: "🔍 Track Confirmations →", url: (explorers[chain] || explorers.ETH) + txHash }],
      [{ text: "← Back",                   callback_data: "back_main" }],
    ],
  };
}

export function openseaQtyKeyboard(current = 1) {
  return {
    inline_keyboard: [
      [1, 2, 3, 5, 10].map(n => ({ text: `${n === current ? "✅ " : ""}×${n}`, callback_data: `opensea_qty_${n}` })),
      [{ text: "🚀 Fire Tx", callback_data: "fire_tx" }, { text: "← Dashboard", callback_data: "back_main" }],
    ],
  };
}

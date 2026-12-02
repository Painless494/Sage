// ============================================================
// Translation allocations, derived from the REAL free quota.
//
// The free quota is the ultimate limit, so server-wide caps are percentages of it
// instead of arbitrary numbers (an admin can still set an exact number instead):
//
//   free quota (free_tier_daily_requests, operator-set, default 500/day for the bot)
//     └─ translation allocation per server   = 60% of the quota   (leaves 40% for chat)
//          ├─ writing (/write, Reply, Back-translate) = 40% of that
//          ├─ automatic translation (future)           = 20% of that, and only while the quota is healthy
//          └─ one member's fair share per day          = 25% of that (so nobody can monopolise it)
//
// Individual member limits (100/hour, 500/day) are deliberately generous; the fair share is
// what actually protects the pool. Setting any of the *_daily_limit numbers above 0
// overrides its percentage.
// ============================================================
const config = require('../config/configManager');

const pct = (key, def) => {
  const n = Number(config.get(key));
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : def;
};
const explicit = key => {
  const n = Math.floor(Number(config.get(key)));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** @returns {{quota: number, translation: number, write: number, auto: number, memberShare: number, stopPercent: number, softPercent: number}} */
function allocations() {
  const quota = Math.max(1, Math.floor(Number(config.get('free_tier_daily_requests')) || 500));
  const translation = explicit('translation_global_daily_limit') || Math.max(1, Math.floor(quota * pct('translation_quota_share_percent', 60) / 100));
  const write = Math.min(translation, explicit('write_global_daily_limit') || Math.max(1, Math.floor(translation * pct('write_share_percent', 40) / 100)));
  const auto = Math.min(translation, explicit('translation_auto_daily_limit') || Math.max(0, Math.floor(translation * pct('translation_auto_share_percent', 20) / 100)));
  const memberShare = Math.max(1, Math.floor(translation * pct('translation_member_share_percent', 25) / 100));
  return {
    quota, translation, write, auto, memberShare,
    stopPercent: pct('free_tier_stop_percent', 90),
    softPercent: Math.min(pct('free_tier_soft_percent', 75), pct('free_tier_stop_percent', 90))
  };
}

module.exports = { allocations };

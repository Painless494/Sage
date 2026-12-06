// ============================================================
// Engagement settings: one schema drives defaults, validation, `/engage set` and
// the settings view, so nothing needs a code change to tune. Values live in each
// server's own config table (keys start with "engage_").
// Everything is OFF by default: an admin opts in with /engage setup.
// ============================================================
const config = require('../config/configManager');
const tz = require('./tz');

const FEATURES = ['joke', 'challenge', 'fact', 'word', 'trivia'];
const FEATURE_LABELS = {
  joke: '😏 Jokes & Wit', challenge: '🧠 Daily Brain Challenge', fact: '💡 Did You Know?', word: '📖 Word of the Day', trivia: '🏛️ TUN Trivia'
};

const SCHEMA = {
  engage_enabled: { type: 'bool', def: 'false', help: 'Master switch for the whole engagement module' },
  engage_paused: { type: 'bool', def: 'false', help: 'Pause ALL automated posts (commands keep working)' },
  engage_channel_id: { type: 'channel', def: '', help: 'Default channel for automated posts' },
  engage_commands_channel_id: { type: 'channel', def: '', help: 'If set, /joke /fact /word… post publicly only here' },
  engage_timezone: { type: 'tz', def: 'UTC', help: 'Server timezone (e.g. Europe/Berlin) for daily posts, quiet hours and boards' },
  engage_quiet_enabled: { type: 'bool', def: 'true', help: 'No automated posts during quiet hours' },
  engage_quiet_start: { type: 'time', def: '23:00', help: 'Quiet hours start (HH:MM, server time)' },
  engage_quiet_end: { type: 'time', def: '07:00', help: 'Quiet hours end (HH:MM, server time)' },
  engage_max_posts_per_day: { type: 'int', min: 1, max: 24, def: '5', help: 'Maximum automated posts per day, all features together' },
  engage_min_gap_minutes: { type: 'int', min: 5, max: 720, def: '45', help: 'Minimum minutes between any two automated posts' },
  engage_command_cooldown_seconds: { type: 'int', min: 0, max: 600, def: '20', help: 'Per-member cooldown for /joke /fact /word' },
  engage_channel_cooldown_seconds: { type: 'int', min: 0, max: 300, def: '8', help: 'Channel-wide cooldown between public engagement commands' },
  engage_trivia_cooldown_seconds: { type: 'int', min: 0, max: 120, def: '4', help: 'Per-member cooldown for /trivia' },
  engage_typo_tolerance: { type: 'bool', def: 'true', help: 'Accept one typo in longer written answers' },
  engage_points_easy: { type: 'int', min: 0, max: 100, def: '1', help: 'Points for an easy question' },
  engage_points_medium: { type: 'int', min: 0, max: 100, def: '2', help: 'Points for a medium question' },
  engage_points_hard: { type: 'int', min: 0, max: 100, def: '3', help: 'Points for a hard question' },
  engage_first_solver_bonus: { type: 'int', min: 0, max: 100, def: '1', help: 'Bonus points for the first correct answer on a public challenge' },
  engage_announce_monthly_winner: { type: 'bool', def: 'true', help: 'Announce the monthly winner on the 1st' },

  engage_joke_min_hours: { type: 'int', min: 1, max: 168, def: '8', help: 'Jokes: earliest next automated joke (hours)', resets: 'joke' },
  engage_joke_max_hours: { type: 'int', min: 1, max: 336, def: '20', help: 'Jokes: latest next automated joke (hours)', resets: 'joke' },
  engage_joke_categories: { type: 'csv', def: '', help: 'Jokes: only these categories (comma-separated, blank = all)' },
  engage_fact_min_hours: { type: 'int', min: 1, max: 168, def: '12', help: 'Did You Know: earliest next drop (hours)', resets: 'fact' },
  engage_fact_max_hours: { type: 'int', min: 1, max: 336, def: '30', help: 'Did You Know: latest next drop (hours)', resets: 'fact' },
  engage_fact_categories: { type: 'csv', def: '', help: 'Did You Know: only these categories (blank = all)' },
  engage_word_time: { type: 'time', def: '09:00', help: 'Word of the Day: time (HH:MM, server time)', resets: 'word' },
  engage_word_jitter_minutes: { type: 'int', min: 0, max: 180, def: '20', help: 'Word of the Day: random ± minutes around the time', resets: 'word' },
  engage_word_categories: { type: 'csv', def: '', help: 'Word of the Day: only these categories (blank = all)' },
  engage_word_prompt: { type: 'bool', def: 'true', help: 'Word of the Day: add the "use it in a sentence" challenge' },
  engage_challenge_time: { type: 'time', def: '12:00', help: 'Brain Challenge: time (HH:MM, server time)', resets: 'challenge' },
  engage_challenge_jitter_minutes: { type: 'int', min: 0, max: 180, def: '30', help: 'Brain Challenge: random ± minutes around the time', resets: 'challenge' },
  engage_challenge_reveal_hours: { type: 'int', min: 1, max: 72, def: '20', help: 'Brain Challenge: hours until the solution is revealed' },
  engage_challenge_categories: { type: 'csv', def: '', help: 'Brain Challenge: only these categories (blank = all)' },
  engage_challenge_max_attempts: { type: 'int', min: 1, max: 10, def: '3', help: 'Written answers: attempts per member (multiple choice is always 1)' },
  engage_trivia_min_hours: { type: 'int', min: 1, max: 720, def: '48', help: 'TUN Trivia: earliest next public question (hours)', resets: 'trivia' },
  engage_trivia_max_hours: { type: 'int', min: 1, max: 1440, def: '96', help: 'TUN Trivia: latest next public question (hours)', resets: 'trivia' },
  engage_trivia_reveal_hours: { type: 'int', min: 1, max: 168, def: '24', help: 'TUN Trivia: hours until a public question is revealed' },
  engage_trivia_categories: { type: 'csv', def: '', help: 'TUN Trivia: only these categories (blank = all)' },
  engage_trivia_daily_cap: { type: 'int', min: 0, max: 1000, def: '10', help: '/trivia: most points one member can earn per day from personal questions' }
};
for (const f of FEATURES) {
  SCHEMA[`engage_${f}_enabled`] = { type: 'bool', def: 'false', help: `${FEATURE_LABELS[f]}: on/off` };
  SCHEMA[`engage_${f}_own_percent`] = { type: 'int', min: 0, max: 100, def: f === 'fact' ? '80' : '70', help: `${FEATURE_LABELS[f]}: % of posts drawn from YOUR content (e.g. TUN documents) when you have some` };
  SCHEMA[`engage_${f}_general_enabled`] = { type: 'bool', def: 'true', help: `${FEATURE_LABELS[f]}: also use the built-in general content (off = your own content only)` };
  SCHEMA[`engage_${f}_channel_id`] = { type: 'channel', def: '', help: `${FEATURE_LABELS[f]}: channel override (blank = default channel)` };
}

const read = key => {
  const v = config.get(key);
  return v === undefined || v === null ? SCHEMA[key].def : v;
};

function get(key) {
  const spec = SCHEMA[key];
  if (!spec) throw new Error(`Unknown engagement setting: ${key}`);
  const v = String(read(key));
  switch (spec.type) {
    case 'bool': return v === 'true';
    case 'int': return Number.isFinite(Number(v)) ? Number(v) : Number(spec.def);
    case 'csv': return v.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    default: return v;
  }
}
const raw = key => String(read(key));

/**
 * Validates and saves a setting.
 * @returns {{ok: true, value: string, resets?: string} | {ok: false, error: string}}
 */
function set(key, input) {
  const spec = SCHEMA[key];
  if (!spec) return { ok: false, error: `Unknown setting "${key}".` };
  const text = String(input ?? '').trim();
  let value;
  switch (spec.type) {
    case 'bool':
      if (/^(true|on|yes|1|enable|enabled)$/i.test(text)) value = 'true';
      else if (/^(false|off|no|0|disable|disabled)$/i.test(text)) value = 'false';
      else return { ok: false, error: 'Use on or off.' };
      break;
    case 'int': {
      if (!/^-?\d+$/.test(text)) return { ok: false, error: 'Use a whole number.' };
      const n = Number(text);
      if (n < spec.min || n > spec.max) return { ok: false, error: `Use a number from ${spec.min} to ${spec.max}.` };
      value = String(n);
      break;
    }
    case 'time':
      if (tz.parseHHMM(text) === null) return { ok: false, error: 'Use HH:MM, e.g. 09:30.' };
      value = `${String(Math.floor(tz.parseHHMM(text) / 60)).padStart(2, '0')}:${String(tz.parseHHMM(text) % 60).padStart(2, '0')}`;
      break;
    case 'tz':
      if (!tz.isValidTimezone(text)) return { ok: false, error: 'Use an IANA timezone such as Europe/Berlin, America/New_York or UTC.' };
      value = text;
      break;
    case 'csv':
      value = text.split(',').map(s => s.trim().toLowerCase().replace(/\s+/g, '_')).filter(Boolean).join(',');
      break;
    case 'channel':
      if (text !== '' && !/^\d{5,25}$/.test(text)) return { ok: false, error: 'Pick a channel.' };
      value = text;
      break;
    default: value = text;
  }
  config.set(key, value);
  return { ok: true, value, resets: spec.resets };
}

module.exports = { FEATURES, FEATURE_LABELS, SCHEMA, get, raw, set };

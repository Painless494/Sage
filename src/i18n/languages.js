// ============================================================
// Supported languages
// One list drives everything: the /language picker, the Translate
// Message prompt, and the language directive given to the AI.
// To support another language, add one line here — no other code
// changes. Coverage is broad on purpose (not just the big five);
// quality for low-resource languages depends on the AI provider,
// so see docs/MULTILINGUAL.md before promising perfect accuracy.
//
// Format: [code, English name, native name]
// Codes are ISO 639-1 where one exists (ISO 639-3 otherwise), plus
// zh-Hans / zh-Hant because Simplified and Traditional Chinese are
// different written languages for a translator.
// ============================================================
const RAW = [
  ['af', 'Afrikaans', 'Afrikaans'], ['sq', 'Albanian', 'Shqip'], ['am', 'Amharic', 'አማርኛ'],
  ['ar', 'Arabic', 'العربية'], ['hy', 'Armenian', 'Հայերեն'], ['ay', 'Aymara', 'Aymar aru'],
  ['az', 'Azerbaijani', 'Azərbaycanca'], ['eu', 'Basque', 'Euskara'], ['be', 'Belarusian', 'Беларуская'],
  ['bn', 'Bengali', 'বাংলা'], ['bs', 'Bosnian', 'Bosanski'], ['bg', 'Bulgarian', 'Български'],
  ['my', 'Burmese', 'မြန်မာ'], ['ca', 'Catalan', 'Català'], ['ceb', 'Cebuano', 'Cebuano'],
  ['ny', 'Chichewa', 'Chichewa'], ['zh-Hans', 'Chinese (Simplified)', '简体中文'],
  ['zh-Hant', 'Chinese (Traditional)', '繁體中文'], ['yue', 'Cantonese', '粵語'],
  ['hr', 'Croatian', 'Hrvatski'], ['cs', 'Czech', 'Čeština'], ['da', 'Danish', 'Dansk'],
  ['nl', 'Dutch', 'Nederlands'], ['en', 'English', 'English'], ['eo', 'Esperanto', 'Esperanto'],
  ['et', 'Estonian', 'Eesti'], ['fil', 'Filipino', 'Filipino'], ['fi', 'Finnish', 'Suomi'],
  ['fr', 'French', 'Français'], ['gl', 'Galician', 'Galego'], ['ka', 'Georgian', 'ქართული'],
  ['de', 'German', 'Deutsch'], ['el', 'Greek', 'Ελληνικά'], ['gn', 'Guarani', 'Avañe\'ẽ'],
  ['gu', 'Gujarati', 'ગુજરાતી'], ['ht', 'Haitian Creole', 'Kreyòl ayisyen'], ['ha', 'Hausa', 'Hausa'],
  ['haw', 'Hawaiian', 'ʻŌlelo Hawaiʻi'], ['he', 'Hebrew', 'עברית'], ['hi', 'Hindi', 'हिन्दी'],
  ['hu', 'Hungarian', 'Magyar'], ['is', 'Icelandic', 'Íslenska'], ['ig', 'Igbo', 'Igbo'],
  ['id', 'Indonesian', 'Bahasa Indonesia'], ['ga', 'Irish', 'Gaeilge'], ['it', 'Italian', 'Italiano'],
  ['ja', 'Japanese', '日本語'], ['jv', 'Javanese', 'Basa Jawa'], ['kn', 'Kannada', 'ಕನ್ನಡ'],
  ['kk', 'Kazakh', 'Қазақша'], ['km', 'Khmer', 'ខ្មែរ'], ['rw', 'Kinyarwanda', 'Ikinyarwanda'],
  ['ko', 'Korean', '한국어'], ['ku', 'Kurdish (Kurmanji)', 'Kurdî'], ['ky', 'Kyrgyz', 'Кыргызча'],
  ['lo', 'Lao', 'ລາວ'], ['la', 'Latin', 'Latina'], ['lv', 'Latvian', 'Latviešu'],
  ['ln', 'Lingala', 'Lingála'], ['lt', 'Lithuanian', 'Lietuvių'], ['lb', 'Luxembourgish', 'Lëtzebuergesch'],
  ['mk', 'Macedonian', 'Македонски'], ['mg', 'Malagasy', 'Malagasy'], ['ms', 'Malay', 'Bahasa Melayu'],
  ['ml', 'Malayalam', 'മലയാളം'], ['mt', 'Maltese', 'Malti'], ['mi', 'Maori', 'Māori'],
  ['mr', 'Marathi', 'मराठी'], ['mn', 'Mongolian', 'Монгол'], ['ne', 'Nepali', 'नेपाली'],
  ['no', 'Norwegian', 'Norsk'], ['or', 'Odia', 'ଓଡ଼ିଆ'], ['om', 'Oromo', 'Afaan Oromoo'],
  ['ps', 'Pashto', 'پښتو'], ['fa', 'Persian', 'فارسی'], ['pl', 'Polish', 'Polski'],
  ['pt', 'Portuguese', 'Português'], ['pa', 'Punjabi', 'ਪੰਜਾਬੀ'], ['qu', 'Quechua', 'Runasimi'],
  ['ro', 'Romanian', 'Română'], ['ru', 'Russian', 'Русский'], ['sm', 'Samoan', 'Gagana Samoa'],
  ['gd', 'Scottish Gaelic', 'Gàidhlig'], ['sr', 'Serbian', 'Српски'], ['st', 'Sesotho', 'Sesotho'],
  ['sn', 'Shona', 'chiShona'], ['sd', 'Sindhi', 'سنڌي'], ['si', 'Sinhala', 'සිංහල'],
  ['sk', 'Slovak', 'Slovenčina'], ['sl', 'Slovenian', 'Slovenščina'], ['so', 'Somali', 'Soomaali'],
  ['es', 'Spanish', 'Español'], ['su', 'Sundanese', 'Basa Sunda'], ['sw', 'Swahili', 'Kiswahili'],
  ['sv', 'Swedish', 'Svenska'], ['tg', 'Tajik', 'Тоҷикӣ'], ['ta', 'Tamil', 'தமிழ்'],
  ['tt', 'Tatar', 'Татарча'], ['te', 'Telugu', 'తెలుగు'], ['th', 'Thai', 'ไทย'],
  ['ti', 'Tigrinya', 'ትግርኛ'], ['tr', 'Turkish', 'Türkçe'], ['tk', 'Turkmen', 'Türkmen'],
  ['uk', 'Ukrainian', 'Українська'], ['ur', 'Urdu', 'اردو'], ['ug', 'Uyghur', 'ئۇيغۇرچە'],
  ['uz', 'Uzbek', 'Oʻzbekcha'], ['vi', 'Vietnamese', 'Tiếng Việt'], ['cy', 'Welsh', 'Cymraeg'],
  ['fy', 'Western Frisian', 'Frysk'], ['wo', 'Wolof', 'Wolof'], ['xh', 'Xhosa', 'isiXhosa'],
  ['yi', 'Yiddish', 'ייִדיש'], ['yo', 'Yoruba', 'Yorùbá'], ['zu', 'Zulu', 'isiZulu']
];

const LANGUAGES = RAW.map(([code, name, native]) => ({ code, name, native }));
const BY_CODE = new Map(LANGUAGES.map(l => [l.code.toLowerCase(), l]));

// Shown in the picker before the member has typed anything.
const POPULAR_CODES = ['en', 'es', 'fr', 'de', 'pt', 'ar', 'ru', 'zh-Hans', 'hi', 'ja', 'ko', 'tr', 'it', 'pl', 'nl', 'id', 'uk', 'vi', 'fa', 'sw'];

// Extra spellings people actually type.
const ALIASES = {
  chinese: 'zh-Hans', mandarin: 'zh-Hans', simplified: 'zh-Hans', traditional: 'zh-Hant',
  tagalog: 'fil', farsi: 'fa', castilian: 'es', flemish: 'nl', burmese: 'my', myanmar: 'my',
  kurdish: 'ku', 'brazilian portuguese': 'pt', brasil: 'pt', 'portugues': 'pt', 'francais': 'fr',
  'espanol': 'es', 'deutsch': 'de', 'bahasa': 'id', 'filipino': 'fil', 'creole': 'ht',
  'pilipino': 'fil', 'sinhalese': 'si', 'gaelic': 'gd', 'norwegian bokmal': 'no', 'bokmal': 'no'
};

// Discord's interface locales -> our codes (interaction.locale).
// Anything not special-cased falls back to the part before the dash.
const DISCORD_LOCALE_MAP = {
  'en-US': 'en', 'en-GB': 'en', 'es-ES': 'es', 'es-419': 'es', 'pt-BR': 'pt',
  'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant', 'sv-SE': 'sv'
};

function strip(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

function getLanguage(code) {
  return code ? BY_CODE.get(String(code).toLowerCase()) || null : null;
}

/** Display form used in prompts and buttons, e.g. "German (Deutsch)"; just "English" when both match. */
function displayName(code) {
  const l = getLanguage(code);
  if (!l) return String(code || '');
  return l.name === l.native ? l.name : `${l.name} (${l.native})`;
}

/**
 * Resolves whatever a person types — a code ("de"), an English name
 * ("German"), a native name ("Deutsch"), or a common alias ("Mandarin") —
 * to a supported language. Returns null if nothing matches exactly;
 * use search() for fuzzy suggestions.
 */
function resolve(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const byCode = BY_CODE.get(raw.toLowerCase());
  if (byCode) return byCode;

  const q = strip(raw);
  if (ALIASES[q]) return BY_CODE.get(ALIASES[q].toLowerCase());
  for (const l of LANGUAGES) {
    if (strip(l.name) === q || strip(l.native) === q) return l;
  }
  return null;
}

/** Fuzzy search for autocomplete and "did you mean" hints. Prefix matches rank first. */
function search(query, limit = 25) {
  const q = strip(query);
  if (!q) return POPULAR_CODES.map(getLanguage).filter(Boolean).slice(0, limit);

  const scored = [];
  for (const l of LANGUAGES) {
    const fields = [strip(l.name), strip(l.native), l.code.toLowerCase()];
    let score = 0;
    if (fields.some(f => f === q)) score = 3;
    else if (fields.some(f => f.startsWith(q))) score = 2;
    else if (fields.some(f => f.includes(q))) score = 1;
    if (score) scored.push({ l, score });
  }
  scored.sort((a, b) => b.score - a.score || a.l.name.localeCompare(b.l.name));
  return scored.slice(0, limit).map(s => s.l);
}

/** Maps a Discord interface locale (e.g. "pt-BR") to a supported language code, or null. */
function fromDiscordLocale(locale) {
  if (!locale) return null;
  const mapped = DISCORD_LOCALE_MAP[locale] || String(locale).split('-')[0];
  return getLanguage(mapped) ? getLanguage(mapped).code : null;
}

module.exports = { LANGUAGES, getLanguage, displayName, resolve, search, fromDiscordLocale };

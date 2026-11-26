// ============================================================
// UNAI feature reference
// Lets UNAI explain its OWN commands to members (in any language)
// without a hand-maintained list: it's generated from whatever is
// registered in the bot, limited to commands marked
// `memberFacing = true`. Admin-only subcommands/groups are left
// out, so an answer can never walk a regular member through
// staff controls.
// ============================================================
let registry = null;

function setCommands(collection) {
  registry = collection;
}

const SUBCOMMAND = 1;
const SUBCOMMAND_GROUP = 2;
const CONTEXT_MENU_TYPES = new Set([2, 3]); // user / message

function isStaffOnly(description, name) {
  return /^\[admin\]/i.test(description || '') || name === 'admin';
}

function optionSignature(opt) {
  const plain = (opt.options || []).filter(o => o.type !== SUBCOMMAND && o.type !== SUBCOMMAND_GROUP);
  return plain.length ? ' ' + plain.map(o => (o.required ? `<${o.name}>` : `[${o.name}]`)).join(' ') : '';
}

function linesFor(cmd) {
  const json = cmd.data.toJSON();

  if (CONTEXT_MENU_TYPES.has(json.type)) {
    return [`Apps menu → "${json.name}": ${cmd.helpDescription || 'a message/user app command'}`];
  }

  const top = json.options || [];
  const hasSubs = top.some(o => o.type === SUBCOMMAND || o.type === SUBCOMMAND_GROUP);
  if (!hasSubs) return [`/${json.name}${optionSignature(json)} — ${json.description}`];

  const lines = [];
  for (const opt of top) {
    if (opt.type === SUBCOMMAND && !isStaffOnly(opt.description, opt.name)) {
      lines.push(`/${json.name} ${opt.name}${optionSignature(opt)} — ${opt.description}`);
    } else if (opt.type === SUBCOMMAND_GROUP && !isStaffOnly(opt.description, opt.name)) {
      for (const sub of opt.options || []) {
        if (isStaffOnly(sub.description, sub.name)) continue;
        lines.push(`/${json.name} ${opt.name} ${sub.name}${optionSignature(sub)} — ${sub.description}`);
      }
    }
  }
  return lines;
}

/** Compact text block for the answer prompt, or '' if nothing is registered. */
function memberFeatureSummary() {
  if (!registry) return '';
  const lines = [];
  for (const cmd of registry.values()) {
    if (cmd.memberFacing) lines.push(...linesFor(cmd));
  }
  return lines.join('\n');
}

module.exports = { setCommands, memberFeatureSummary };

// ============================================================
// Manual command registration (optional — the bot now registers its
// commands automatically on startup). Forces a re-register:
//   npm run deploy-commands
// ============================================================
require('dotenv').config();
const { registerCommands } = require('./registerCommands');

const commands = [
  './commands/aiCommand', './commands/knowledgeCommand', './commands/faqCommand', './commands/reviewCommand',
  './commands/profileCommand', './commands/backupCommand', './commands/sourcesCommand', './commands/pnwCommand',
  './commands/helpCommand', './commands/languageCommand', './commands/translateCommand',
  './commands/translateMessageCommand', './commands/translationSettingsCommand',
  './commands/writeCommand', './commands/replyInTheirLanguageCommand',
  './commands/jokeCommand', './commands/factCommand', './commands/wordCommand', './commands/triviaCommand',
  './commands/brainCommand', './commands/leaderboardCommand', './commands/engageCommand'
].map(p => require(p));

registerCommands(commands, { force: true })
  .then(r => console.log(`Registered ${r.count} commands (${r.scope}).`))
  .catch(err => { console.error(err); process.exitCode = 1; });

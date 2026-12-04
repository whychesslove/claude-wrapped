// Claude Wrapped: helpers shared by the Claude Code scanner, the Hermes scanner and the claude.ai chat export reader.

export const GAP_CAP_MS = 10 * 60 * 1000; // idle gaps longer than this do not count as active time

// Russian stems match on a left word boundary only, so endings (ошибк-а/-и/-у) still count.
// JS \b is ASCII-only, hence the explicit Unicode lookbehind.
const ru = stems => new RegExp('(?<![\\p{L}\\p{N}_])(?:' + stems + ')', 'giu');

// Use-case "genres", scored from the first prompts of each session or chat. [name, english, russian]
export const CATEGORIES = [
  ['Building apps & sites', /\b(build|app|website|site|landing page|component|frontend|front-end|react|next\.?js|ui|page|feature|implement|dashboard|game|prototype|mvp|extension)\b/g,
    ru('сайт|приложени|лендинг|прототип|фич|компонент|интерфейс|дашборд|разработ|страниц|верст')],
  ['Fixing bugs', /\b(bug|bugs|error|errors|fix|fixing|broken|crash|crashing|failing|fails|doesn'?t work|not working|issue|traceback|exception|stack trace|debug)\b/g,
    ru('ошибк|баг|исправ|почин|слома|не работает|падает|упал|глюч|дебаг|отлад')],
  ['Automation & agents', /\b(automate|automation|workflow|n8n|zapier|make\.com|agent|agents|cron|schedule|scheduled|webhook|integration|mcp|pipeline|bot|scrape|scraper)\b/g,
    ru('автоматиз|агент|крон|расписани|бот|скрап|парс|интеграц|пайплайн|воркфлоу|напоминани|дайджест|гермес|hermes')],
  ['Writing & content', /\b(write|writing|rewrite|script|post|linkedin|email|copy|blog|article|caption|newsletter|youtube|outline|tweet|thread|hook|title|description|proposal)\b/g,
    ru('напиши|написать|текст|пост[аыуеов]?(?![\\p{L}])|письм|стать[яиюе]|статей|блог|заголов|описани|перевед|перевод|конспект|сценари|рилс')],
  ['Data & analysis', /\b(data|analy[sz]e|analysis|csv|spreadsheet|sheet|excel|chart|report|metrics|sql|database|numbers|stats|dashboard|forecast)\b/g,
    ru('данн|анализ|таблиц|отч[её]т|бюджет|расход|выписк|финанс|статистик|метрик|портфел|налог|деньг')],
  ['Research & learning', /\b(research|explain|what is|how does|how do|learn|compare|summari[sz]e|understand|teach|why does|find out)\b/g,
    ru('исслед|объясни|что такое|как работает|почему|сравни|узнай|найди|поищи|поиск|изучи|разбер|книг')],
  ['Design & media', /\b(design|logo|thumbnail|image|images|video|animation|animate|color|font|style|brand|branding|figma|render|edit|photo|music)\b/g,
    ru('дизайн|логотип|картинк|изображ|видео|анимац|цвет|шрифт|фото|музык|стил')],
  ['DevOps & setup', /\b(deploy|deployment|install|setup|set up|config|configure|server|docker|git|github|vercel|netlify|env|ssh|vps|aws|domain|dns|ci)\b/g,
    ru('установ|настро|конфиг|сервер|докер|деплой|гит|репозитор|домен|обнов')],
  ['Refactoring & cleanup', /\b(refactor|clean ?up|organi[sz]e|rename|simplify|restructure|reorgani[sz]e|migrate|migration|tidy)\b/g,
    ru('рефактор|почист|упорядоч|реорганиз|переимен|упрост|миграц|перенес|перенос')],
  ['Testing & review', /\b(test|tests|testing|review|audit|verify|check|qa|lint|coverage)\b/g,
    ru('тест|ревью|провер|аудит|оцени|критик')],
  ['Career & job search', /\b(job|jobs|vacanc\w*|resume|cv|interview|offer|recruiter|hiring|career|cover letter)\b/g,
    ru('ваканси|резюме|собеседован|интервью|оффер|отклик|рекрутер|карьер|работодател')],
  ['Life & wellbeing', /\b(journal|diary|therapy|anxiety|mood|sleep|workout|training|health|habit|meditat\w*)\b/g,
    ru('дневник|терап|тревог|настроени|сон|трениров|здоров|психолог|привычк|спорт|бег|йог|самочувств')],
];

export function categorize(text) {
  if (!text) return 'Everything else';
  const t = text.toLowerCase();
  let cat = null, best = 0;
  for (const [name, en, rus] of CATEGORIES) {
    const n = (t.match(en) || []).length + (rus ? (t.match(rus) || []).length : 0);
    if (n > best) { best = n; cat = name; }
  }
  return cat || 'Everything else';
}

export const pad = n => (n < 10 ? '0' + n : '' + n);
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

export function wordCount(s) {
  let n = 0, inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const ws = c === 32 || c === 10 || c === 9 || c === 13;
    if (!ws && !inWord) { n++; inWord = true; } else if (ws) inWord = false;
  }
  return n;
}

export function newAgg() {
  return {
    files: 0, bytes: 0, subagentFiles: 0,
    models: {},               // model -> { msgs, input, output, cacheRead, cacheWrite }
    tools: {}, skills: {}, slash: {}, mcp: {}, agentTypes: {}, langs: {},
    hours: new Array(24).fill(0), weekdays: new Array(7).fill(0),
    days: {},                 // YYYY-MM-DD -> { prompts, msgs, minutes, tokens, sessions }
    sessions: [],
    prompts: 0, promptWords: 0, slashPrompts: 0,
    please: 0, thanks: 0, sorry: 0, swears: 0, pushback: 0, allCaps: 0, questions: 0, wow: 0,
    interrupts: 0, absolutelyRight: 0, greatQuestion: 0, claudeWords: 0, assistantTurns: 0,
    gitCommits: 0, gitPushes: 0, webSearches: 0, webFetches: 0, subagentsSpawned: 0, todoUpdates: 0,
    linesWritten: 0, filesTouched: 0,
    entrypoints: {}, versions: {},
    firstPrompt: null, longestPrompt: null,
  };
}

// English and Russian receipts.
const RX = {
  please: [/\b(please|pls|plz)\b/, ru('пожалуйста|плиз|пжл')],
  thanks: [/\b(thank you|thanks|thx|ty|appreciate it)\b/, ru('спасибо|спс|благодарю|сенкс')],
  sorry: [/\b(sorry|my bad|apologies)\b/, ru('извини|прости|сорри|виноват')],
  swears: [/\b(wtf|wth|ffs|fuck\w*|shit\w*|damn\w*|goddamn|ugh+|bruh)\b/, ru('бля|хуй|хуе|пизд|ебан|ёб|нахер|хрен|блин|черт|чёрт')],
  pushback: [/\b(that'?s wrong|still (not|broken|doesn'?t|isn'?t)|not what i (asked|wanted)|doesn'?t work|try again|you broke|nope)\b/,
    ru('не то,|не то\\.|опять не|снова не|вс[её] ещ[её] не|ты сломал|неправильно|не так(?![\\p{L}])|это не то')],
  wow: [/\b(wow|amazing|incredible|perfect|beautiful|love it|nailed it|awesome|insane)\b/, ru('вау|круто|отлично|супер|идеально|шикарно|огонь|великолепно|потрясающ')],
};
const hit = (pair, s) => pair[0].test(s) || (pair[1].lastIndex = 0, pair[1].test(s));

// Counts one human prompt into the aggregate: words, the receipts, questions, and ALL CAPS.
// Returns the prompt's word count.
export function scorePrompt(A, prompt) {
  const words = wordCount(prompt);
  A.promptWords += words;
  const low = prompt.toLowerCase();
  for (const k of Object.keys(RX)) if (hit(RX[k], low)) A[k]++;
  if (prompt.includes('?')) A.questions++;
  const letters = prompt.replace(/[^A-Za-zА-Яа-яЁё]/g, '');
  if (letters.length >= 12 && letters.replace(/[^A-ZА-ЯЁ]/g, '').length / letters.length > 0.75) A.allCaps++;
  return words;
}

// Counts one Claude reply's text: words and the catchphrases.
export function scoreReply(A, text) {
  A.claudeWords += wordCount(text);
  if (/absolutely right|абсолютно прав|совершенно прав/i.test(text)) A.absolutelyRight++;
  if (/great question|отличный вопрос|хороший вопрос/i.test(text)) A.greatQuestion++;
}

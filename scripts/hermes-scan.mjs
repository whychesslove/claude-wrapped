// Claude Wrapped, Hermes edition: reads a Hermes Agent history (~/.hermes/state.db, SQLite)
// into the same aggregate shape the Claude Code scanner produces, plus Hermes-only extras
// (channels, cron autopilot, subagents, voice notes, skills you taught it). Read-only.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { GAP_CAP_MS, categorize, dayKey, inc, newAgg, scorePrompt, scoreReply } from './common.mjs';

const LANGS = {
  ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', ipynb: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift',
  c: 'C', h: 'C', cpp: 'C++', cs: 'C#', php: 'PHP', dart: 'Dart', lua: 'Lua', r: 'R',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'CSS', md: 'Markdown', mdx: 'Markdown', txt: 'Plain text',
  json: 'JSON', jsonl: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML', csv: 'CSV', tsv: 'CSV',
  sql: 'SQL', sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', svg: 'SVG',
};
// Hermes chat commands that are plumbing, not "songs".
const BUILTIN_SLASH = new Set(['new', 'reset', 'model', 'help', 'stop', 'retry', 'undo', 'compress', 'usage', 'status', 'resume',
  'sethome', 'title', 'personality', 'skills', 'tools', 'config', 'cron', 'approve', 'deny', 'voice', 'background', 'queue', 'steer']);
// user-role rows Hermes writes itself (notifications, delivered cron output, retries)
const NOT_HUMAN_KINDS = new Set(['async_delegation_complete', 'internal_notification', 'process_complete', 'hidden', 'model_switch', 'failed_turn']);
const NOT_HUMAN_PREFIX = ['[Cron delivery', '[ASYNC DELEGATION', '[System', '[CONTEXT COMPACTION', '[IMPORTANT: You are running as a scheduled'];
const CHANNEL_NAMES = { local: 'Local', desktop: 'Desktop app', telegram: 'Telegram', cli: 'Terminal', gui: 'Web UI', oneshot: 'One-shot', discord: 'Discord', slack: 'Slack', whatsapp: 'WhatsApp', signal: 'Signal' };

// ---------- SQLite access: built-in node:sqlite (Node 22.5+), else the sqlite3 CLI ----------
async function openDb(file) {
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true });
    return { all: sql => db.prepare(sql).all(), close: () => db.close() };
  } catch {
    return {
      all: sql => { const out = execFileSync('sqlite3', ['-readonly', '-json', file, sql], { maxBuffer: 1 << 30 }).toString(); return out.trim() ? JSON.parse(out) : []; },
      close: () => {},
    };
  }
}

// Returns the human-typed part of a user row, or null when Hermes wrote it.
// Also reports what kind of message it was (voice note, steer, document, auto-loaded skill).
function humanPrompt(row, source) {
  if (row.display_kind && NOT_HUMAN_KINDS.has(row.display_kind)) return null;
  if (row.summary) return null;
  let t = String(row.content || '').trim();
  if (!t) return null;
  const meta = { voice: false, steer: false, doc: false, skill: null, reply: false };
  if (NOT_HUMAN_PREFIX.some(p => t.startsWith(p))) return null;
  if (t.startsWith('[OUT-OF-BAND USER MESSAGE')) {
    meta.steer = true;
    t = t.replace(/^\[OUT-OF-BAND USER MESSAGE[^\n]*\n?/, '').replace(/\[\/OUT-OF-BAND USER MESSAGE\][\s\S]*$/, '').trim();
  }
  const sk = t.match(/\[IMPORTANT: The "([^"]+)" skill is auto-loaded/);
  if (sk) {
    meta.skill = sk[1];
    const head = t.slice(0, sk.index).trim();                 // voice transcript can sit before the preamble
    const i = t.indexOf('run scripts directly by absolute path', sk.index);
    const tail = i === -1 ? '' : t.slice(t.indexOf('\n', i) + 1).trim();
    t = (head + '\n' + tail).trim();
  } else if (t.startsWith('[IMPORTANT')) return null;          // other system notices
  if (/^\[The user sent (a |an )?(text )?document/.test(t)) { meta.doc = true; t = t.replace(/^\[The user sent[^\]]*\]\s*/, '').slice(0, 0); }
  if (t.startsWith('[Replying to')) { meta.reply = true; t = t.replace(/^\[Replying to[^\]]*\]\s*/, ''); }
  if (source === 'telegram' && t.startsWith('"')) {           // Telegram voice notes arrive as a quoted transcript
    meta.voice = true;
    const end = t.indexOf('"', 1);
    t = end > 0 ? t.slice(1, end) : t.slice(1);
  }
  const ac = t.indexOf('--- Attached Context ---');
  if (ac !== -1) t = t.slice(0, ac);
  t = t.trim();
  if (!t && !meta.doc) return null;
  return { text: t, meta };
}

const skillName = s => String(s || '').split(/[/:]/).pop().trim();
const parseJSON = s => { try { return JSON.parse(s); } catch { return null; } };

export async function scanHermes(hermesHome, year) {
  // The default profile lives in HERMES_HOME/state.db; every extra profile has its own profiles/<name>/state.db.
  const dbFiles = [path.join(hermesHome, 'state.db')];
  try { for (const d of fs.readdirSync(path.join(hermesHome, 'profiles'), { withFileTypes: true })) if (d.isDirectory()) dbFiles.push(path.join(hermesHome, 'profiles', d.name, 'state.db')); } catch {}
  const files = dbFiles.filter(f => fs.existsSync(f));
  if (!files.length) return null;
  const Y0 = new Date(year, 0, 1).getTime() / 1000, Y1 = new Date(year + 1, 0, 1).getTime() / 1000;
  const A = newAgg();
  const minuteMap = new Uint8Array(367 * 1440);
  const YS = new Date(year, 0, 1).getTime();
  const day = k => (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0 });
  const X = {
    channels: {}, cron: { runs: 0, jobs: {}, minutes: 0, days: new Set() }, subagentSessions: 0, agentMinutes: 0,
    delegations: 0, voiceNotes: 0, steers: 0, documents: 0, replies: 0, autoSkills: {}, skillsCreated: new Set(), skillsEdited: new Set(),
    memoryWrites: 0, browserActions: 0, codeRuns: 0, visionCalls: 0,
  };
  const seenPrompt = new Set();
  const fileSet = new Set();
  let firstSession = Infinity, readAny = false;
  for (const f of files) {
    try { if (await scanDb(f)) readAny = true; }
    catch (e) { process.stderr.write(`  Hermes: skipped ${f}: ${e.message}\n`); }
  }
  if (!readAny) return null;
  A.filesTouched = fileSet.size;

  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
  const extra = {
    channels: Object.values(X.channels).sort((a, b) => b.prompts - a.prompts)
      .map(c => ({ name: c.name, sessions: c.sessions, prompts: c.prompts, hours: Math.round(c.minutes / 6) / 10 })),
    cron: { runs: X.cron.runs, jobs: top(X.cron.jobs, 5), jobCount: Object.keys(X.cron.jobs).length, hours: Math.round(X.cron.minutes / 6) / 10, days: X.cron.days.size },
    subagentSessions: X.subagentSessions, delegations: X.delegations, agentHours: Math.round(X.agentMinutes / 60),
    voiceNotes: X.voiceNotes, steers: X.steers, documents: X.documents, replies: X.replies,
    autoSkills: top(X.autoSkills, 5), skillsCreated: X.skillsCreated.size, skillsEdited: X.skillsEdited.size,
    memoryWrites: X.memoryWrites, browserActions: X.browserActions, codeRuns: X.codeRuns, visionCalls: X.visionCalls,
    firstSession: firstSession === Infinity ? null : firstSession * 1000,
    profiles: dbFiles.length,
  };
  return { agg: A, minuteMap, extra };

  // One state.db. Column checks keep older and newer Hermes schemas readable.
  async function scanDb(dbFile) {
  const db = await openDb(dbFile);
  try {
  const tables = new Set(db.all(`SELECT name FROM sqlite_master WHERE type = 'table'`).map(r => r.name));
  if (!tables.has('sessions') || !tables.has('messages')) return false;
  const colsOf = t => new Set(db.all(`PRAGMA table_info(${t})`).map(r => r.name));
  const sc = colsOf('sessions'), mc = colsOf('messages');
  const opt = (cols, alias, col, as, def = 'NULL') => cols.has(col) ? `${alias}.${col} AS ${as}` : `${def} AS ${as}`;
  const hasParent = sc.has('parent_session_id');
  const sessions = db.all(`SELECT s.id, s.source, s.started_at, ${opt(sc, 's', 'ended_at', 'ended_at')}, ${opt(sc, 's', 'title', 'title')},
      ${hasParent ? 's.parent_session_id AS parent, p.ended_at AS parent_end' : 'NULL AS parent, NULL AS parent_end'}
      FROM sessions s ${hasParent ? 'LEFT JOIN sessions p ON p.id = s.parent_session_id' : ''}
      WHERE s.started_at >= ${Y0} AND s.started_at < ${Y1}`);
  if (!sessions.length) return false;
  for (const s of sessions) firstSession = Math.min(firstSession, s.started_at);
  const kindOf = s => {
    if (s.source === 'cron') return 'cron';
    if (s.source === 'subagent' || /^Subagent:/.test(s.title || '')) return 'sub';
    // a child that started while its parent was still running is a delegated worker, not a continuation
    if (s.parent && s.parent_end != null && s.started_at < s.parent_end - 1) return 'sub';
    return 'human';
  };
  const S = new Map(sessions.map(s => [s.id, { ...s, kind: kindOf(s), ts: [], prompts: 0, msgs: 0, text: '', textPrompts: 0, days: new Set() }]));

  // ---------- messages ----------
  const rows = db.all(`SELECT m.session_id AS sid, m.role, m.content, ${opt(mc, 'm', 'tool_calls', 'tool_calls')}, m.timestamp AS ts,
      ${opt(mc, 'm', 'display_kind', 'display_kind')}, ${opt(mc, 'm', '_compressed_summary', 'summary', '0')} FROM messages m JOIN sessions s ON s.id = m.session_id
      WHERE s.started_at >= ${Y0} AND s.started_at < ${Y1} AND m.role IN ('user','assistant','tool') ORDER BY m.timestamp`);
  for (const r of rows) {
    const s = S.get(r.sid); if (!s) continue;
    const ms = r.ts * 1000; const d = new Date(ms);
    if (d.getFullYear() !== year) continue;
    s.ts.push(ms);
    const dk = dayKey(d);
    if (r.role === 'user') {
      if (s.kind !== 'human') continue;
      const hp = humanPrompt(r, s.source); if (!hp) continue;
      const key = Math.round(r.ts) + ':' + hp.text.length + ':' + hp.text.slice(0, 40);
      if (seenPrompt.has(key)) continue; seenPrompt.add(key);
      const { text, meta } = hp;
      if (meta.voice) X.voiceNotes++;
      if (meta.steer) X.steers++;
      if (meta.doc) X.documents++;
      if (meta.reply) X.replies++;
      if (meta.skill) { inc(A.skills, skillName(meta.skill)); inc(X.autoSkills, skillName(meta.skill)); }
      const cmd = text.match(/^\/([a-z][\w-]*)/i);
      if (cmd) { A.slashPrompts++; if (!BUILTIN_SLASH.has(cmd[1].toLowerCase())) inc(A.slash, cmd[1]); }
      A.prompts++; s.prompts++; day(dk).prompts++; s.days.add(dk);
      A.hours[d.getHours()]++; A.weekdays[d.getDay()]++;
      inc(A.entrypoints, s.source);
      const words = scorePrompt(A, text || '[document]');
      if (s.textPrompts < 3) { s.text += ' ' + text.slice(0, 1500); s.textPrompts++; }
      const snippet = text.replace(/\s+/g, ' ').slice(0, 160);
      if (snippet && (!A.firstPrompt || ms < A.firstPrompt.ts)) A.firstPrompt = { ts: ms, text: snippet, project: CHANNEL_NAMES[s.source] || s.source };
      if (!A.longestPrompt || words > A.longestPrompt.words) A.longestPrompt = { ts: ms, words };
      continue;
    }
    if (r.role === 'assistant') {
      if (s.kind !== 'sub') {
        if (s.kind === 'human') { A.assistantTurns++; s.msgs++; day(dk).msgs++; s.days.add(dk); }
        if (r.content) scoreReply(A, String(r.content));
      }
      const calls = r.tool_calls ? parseJSON(r.tool_calls) : null;
      for (const c of Array.isArray(calls) ? calls : []) {
        const name = c?.function?.name || c?.name; if (!name) continue;
        const raw = c?.function?.arguments ?? c?.arguments;
        tool(name, (typeof raw === 'string' ? parseJSON(raw) : raw) || {});
      }
    }
  }
  function tool(name, a) {
        // tool_call is Hermes's wrapper for deferred tools: count what it actually invoked.
        if (name === 'tool_call' && Array.isArray(a.calls)) { for (const k of a.calls) if (k?.name) tool(k.name, (typeof k.arguments === 'string' ? parseJSON(k.arguments) : k.arguments) || {}); return; }
        if (name.startsWith('mcp__')) { inc(A.mcp, name.split('__')[1] || 'mcp'); inc(A.tools, 'MCP'); }
        else inc(A.tools, name);
        if (name === 'skill_view' && a.name && !a.file_path) inc(A.skills, skillName(a.name));
        if (name === 'skill_manage') {
          const ops = Array.isArray(a.operations) ? a.operations : [a];
          for (const o of ops) { if (!o?.name) continue; (o.action === 'create' ? X.skillsCreated : X.skillsEdited).add(skillName(o.name)); }
        }
        if (name === 'delegate_task') { const n = Array.isArray(a.tasks) ? a.tasks.length : 1; X.delegations += n; A.subagentsSpawned += n; }
        if (name === 'web_search') A.webSearches++;
        if (name === 'web_extract') A.webFetches += Array.isArray(a.urls) ? a.urls.length : 1;
        if (name === 'memory' || name === 'context_notes') X.memoryWrites += Array.isArray(a.operations) ? a.operations.length : 1;
        if (name.startsWith('browser_')) X.browserActions++;
        if (name === 'execute_code') X.codeRuns++;
        if (name === 'vision_analyze') X.visionCalls++;
        if (name === 'todo') A.todoUpdates++;
        const cmd = typeof a.command === 'string' ? a.command : '';
        if (cmd) {
          if (/\bgit\b[^\n]*\bcommit\b/.test(cmd)) A.gitCommits++;
          if (/\bgit\b[^\n]*\bpush\b/.test(cmd)) A.gitPushes++;
        }
        const fp = typeof a.path === 'string' ? a.path : typeof a.file_path === 'string' ? a.file_path : null;
        if (fp && /^(read_file|write_file|patch)$/.test(name)) {
          const base = path.basename(fp).toLowerCase();
          const lang = LANGS[base.includes('.') ? base.split('.').pop() : ''];
          if (lang) inc(A.langs, lang, name === 'read_file' ? 1 : 3);
          if (name !== 'read_file' && fileSet.size < 200000) fileSet.add(fp);
        }
        if (name === 'write_file' && typeof a.content === 'string') A.linesWritten += a.content.split('\n').length;
        if (name === 'patch' && typeof a.new_string === 'string') A.linesWritten += a.new_string.split('\n').length;
  }
  // ---------- per-session time, channels, cron ----------
  for (const s of S.values()) {
    if (!s.ts.length) continue;
    s.ts.sort((a, b) => a - b);
    let active = 0;
    for (let i = 1; i < s.ts.length; i++) {
      const gap = s.ts[i] - s.ts[i - 1]; if (gap <= 0) continue;
      const add = Math.min(gap, GAP_CAP_MS); active += add;
      if (s.kind === 'human') {
        day(dayKey(new Date(s.ts[i]))).minutes += add / 60000;
        const a = Math.max(0, Math.floor((s.ts[i] - add - YS) / 60000)), b = Math.min(minuteMap.length - 1, Math.floor((s.ts[i] - YS) / 60000));
        for (let k = a; k <= b; k++) minuteMap[k] = 1;
      }
    }
    const activeMin = Math.round(active / 60000);
    if (s.kind === 'cron') {
      X.cron.runs++; X.cron.minutes += active / 60000; X.cron.days.add(dayKey(new Date(s.ts[0])));
      inc(X.cron.jobs, String(s.title || 'Scheduled job').split(' · ')[0].trim());
      X.agentMinutes += active / 60000; continue;
    }
    if (s.kind === 'sub') { X.subagentSessions++; X.agentMinutes += active / 60000; continue; }
    if (!s.prompts && !s.msgs) continue;
    X.agentMinutes += active / 60000;
    for (const k of s.days) day(k).sessions++;
    const ch = (X.channels[s.source] ||= { name: CHANNEL_NAMES[s.source] || s.source, sessions: 0, prompts: 0, minutes: 0 });
    ch.sessions++; ch.prompts += s.prompts; ch.minutes += active / 60000;
    A.sessions.push({ project: CHANNEL_NAMES[s.source] || s.source, cwd: null, start: s.ts[0], end: s.ts.at(-1), activeMin,
      prompts: s.prompts, msgs: s.msgs, tokens: 0, entry: 'hermes-' + s.source, cat: categorize(s.text), weekday: new Date(s.ts[0]).getDay() });
  }

  // ---------- models and tokens (every API call Hermes made: chats, cron, subagents, background reviews) ----------
  // Newer Hermes keeps per-model usage; older versions only have one model and token totals per session.
  const usage = tables.has('session_model_usage')
    ? db.all(`SELECT u.session_id AS sid, u.model, u.api_call_count AS calls, u.input_tokens AS i, u.output_tokens AS o,
      u.cache_read_tokens AS cr, u.cache_write_tokens AS cw FROM session_model_usage u JOIN sessions s ON s.id = u.session_id
      WHERE s.started_at >= ${Y0} AND s.started_at < ${Y1}`)
    : sc.has('input_tokens') && sc.has('model')
      ? db.all(`SELECT id AS sid, model, ${opt(sc, 'sessions', 'api_call_count', 'calls', sc.has('message_count') ? 'message_count' : '1')}, input_tokens AS i, output_tokens AS o,
        ${opt(sc, 'sessions', 'cache_read_tokens', 'cr', '0')}, ${opt(sc, 'sessions', 'cache_write_tokens', 'cw', '0')} FROM sessions
        WHERE model IS NOT NULL AND started_at >= ${Y0} AND started_at < ${Y1}`)
      : [];
  for (const u of usage) {
    const m = (A.models[u.model] ||= { msgs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    m.msgs += u.calls || 0; m.input += u.i || 0; m.output += u.o || 0; m.cacheRead += u.cr || 0; m.cacheWrite += u.cw || 0;
    const s = S.get(u.sid); const tok = (u.i || 0) + (u.o || 0) + (u.cr || 0) + (u.cw || 0);
    if (s?.ts.length) day(dayKey(new Date(s.ts[0]))).tokens += tok;
  }
  return true;
  } finally { db.close(); }
  }
}

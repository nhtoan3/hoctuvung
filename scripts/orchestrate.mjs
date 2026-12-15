#!/usr/bin/env node
// Orchestrator code-first cho repo Tuvung-projects.
// Dieu phoi cac specialist agent cua OpenCode bang code thuan:
//   memory -> analysis -> development (plan 2 pha) -> qa-verification (Playwright nen)
// Moi chang la mot phien `opencode run --agent <agent> --format json --standalone`;
// script parse JSONL de lay sessionID (noi phien development cac pha) va text cuoi.
//
// Chon model mac dinh theo agent (khi khong ghi de bang --model*):
// - analysis: uu tien deepseek/deepseek-flash, het token/loi thi fallback cac model
//   free cua OpenCode (opencode/*-free) theo thu tu trong danh sach `opencode models`.
// - development + qa-verification: dung model free cua OpenRouter
//   (openrouter/openrouter/free truoc, roi cac model OpenRouter co hau to :free).
// - memory: theo --preset inherit|fast|balanced|quality nhu truoc; khong chon preset
//   thi ke thua model cua phien. Ghi de luon bang --model-memory / --model-analysis /
//   --model-development / --model-qa-verification hoac --model chung.
//
// Memory gate: plugin memory-gate chi mien cho phien agent=memory va phien subagent
// in-flight; cac phien CLI top-level se bi chan tool dau tien. Vi vay pipeline luon
// bat dau bang chinh chang memory, con cac phien con khac chay voi MEMORY_GUARD=off
// kem --standalone (bien env chi co hieu luc voi private server do tien trinh nay tao).
// Muon giu gate trong phien con: --keep-memory-guard (co the gay vong lap tu goi @memory).
//
// Ma thoat: 0 = dat (PASS/PASS CO DIEU KIEN + tu verify dat), 1 = loi chang/QA FAIL/BLOCKED,
//           2 = sai tham so/model khong ton tai, 3 = nguoi dung dung o cong chot.

import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const AGENTS = ['memory', 'analysis', 'development', 'qa-verification'];
const VALUE_FLAGS = new Set([
  'feature', 'slug', 'preset', 'model', 'model-memory', 'model-analysis',
  'model-development', 'model-qa-verification', 'qa-writes', 'commit',
  'max-fix-rounds', 'timeout-ms', 'root',
]);
const BOOL_FLAGS = new Set([
  'non-interactive', 'yes', 'dry-run', 'list-models', 'skip-memory',
  'skip-qa', 'skip-self-verify', 'keep-memory-guard', 'no-auto', 'help',
]);

const HELP = [
  'Orchestrator code-first: memory -> analysis -> development -> qa-verification',
  '',
  'Usage:',
  '  node scripts/orchestrate.mjs "<muc tieu tinh nang>" [tuy chon]',
  '  node scripts/orchestrate.mjs --feature "<muc tieu>" --preset balanced',
  '',
  'Tuy chon:',
  '  --slug <slug>                 Slug tinh nang (mac dinh tu suy tu muc tieu, toi da 6 tu)',
  '  --preset <inherit|fast|balanced|quality>',
  '                                Preset model cho memory (mac dinh inherit = ke thua phien);',
  '                                analysis/development/qa-verification co mac dinh free rieng ben duoi',
  '  --model <provider/model>      Model chung cho moi agent (ghi de mac dinh free)',
  '  --model-memory / --model-analysis / --model-development / --model-qa-verification <provider/model>',
  '                                Ghi de model rieng cho tung agent (uu tien cao nhat)',
  '  Mac dinh free: analysis = deepseek/deepseek-flash, fallback opencode/*-free;',
  '                 development + qa-verification = openrouter/openrouter/free, fallback OpenRouter *:free',
  '  --list-models                 In danh sach model tu "opencode models" roi thoat',
  '  --non-interactive | --yes     Khong hoi cong chot: tu duyet thiet ke/plan,',
  '                                QA theo --qa-writes, commit theo --commit',
  '  --qa-writes <full|read-only|skip>  Pham vi TC ghi du lieu that cua QA (mac dinh full)',
  '  --skip-qa                     Bo qua chang QA',
  '  --commit <ask|push|local|none> Cong commit cuoi (mac dinh ask; non-interactive + ask = none)',
  '  --max-fix-rounds <n>          So vong sua toi da sau QA FAIL (mac dinh 2)',
  '  --skip-self-verify            Khong tu chay lint/typecheck/build sau pha code',
  '  --skip-memory                 Bo chang memory dau pipeline (khong khuyen nghi)',
  '  --keep-memory-guard           Khong tat MEMORY_GUARD trong phien con (co the deadlock gate)',
  '  --no-auto                     Khong truyen --auto cho opencode run',
  '  --timeout-ms <n>              Timeout moi chang opencode run (mac dinh 0 = khong gioi han)',
  '  --root <dir>                  Thu muc repo (mac dinh: thu muc cha cua scripts/)',
  '  --dry-run                     Chi in ke hoach chang + bang model + prompt xem truoc',
  '  -h, --help                    Xem tro giup nay',
  '',
  'Ma thoat: 0 dat, 1 loi chang/QA FAIL/BLOCKED, 2 sai tham so, 3 dung o cong chot.',
  '',
].join('\n');

function parseArgs(argv) {
  const opts = {
    preset: 'inherit', qaWrites: 'full', commit: 'ask',
    maxFixRounds: 2, timeoutMs: 0,
  };
  const positional = [];
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { opts.help = true; continue; }
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const eq = a.indexOf('=');
    const key = eq > 2 ? a.slice(2, eq) : a.slice(2);
    if (BOOL_FLAGS.has(key)) { opts[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = true; seen.add(key); continue; }
    if (VALUE_FLAGS.has(key)) {
      const v = eq > 2 ? a.slice(eq + 1) : argv[++i];
      if (v === undefined) throw new Error('Thieu gia tri cho --' + key);
      opts[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
      seen.add(key);
      continue;
    }
    throw new Error('Khong nhan flag --' + key + ' (xem --help)');
  }
  if (positional.length) opts.feature = [opts.feature, ...positional].filter(Boolean).join(' ');
  if (opts.yes) opts.nonInteractive = true;
  if (opts.skipQa) opts.qaWrites = 'skip';
  opts.seen = seen;
  opts.maxFixRounds = Number(opts.maxFixRounds);
  opts.timeoutMs = Number(opts.timeoutMs);
  return opts;
}

function slugify(text) {
  const slug = text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-').filter(Boolean).slice(0, 6).join('-');
  return slug || 'feature';
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function log(msg) { console.error(msg); }

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

function spawnCapture(cmd, args, { cwd, env, timeoutMs = 0 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, shell: false });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let killer = null;
    if (timeoutMs > 0) {
      killer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 5000).unref();
      }, timeoutMs);
    }
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => {
      if (killer) clearTimeout(killer);
      resolve({ code: -1, stdout, stderr: stderr + String(err), timedOut });
    });
    child.on('close', (code) => {
      if (killer) clearTimeout(killer);
      resolve({ code: code ?? -1, stdout, stderr, timedOut });
    });
  });
}

async function getAvailableModels(root) {
  const r = await spawnCapture(process.env.OPENCODE_BIN || 'opencode', ['models'], { cwd: root, timeoutMs: 120000 });
  if (r.code !== 0) return { models: [], raw: r.stdout + r.stderr };
  const models = [];
  for (const line of (r.stdout + '\n' + r.stderr).split(/\r?\n/)) {
    const t = line.trim();
    if (t && t.includes('/') && !t.includes(' ')) models.push(t);
  }
  return { models: [...new Set(models)], raw: r.stdout };
}

const FAST_RE = /mini|flash|lite|haiku|nano|small|fast|tiny/i;
const STRONG_RE = /(^|[._/-])(opus|sonnet|pro|max|large)([._/-]|$)|qwq|reasoner/i;
const ANALYSIS_PREFERRED_MODEL = 'deepseek/deepseek-flash';
const OPENROUTER_FREE_PREFERRED = 'openrouter/openrouter/free';

function pickTier(models, re) {
  return models.find((m) => re.test(m)) || null;
}

function uniqueModels(list) {
  return [...new Set(list.filter(Boolean))];
}

function providerOf(model) {
  return String(model).split('/')[0] || '';
}

function nameOf(model) {
  const text = String(model);
  const i = text.indexOf('/');
  return i >= 0 ? text.slice(i + 1) : text;
}

function openCodeFreeCandidates(available) {
  const preferred = [
    'opencode/deepseek-v4.1-flash-free',
    'opencode/muse-ember-1.1-free',
    'opencode/mimo-v2.6-flash-free',
    'opencode/hy4-flash-free',
    'opencode/flint-v1.1-free',
    'opencode/iceman-free',
    'opencode/nemotron-3.5-lightning-free',
    'opencode/nemotron-3.5-super-vl-free',
    'opencode/subq-savant-1.4-free',
    'opencode/tidepool-alpha-free',
  ];
  const fromList = available.filter((m) => providerOf(m) === 'opencode' && /free/i.test(nameOf(m)));
  if (!available.length) return uniqueModels([...preferred, ...fromList]);
  return uniqueModels([...preferred.filter((m) => available.includes(m)), ...fromList]);
}

function openRouterFreeCandidates(available) {
  const preferred = [
    OPENROUTER_FREE_PREFERRED,
    'openrouter/z-ai/glm-5.3:free',
    'openrouter/meta/muse-ember-1.1:free',
    'openrouter/recursive/flint-v1.1:free',
    'openrouter/nvidia/nemotron-3.5-lightning:free',
    'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
    'openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'openrouter/google/gemma-4-31b-it:free',
    'openrouter/google/gemma-4-26b-a4b-it:free',
    'openrouter/liquid/lfm-3-1.7b:free',
    'openrouter/scaledown/toolcall:free',
  ];
  const fromList = available.filter((m) => {
    const name = nameOf(m);
    return providerOf(m) === 'openrouter' && (name === 'openrouter/free' || name.endsWith(':free'));
  });
  if (!available.length) return uniqueModels([...preferred, ...fromList]);
  return uniqueModels([...preferred.filter((m) => available.includes(m)), ...fromList]);
}

function analysisCandidates(available) {
  const first = available.length
    ? (available.includes(ANALYSIS_PREFERRED_MODEL) ? [ANALYSIS_PREFERRED_MODEL] : [])
    : [ANALYSIS_PREFERRED_MODEL];
  return uniqueModels([...first, ...openCodeFreeCandidates(available)]);
}

function resolveModels(opts, available) {
  const preset = opts.preset || 'inherit';
  const notes = [];
  const tierFor = (kind) => {
    if (!available.length) return null;
    const found = pickTier(available, kind === 'fast' ? FAST_RE : STRONG_RE);
    if (!found) notes.push('khong thay tier ' + kind + ' trong danh sach model -> ke thua phien');
    return found;
  };
  const table = {};
  const candidates = {};
  for (const agent of AGENTS) {
    const specificKey = 'model' + agent.split('-').map((s) => s[0].toUpperCase() + s.slice(1)).join('');
    const specific = opts[specificKey];
    let chain = [];
    if (specific) {
      chain = [specific];
    } else if (opts.model) {
      chain = [opts.model];
    } else if (agent === 'analysis') {
      chain = analysisCandidates(available);
    } else if (agent === 'development' || agent === 'qa-verification') {
      chain = openRouterFreeCandidates(available);
    } else if (agent === 'memory') {
      if (preset === 'fast' || preset === 'balanced' || preset === 'quality') chain = [tierFor('fast')];
    }
    chain = uniqueModels(chain);
    if (!chain.length && !specific && !opts.model && agent !== 'memory') {
      notes.push('khong thay model free phu hop cho ' + agent + ' -> ke thua phien');
    }
    candidates[agent] = chain;
    table[agent] = chain[0] || null;
  }
  return { table, candidates, notes };
}

function validateModels(opts, resolved, available) {
  if (!available.length) return;
  const tables = [];
  if (resolved && resolved.table) tables.push(resolved.table);
  if (resolved && resolved.candidates) tables.push(resolved.candidates);
  if (!tables.length && resolved) tables.push(resolved);
  const knownBase = new Set(available.map((m) => m.split('#')[0]));
  for (const table of tables) {
    for (const [agent, value] of Object.entries(table)) {
      const models = Array.isArray(value) ? value : [value];
      for (const model of models) {
        if (!model) continue;
        const base = model.split('#')[0];
        if (!knownBase.has(base) && !available.includes(model)) {
          throw new Error('Model cho ' + agent + ' khong co trong danh sach: ' + model + ' (chay --list-models de xem ID hop le)');
        }
      }
    }
  }
  void opts;
}

function parseRunJsonl(raw) {
  let sessionId = null;
  const textByPart = new Map();
  const order = [];
  const toolErrors = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    let ev;
    try { ev = JSON.parse(t); } catch { continue; }
    if (!sessionId && typeof ev.sessionID === 'string') sessionId = ev.sessionID;
    const part = ev.part || {};
    if (part.type === 'text' && typeof part.text === 'string' && part.text) {
      const id = part.id || ('anon' + order.length);
      if (!textByPart.has(id)) order.push(id);
      textByPart.set(id, part.text);
    }
    if (ev.type === 'tool_use' && part.state && part.state.error) {
      toolErrors.push(String(part.state.error).slice(0, 300));
    }
  }
  let finalText = order.map((id) => textByPart.get(id)).join('\n').trim();
  if (!finalText) {
    const lines = raw.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('{'));
    finalText = lines.slice(-40).join('\n').trim();
  }
  return { sessionId, finalText, toolErrors };
}

function isModelFallbackFailure({ stdout, stderr, parsed, code, timedOut }) {
  if (code === 0 && !timedOut) return false;
  const haystack = [stdout, stderr, parsed.finalText, (parsed.toolErrors || []).join('\n')].join('\n');
  if (!parsed.finalText && haystack.trim()) return true;
  return /quota|rate.?limit|too many requests|\b429\b|\b401\b|\b403\b|unauthorized|forbidden|invalid api key|api key.*invalid|insufficient|credit|balance|token.*(?:exhaust|expired|limit|quota)|model.*(?:not found|unavailable|does not exist|not available)|no available model|overloaded|service unavailable|bad gateway|\b502\b|\b503\b/i.test(haystack);
}

async function runStage(ctx, { label, agent, prompt, sessionId }) {
  const candidates = (ctx.modelCandidates && ctx.modelCandidates[agent]) || (ctx.models[agent] ? [ctx.models[agent]] : [null]);
  const chains = candidates.length ? candidates : [null];
  let currentSessionId = sessionId || null;
  let finalResult = null;
  const attempts = [];

  for (let attemptIdx = 0; attemptIdx < chains.length; attemptIdx++) {
    const model = chains[attemptIdx] || null;
    const attemptLabel = chains.length > 1 ? label + '-attempt' + (attemptIdx + 1) : label;
    const args = ['run', '--agent', agent, '--format', 'json', '--standalone'];
    if (!ctx.opts.noAuto) args.push('--auto');
    if (model) args.push('--model', model);
    if (currentSessionId) args.push('--session', currentSessionId);
    args.push('--title', 'orch:' + ctx.slug + ':' + label, prompt);
    const env = { ...process.env };
    if (agent !== 'memory' && !ctx.opts.keepMemoryGuard) env.MEMORY_GUARD = 'off';
    const bin = process.env.OPENCODE_BIN || 'opencode';
    log('[' + label + '] opencode run --agent ' + agent + (model ? ' --model ' + model : ' (ke thua model phien)') + (currentSessionId ? ' --session ' + currentSessionId : '') + (chains.length > 1 ? ' (attempt ' + (attemptIdx + 1) + '/' + chains.length + ')' : ''));
    const started = Date.now();
    const r = await spawnCapture(bin, args, { cwd: ctx.root, env, timeoutMs: ctx.opts.timeoutMs || 0 });
    const parsed = parseRunJsonl(r.stdout);
    const durationMs = Date.now() - started;
    const text = parsed.finalText || '(khong trich duoc text cuoi tu JSONL; xem raw)';
    const attemptSessionId = parsed.sessionId || currentSessionId || null;
    const attempt = {
      attempt: attemptIdx + 1,
      model: model || 'inherit',
      exitCode: r.code,
      timedOut: r.timedOut,
      durationMs,
      sessionId: attemptSessionId,
      ok: r.code === 0 && !r.timedOut,
      toolErrors: parsed.toolErrors,
    };
    attempts.push(attempt);

    const outPath = path.join(ctx.runDir, attemptLabel + '.md');
    const rawPath = path.join(ctx.runDir, attemptLabel + '.jsonl');
    const metaPath = path.join(ctx.runDir, attemptLabel + '.meta.json');
    await writeFile(outPath, text + '\n', 'utf8');
    await writeFile(rawPath, r.stdout, 'utf8');
    await writeFile(metaPath, JSON.stringify({
      label, attemptLabel, agent, model: model || 'inherit',
      sessionId: attemptSessionId, exitCode: r.code, timedOut: r.timedOut,
      durationMs, toolErrors: parsed.toolErrors, attempts,
      stderrTail: r.stderr.slice(-2000),
    }, null, 2), 'utf8');
    log('[' + attemptLabel + '] exit=' + r.code + (r.timedOut ? ' TIMEOUT' : '') + ' session=' + (attemptSessionId || '?') + ' (' + Math.round(durationMs / 1000) + 's) -> ' + path.relative(ctx.root, outPath));
    if (parsed.toolErrors.length) log('[' + attemptLabel + '] canh bao: ' + parsed.toolErrors.length + ' tool bi loi (chi tiet trong meta.json)');

    finalResult = {
      ok: attempt.ok,
      text,
      sessionId: attemptSessionId,
      model: model || 'inherit',
      attemptedModel: model,
      attempts: [...attempts],
      rawStdout: r.stdout,
      stderrTail: r.stderr.slice(-2000),
      attemptLabel,
      outPath,
      exitCode: r.code,
      toolErrors: parsed.toolErrors,
    };
    currentSessionId = attemptSessionId;

    if (attempt.ok) break;
    if (attemptIdx >= chains.length - 1) break;
    if (!isModelFallbackFailure({ stdout: r.stdout, stderr: r.stderr, parsed, code: r.code, timedOut: r.timedOut })) break;
    log('[' + label + '] model ' + (model || 'inherit') + ' loi/token het kha dung -> thu model fallback: ' + chains[attemptIdx + 1]);
  }

  if (finalResult && chains.length > 1 && finalResult.attemptLabel !== label) {
    const finalOutPath = path.join(ctx.runDir, label + '.md');
    const finalRawPath = path.join(ctx.runDir, label + '.jsonl');
    const finalMetaPath = path.join(ctx.runDir, label + '.meta.json');
    await writeFile(finalOutPath, finalResult.text + '\n', 'utf8');
    await writeFile(finalRawPath, finalResult.rawStdout, 'utf8');
    await writeFile(finalMetaPath, JSON.stringify({
      label, agent, model: finalResult.model, sessionId: finalResult.sessionId,
      exitCode: finalResult.exitCode, attempts: finalResult.attempts,
      toolErrors: finalResult.toolErrors, stderrTail: finalResult.stderrTail,
    }, null, 2), 'utf8');
    finalResult.outPath = finalOutPath;
    finalResult.attemptLabel = label;
  }
  return finalResult;
}

function makePrompter(opts) {
  const interactive = !opts.nonInteractive;
  let rl = null;
  const getRl = () => {
    if (!rl) rl = createInterface({ input: process.stdin, output: process.stderr });
    return rl;
  };
  return {
    async choice(title, options, fallbackKey) {
      if (!interactive) {
        const picked = options.find((o) => o.key === fallbackKey) || options[0];
        log('[gate] non-interactive: ' + title + ' -> ' + picked.key);
        return picked.key;
      }
      for (;;) {
        log('');
        log('=== CONG CHOT: ' + title + ' ===');
        options.forEach((o, i) => log('  ' + (i + 1) + '. ' + o.label + '  [' + o.key + ']'));
        const answer = (await getRl().question('Chon so hoac key (mac dinh ' + fallbackKey + '): ')).trim().toLowerCase();
        if (!answer) return fallbackKey;
        const byNum = options[Number(answer) - 1];
        if (byNum) return byNum.key;
        const byKey = options.find((o) => o.key === answer);
        if (byKey) return byKey.key;
        log('Lua chon khong hop le, chon lai.');
      }
    },
    async text(title) {
      if (!interactive) return '';
      const answer = await getRl().question(title + ': ');
      return answer.trim();
    },
    close() { if (rl) rl.close(); },
  };
}

async function runShell(ctx, label, cmd, args) {
  const r = await spawnCapture(cmd, args, { cwd: ctx.root, timeoutMs: ctx.opts.timeoutMs || 0 });
  const tailSrc = (r.stdout + '\n' + r.stderr).trim();
  const tail = tailSrc.slice(-6000);
  const logPath = path.join(ctx.runDir, 'verify-' + label + '.log');
  await writeFile(logPath, tailSrc.slice(-60000) + '\n', 'utf8');
  log('[verify:' + label + '] exit=' + r.code + ' -> ' + path.relative(ctx.root, logPath));
  return { ok: r.code === 0, tail, code: r.code };
}

async function selfVerify(ctx) {
  const results = [];
  let pkg = {};
  try { pkg = JSON.parse(await readFile(path.join(ctx.root, 'package.json'), 'utf8')); } catch { /* ignore */ }
  if (pkg.scripts && pkg.scripts.lint) results.push({ name: 'lint', ...(await runShell(ctx, 'lint', 'npm', ['run', 'lint'])) });
  else { log('[verify:lint] repo khong co script lint -> bo qua'); results.push({ name: 'lint', ok: true, tail: 'repo không có lint' }); }
  results.push({ name: 'typecheck', ...(await runShell(ctx, 'typecheck', 'npm', ['run', 'typecheck'])) });
  results.push({ name: 'build', ...(await runShell(ctx, 'build', 'npm', ['run', 'build'])) });
  return { ok: results.every((x) => x.ok), results };
}

async function gitCapture(root, args) {
  const r = await spawnCapture('git', args, { cwd: root, timeoutMs: 60000 });
  return (r.stdout || '').trim();
}

function parseQaVerdict(text) {
  const up = text.toUpperCase();
  if (/FAIL|BLOCKED/.test(up.split('KẾT LUẬN')[1] || up.split('KET LUAN')[1] || '')) return 'FAIL';
  if (up.includes('PASS CÓ ĐIỀU KIỆN') || up.includes('PASS CO DIEU KIEN')) return 'CONDITIONAL';
  if (/\bFAIL\b/.test(up)) return 'FAIL';
  if (/\bBLOCKED\b/.test(up) && !/\bPASS\b/.test(up)) return 'BLOCKED';
  if (/\bPASS\b/.test(up)) return 'PASS';
  return 'UNKNOWN';
}

async function main(argv) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { console.error('LOI: ' + e.message); console.error(HELP); return 2; }
  if (opts.help) { console.log(HELP); return 0; }
  const root = path.resolve(opts.root || path.join(SCRIPT_DIR, '..'));
  if (opts.listModels) {
    const { raw } = await getAvailableModels(root);
    console.log(raw);
    return 0;
  }
  if (!['inherit', 'fast', 'balanced', 'quality'].includes(opts.preset)) { console.error('LOI: --preset phai la inherit|fast|balanced|quality'); return 2; }
  if (!['full', 'read-only', 'skip'].includes(opts.qaWrites)) { console.error('LOI: --qa-writes phai la full|read-only|skip'); return 2; }
  if (!['ask', 'push', 'local', 'none'].includes(opts.commit)) { console.error('LOI: --commit phai la ask|push|local|none'); return 2; }
  if (!Number.isFinite(opts.maxFixRounds) || opts.maxFixRounds < 0) { console.error('LOI: --max-fix-rounds phai la so >= 0'); return 2; }
  if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs < 0) { console.error('LOI: --timeout-ms phai la so >= 0'); return 2; }
  if (!opts.feature) { console.error('LOI: thieu muc tieu tinh nang'); console.error(HELP); return 2; }

  const slug = opts.slug ? slugify(opts.slug) : slugify(opts.feature);
  const today = todayStr();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runDir = path.join(root, '.opencode', 'orchestrator', slug + '-' + stamp);
  await mkdir(runDir, { recursive: true });

  const { models: available } = await getAvailableModels(root);
  let resolved;
  try {
    resolved = resolveModels(opts, available);
    validateModels(opts, resolved, available);
  } catch (e) { console.error('LOI: ' + e.message); return 2; }

  const ctx = { root, slug, opts, models: resolved.table, modelCandidates: resolved.candidates, runDir };
  const prompter = makePrompter(opts);
  const decisions = [];
  const stages = [];
  const record = (label, agent, result, note) => {
    stages.push({ label, agent, model: (result && result.model) || resolved.table[agent] || 'inherit', ok: result ? result.ok : null, out: result ? path.relative(root, result.outPath) : null, note: note || '' });
  };

  log('=== ORCHESTRATOR (code-first) ===');
  log('Muc tieu: ' + opts.feature);
  log('Slug: ' + slug + ' | preset: ' + opts.preset + ' | che do: ' + (opts.nonInteractive ? 'non-interactive' : 'interactive'));
  log('Bang model:');
  for (const a of AGENTS) {
    const chain = resolved.candidates[a] || [];
    const display = chain.length ? chain[0] + (chain.length > 1 ? ' (fallback: ' + chain.slice(1).join(', ') + ')' : '') : 'ke thua phien';
    log('  ' + a + ' -> ' + display);
  }
  for (const n of resolved.notes) log('  ghi chu: ' + n);
  log('Thu muc artefact: ' + path.relative(root, runDir));

  const analysisReport = path.join(root, 'docs', 'analysis', today + '-' + slug + '.md');
  const testCasesFile = path.join(root, 'docs', 'analysis', today + '-' + slug + '-test-cases.md');
  const planFile = path.join(root, 'plan', 'feature-' + slug + '-plan.md');
  const qaReport = path.join(root, 'docs', 'qa', today + '-' + slug + '-verification.md');
  const rel = (p) => path.relative(root, p);

  const memoryPrompt = 'Doc bo nho dai han cho project ' + root + ' (state.md, preferences.md, sessions/decisions lien quan) va doi chieu git status/log gan nhat. Tra ve BAN TIN CONTEXT ngan gon bang tieng Viet: dang o dau, quyet dinh da chot gan day, viec tay con treo, plan chua xong. Khong ghi gi vao memory o chang nay.';

  if (opts.dryRun) {
    const preview = [
      ['01-memory', 'memory', 'Nap ban tin context tu bo nho dai han' + (opts.skipMemory ? ' (BO QUA)' : '')],
      ['02-analysis', 'analysis', 'Phan tich SAD delta + UseCase + Design + bo test cases; xuat ' + rel(analysisReport) + ' + ' + rel(testCasesFile)],
      ['[cong 1]', '-', 'Chot thiet ke (interactive hoi; non-interactive tu duyet)'],
      ['03-development-plan', 'development', 'Chi lap ' + rel(planFile) + ', chua sua source'],
      ['[cong 2]', '-', 'Duyet plan'],
      ['04-development-code', 'development', 'Code theo plan + lint/typecheck/build (khong hoi commit, khong tu goi QA)'],
      ['(script)', '-', opts.skipSelfVerify ? 'Bo qua tu verify' : 'Script tu chay lint (neu co) + typecheck + build, vong sua toi da ' + opts.maxFixRounds],
      ['05-qa-roundN', 'qa-verification', 'Chay test cases Playwright nen tren localhost; pham vi ghi du lieu: ' + opts.qaWrites + (opts.qaWrites === 'skip' ? ' (BO QUA)' : '')],
      ['[cong 3]', '-', 'Commit/push (mac dinh commit=' + opts.commit + (opts.nonInteractive && opts.commit === 'ask' ? ', non-interactive => none' : '') + ')'],
      ['07-memory-record', 'memory', 'Ghi phien vao bo nho dai han' + (opts.skipMemory ? ' (BO QUA)' : '')],
    ];
    log('=== DRY RUN (khong goi agent) ===');
    for (const [label, agent, desc] of preview) {
      const chain = agent === '-' ? [] : (resolved.candidates[agent] || []);
      const modelDisplay = agent === '-' ? '-' : (chain.length ? chain[0] + (chain.length > 1 ? ' (+' + (chain.length - 1) + ' fallback)' : '') : 'ke thua phien');
      log('  ' + label.padEnd(24) + ' ' + agent.padEnd(18) + ' model=' + modelDisplay + ' | ' + desc);
    }
    log('Artefact se ghi vao: ' + rel(runDir));
    await finish(ctx, stages, decisions, planFile, 'DRY_RUN', 0, {});
    prompter.close();
    return 0;
  }

  let memoryText = '';
  if (!opts.skipMemory) {
    const mem = await runStage(ctx, { label: '01-memory', agent: 'memory', prompt: memoryPrompt });
    record('01-memory', 'memory', mem);
    memoryText = mem.text;
    if (!mem.ok) { log('LOI: chang memory that bai (exit ' + mem.exitCode + '), dung pipeline.'); prompter.close(); return 1; }
  } else {
    log('[01-memory] bo qua theo --skip-memory');
  }
  const memoryExcerpt = memoryText ? memoryText.slice(0, 4000) : '(da bo qua chang memory)';

  const analysisPrompt = [
    'Phan tich tinh nang sau cho repo ' + root + '.',
    'Muc tieu nguyen van cua nguoi dung: ' + opts.feature,
    'Ban tin context tu @memory (do orchestrator nap truoc):\n' + memoryExcerpt,
    'Yeu cau: trai dung bao cao 10 muc cua ban (SAD delta + UseCase + Design + KE HOACH + BO TEST CASES va DoD), uu tien codegraph, neu ro cho SAD/code lech, khong sua code san pham.',
    'XUAT FILE BAT BUOC: ghi bao cao vao ' + rel(analysisReport) + ' va bo test cases tach rieng vao ' + rel(testCasesFile) + ' (TC-01..., co truy vet UC/AC, loai, P0/P1/P2, tien dieu kien, cac buoc, ket qua mong doi).',
    'Cuoi bao cao ghi ro: duong dan 2 file da xuat, so TC theo P0/P1/P2, cac cau hoi can chot.',
  ].join('\n');

  let analysis = await runStage(ctx, { label: '02-analysis', agent: 'analysis', prompt: analysisPrompt });
  record('02-analysis', 'analysis', analysis);
  if (!analysis.ok) { log('LOI: chang analysis that bai, dung pipeline.'); prompter.close(); return 1; }

  for (let editRound = 0; ; editRound++) {
    const gate = await prompter.choice('Chot thiet ke (analysis)', [
      { key: 'approve', label: 'Duyet thiet ke, di tiep sang plan/code' },
      { key: 'edit', label: 'Chinh sua thiet ke (nhap noi dung can sua)' },
      { key: 'stop', label: 'Dung tai day' },
    ], 'approve');
    if (gate === 'stop') { decisions.push('Dung o Cong 1 sau analysis'); await finish(ctx, stages, decisions, planFile, 'STOPPED_AT_DESIGN_GATE', 3); prompter.close(); return 3; }
    if (gate === 'approve') { decisions.push('Duyet thiet ke tu bao cao analysis (Cong 1)'); break; }
    if (editRound >= 2) { log('Qua 2 lan sua thiet ke, dung pipeline.'); await finish(ctx, stages, decisions, planFile, 'STOPPED_TOO_MANY_DESIGN_EDITS', 3); prompter.close(); return 3; }
    const note = await prompter.text('Noi dung can sua thiet ke');
    decisions.push('Yeu cau sua thiet ke vong ' + (editRound + 1) + ': ' + note);
    analysis = await runStage(ctx, {
      label: '02b-analysis-edit' + (editRound + 1), agent: 'analysis', sessionId: analysis.sessionId,
      prompt: 'Sua bao cao phan tich theo ghi chu sau cua nguoi dung, giu nguyen cau truc 10 muc va cap nhat ca file bao cao + file test-cases da xuat neu noi dung doi: ' + note,
    });
    record('02b-analysis-edit' + (editRound + 1), 'analysis', analysis);
    if (!analysis.ok) { log('LOI: chang sua thiet ke that bai.'); prompter.close(); return 1; }
  }

  const hasTestCasesFile = await exists(testCasesFile);
  const tcSource = hasTestCasesFile ? rel(testCasesFile) : '(muc Test cases trong ' + rel(analysis.outPath) + ' do script luu; analysis chua xuat file test-cases rieng)';
  const decisionBlock = decisions.length ? decisions.map((d) => '- ' + d).join('\n') : '- (khong co quyet dinh rieng nao ngoai bao cao analysis)';

  const devPlanPrompt = [
    'Lap plan cho tinh nang o repo ' + root + '.',
    'Muc tieu: ' + opts.feature,
    'Nguon phan tich: ' + rel(analysisReport) + ' (neu co) va ' + tcSource + '. Hay doc cac file nay truoc.',
    'QuyET DINH DA CHOT (khong hoi lai):\n' + decisionBlock,
    'Trai dung quy trinh cua ban: tao/cap nhat ' + rel(planFile) + ' voi muc tieu, hien trang path:line, thiet ke DB/API/UI, bang thay doi theo file, thu tu thuc hien, kiem chung, rui ro, DoD, nhat ky.',
    'PHA A: CHI LAP PLAN. Tuyet doi chua sua source, chua commit. Dung lai o bao cao: duong dan plan + tom tat bang file thay doi.',
  ].join('\n');

  let dev = await runStage(ctx, { label: '03-development-plan', agent: 'development', prompt: devPlanPrompt });
  record('03-development-plan', 'development', dev);
  if (!dev.ok) { log('LOI: chang lap plan that bai.'); prompter.close(); return 1; }

  for (let editRound = 0; ; editRound++) {
    const gate = await prompter.choice('Duyet plan (' + rel(planFile) + ')', [
      { key: 'approve', label: 'Duyet plan, cho code theo plan' },
      { key: 'edit', label: 'Yeu cau sua plan (nhap noi dung can sua)' },
      { key: 'stop', label: 'Dung tai day' },
    ], 'approve');
    if (gate === 'stop') { decisions.push('Dung o Cong 2 sau lap plan'); await finish(ctx, stages, decisions, planFile, 'STOPPED_AT_PLAN_GATE', 3); prompter.close(); return 3; }
    if (gate === 'approve') { decisions.push('Duyet plan ' + rel(planFile) + ' (Cong 2)'); break; }
    if (editRound >= 2) { log('Qua 2 lan sua plan, dung pipeline.'); await finish(ctx, stages, decisions, planFile, 'STOPPED_TOO_MANY_PLAN_EDITS', 3); prompter.close(); return 3; }
    const note = await prompter.text('Noi dung can sua plan');
    decisions.push('Yeu cau sua plan vong ' + (editRound + 1) + ': ' + note);
    dev = await runStage(ctx, {
      label: '03b-development-plan-edit' + (editRound + 1), agent: 'development', sessionId: dev.sessionId,
      prompt: 'Sua plan tai ' + rel(planFile) + ' theo ghi chu sau, van CHI SUA PLAN khong chua sua source: ' + note + '\nBao cao lai tom tat thay doi plan.',
    });
    record('03b-development-plan-edit' + (editRound + 1), 'development', dev);
    if (!dev.ok) { log('LOI: chang sua plan that bai.'); prompter.close(); return 1; }
  }

  const devCodePrompt = [
    'Plan da duoc nguoi dung duyet tai ' + rel(planFile) + '. Code theo dung plan do (doc lai plan truoc khi code).',
    'QuyET DINH DA CHOT (khong hoi lai):\n' + decisionBlock,
    'Sau moi buoc danh dau checklist + nhat ky trong plan; chay lint neu co + typecheck + build; ra DoD.',
    'CHANG NAY KHONG tu hoi commit/push va KHONG tu goi QA: dung o verify, bao cao file da doi (path:line), ket qua lenh, gia dinh/phan bo lai, viec can lam tay.',
  ].join('\n');
  let devCode = await runStage(ctx, { label: '04-development-code', agent: 'development', sessionId: dev.sessionId, prompt: devCodePrompt });
  dev = devCode;
  record('04-development-code', 'development', devCode);
  if (!devCode.ok) { log('LOI: chang code that bai.'); await finish(ctx, stages, decisions, planFile, 'FAILED_DEVELOPMENT', 1, {}); prompter.close(); return 1; }

  let fixRounds = 0;
  let verify = opts.skipSelfVerify ? { ok: true, results: [] } : await selfVerify(ctx);
  while (!verify.ok && fixRounds < opts.maxFixRounds) {
    fixRounds++;
    const failedNames = verify.results.filter((r) => !r.ok).map((r) => r.name).join(', ');
    const fix = await runStage(ctx, {
      label: '04b-development-fixverify' + fixRounds, agent: 'development', sessionId: dev.sessionId,
      prompt: 'Script tu verify thay cac lenh sau FAIL: ' + failedNames + '. Log chi tiet trong ' + rel(path.join(runDir, 'verify-typecheck.log')) + ' va verify-build.log cung thu muc. Sua loi toi thieu dung pham vi, khong mo rong, chay lai lint/typecheck/build bao cao ket qua, cap nhat nhat ky plan. Van khong commit va khong goi QA o chang nay.',
    });
    dev = fix;
    record('04b-development-fixverify' + fixRounds, 'development', fix, 'fix verify ' + failedNames);
    if (!fix.ok) break;
    verify = await selfVerify(ctx);
  }
  if (!verify.ok) {
    log('LOI: tu verify van FAIL sau ' + fixRounds + ' vong sua, dung truoc QA.');
    await finish(ctx, stages, decisions, planFile, 'FAILED_SELF_VERIFY', 1, { verify, fixRounds });
    prompter.close();
    return 1;
  }

  if (!opts.seen.has('qa-writes') && !opts.nonInteractive && opts.qaWrites !== 'skip') {
    const writesChoice = await prompter.choice('QA co chay cac TC ghi du lieu that khong?', [
      { key: 'full', label: 'Chay day du (chi bang tai khoan test trong tien dieu kien TC)' },
      { key: 'read-only', label: 'Chi chay phan khong ghi, TC ghi de Blocked' },
      { key: 'skip', label: 'Bo qua chang QA' },
    ], 'full');
    opts.qaWrites = writesChoice;
    decisions.push('Cong ghi du lieu truoc QA: ' + writesChoice);
  }

  let qaVerdict = 'SKIPPED';
  if (opts.qaWrites !== 'skip') {
    for (let qaRound = 1; ; qaRound++) {
      const qa = await runStage(ctx, {
        label: '05-qa-round' + qaRound, agent: 'qa-verification',
        prompt: [
          'Chay bo test cases cho tinh nang tai repo ' + root + '.',
          'Nguon test cases: ' + tcSource + '. Plan: ' + rel(planFile) + '.',
          opts.qaWrites === 'read-only'
            ? 'Pham vi duoc chot: CHI chay phan khong ghi du lieu; TC nao ghi du lieu that thi ghi Blocked, khong tu thuc hien.'
            : 'Pham vi duoc chot: chay day du; thao tac ghi chi thuc hien dung tien dieu kien/tai khoan test ghi trong TC.',
          'Chay theo dung quy trinh cua ban (typecheck/build, API local, Playwright MCP background tren localhost tu quan dev server), xuat bao cao vao ' + rel(qaReport) + ' va tra bang ket qua tung TC + ket luan PASS/PASS CO DIEU KIEN/FAIL/BLOCKED ro rang. Khong sua code.',
        ].join('\n'),
      });
      record('05-qa-round' + qaRound, 'qa-verification', qa);
      if (!qa.ok) { qaVerdict = 'UNKNOWN'; break; }
      let qaText = qa.text;
      if (await exists(qaReport)) { try { qaText = await readFile(qaReport, 'utf8'); } catch { /* dung text tra ve */ } }
      qaVerdict = parseQaVerdict(qaText);
      if (qaVerdict !== 'FAIL') break;
      if (fixRounds >= opts.maxFixRounds) { log('QA van FAIL sau ' + fixRounds + ' vong sua toi da dung.'); break; }
      fixRounds++;
      const fix = await runStage(ctx, {
        label: '05b-development-fixqa' + qaRound, agent: 'development', sessionId: dev.sessionId,
        prompt: 'Bao cao QA tai ' + rel(qaReport) + ' (chi tiet tung TC Fail trong do) va output QA logic tai ' + rel(qa.outPath) + '. Sua cac loi Fail P0/P1 toi thieu dung pham vi, khong mo rong tinh nang, chay lai lint/typecheck/build, cap nhat nhat ky plan. Khong commit, khong tu goi QA lai (orchestrator se goi vong moi).',
      });
      dev = fix;
      record('05b-development-fixqa' + qaRound, 'development', fix, 'sua loi QA');
      if (!fix.ok) { qaVerdict = 'FAIL'; break; }
      if (!opts.skipSelfVerify) {
        verify = await selfVerify(ctx);
        while (!verify.ok && fixRounds < opts.maxFixRounds) {
          fixRounds++;
          const fix2 = await runStage(ctx, {
            label: '05c-development-fixverify' + fixRounds, agent: 'development', sessionId: dev.sessionId,
            prompt: 'Tu verify sau khi sua QA van FAIL. Doc log trong ' + rel(runDir) + ' cac file verify-*.log, sua toi thieu, chay lai lint/typecheck/build, cap nhat nhat ky plan. Khong commit/QA.',
          });
          dev = fix2;
          record('05c-development-fixverify' + fixRounds, 'development', fix2);
          if (!fix2.ok) break;
          verify = await selfVerify(ctx);
        }
        if (!verify.ok) { qaVerdict = 'FAIL'; break; }
      }
    }
  }

  const qaPassed = ['PASS', 'CONDITIONAL', 'SKIPPED'].includes(qaVerdict);
  const overallOk = verify.ok && qaPassed;
  let commitChoice = 'none';
  let commitInfo = '';
  if (overallOk) {
    if (opts.commit === 'ask' && !opts.nonInteractive) {
      commitChoice = await prompter.choice('Commit/push sau verify + QA', [
        { key: 'push', label: 'Commit + push ngay' },
        { key: 'local', label: 'Chi commit local, chua push' },
        { key: 'none', label: 'Chua commit, giu working tree' },
      ], 'push');
    } else if (opts.commit === 'ask') {
      commitChoice = 'none';
      log('[gate] non-interactive va --commit=ask -> khong commit (dat --commit=push|local neu muon).');
    } else {
      commitChoice = opts.commit;
    }
    decisions.push('Cong commit: ' + commitChoice);
    if (commitChoice === 'push' || commitChoice === 'local') {
      const commitRun = await runStage(ctx, {
        label: '06-development-commit', agent: 'development', sessionId: dev.sessionId,
        prompt: 'Nguoi dung da dong y o cong commit cua orchestrator: ' + (commitChoice === 'push' ? 'COMMIT + PUSH.' : 'CHI COMMIT LOCAL, chua push.') + ' Hay stage dung cac file cua feature nay trong plan ' + rel(planFile) + ' (khong git add -A khi con thay doi cua feature khac chua commit), commit message theo phong cach repo, chi push neu la PUSH, roi bao cao commit hash + ket qua git status. Khong lam gi them.',
      });
      dev = commitRun;
      record('06-development-commit', 'development', commitRun, commitChoice);
      commitInfo = commitRun.text.slice(0, 3000);
    }
  } else {
    log('[gate] bo qua commit vi verify/QA chua dat (verify ok=' + verify.ok + ', QA=' + qaVerdict + ').');
  }

  const finalStatus = overallOk ? (qaVerdict === 'SKIPPED' ? 'PASSED_QA_SKIPPED' : 'PASSED') : 'FAILED';
  const exitCode = overallOk ? 0 : 1;
  if (!opts.skipMemory) {
    const memRec = await runStage(ctx, {
      label: '07-memory-record', agent: 'memory',
      prompt: 'ghi phien: Orchestrator code-first scripts/orchestrate.mjs cho tinh nang "' + opts.feature + '" (slug ' + slug + '). Project: ' + root + '. Ket qua tung chang: ' + stages.map((s) => s.label + '(' + (s.ok ? 'ok' : 'loi') + ')').join(', ') + '. Tu verify: ' + (verify.ok ? 'dat' : 'FAIL') + '. QA: ' + qaVerdict + '. Commit: ' + commitChoice + '. Plan: ' + rel(planFile) + '. Bao cao QA: ' + rel(qaReport) + '. Viec con treo: xem SUMMARY trong ' + rel(runDir) + '. Hay tu cap nhat sessions.md/state.md theo quy uoc cua ban, khong ghi secret.',
    });
    record('07-memory-record', 'memory', memRec);
  }
  await finish(ctx, stages, decisions, planFile, finalStatus, exitCode, { verify, qaVerdict, fixRounds, commitChoice, commitInfo });
  prompter.close();
  return exitCode;
}

async function finish(ctx, stages, decisions, planFile, status, exitCode, extra = {}) {
  const verifyLines = extra.verify
    ? extra.verify.results.map((r) => '- ' + r.name + ': ' + (r.ok ? 'PASS' : 'FAIL')).join('\n')
    : '- (khong co du lieu tu verify)';
  const lines = [
    '# Orchestrator summary — ' + ctx.slug,
    '',
    '- Trang thai: ' + status + ' (exit ' + exitCode + ')',
    '- Slug: ' + ctx.slug,
    '- Plan: ' + path.relative(ctx.root, planFile),
    '- QA verdict: ' + (extra.qaVerdict || '(chua chay)'),
    '- So vong sua da dung: ' + (extra.fixRounds ?? 0),
    '- Commit: ' + (extra.commitChoice || '(khong doc)'),
    '',
    '## Bang chang',
    '',
    '| Chang | Agent | Model | Ket qua | Artefact |',
    '|---|---|---|---|---|',
    ...stages.map((s) => '| ' + s.label + ' | ' + s.agent + ' | ' + s.model + ' | ' + (s.ok === null ? '?' : s.ok ? 'ok' : 'LOI') + ' | ' + (s.out || '') + ' |'),
    '',
    '## Quyet dinh da chot',
    '',
    ...(decisions.length ? decisions.map((d) => '- ' + d) : ['- (khong co)']),
    '',
    '## Tu verify (script chay truc tiep)',
    '',
    verifyLines,
    '',
    '## Commit info (neu co)',
    '',
    extra.commitInfo || '(khong commit)',
    '',
    '## Viec tay con treo (script khong tu lam)',
    '',
    '- Chay cac file SQL chua chay trong Supabase SQL editor neu plan yeu cau.',
    '- Dat env thieu (neu co) va tai khoan test cho cac TC bi Blocked.',
    '- Push/kiem tra Render deploy neu commit chua push hoac chua xac nhan.',
    '',
  ];
  const summaryPath = path.join(ctx.runDir, 'SUMMARY.md');
  await writeFile(summaryPath, lines.join('\n'), 'utf8');
  console.log(lines.join('\n'));
  console.error('[orchestrator] SUMMARY: ' + path.relative(ctx.root, summaryPath) + ' (exit ' + exitCode + ')');
}

const exitCode = await main(process.argv.slice(2));
process.exitCode = exitCode;



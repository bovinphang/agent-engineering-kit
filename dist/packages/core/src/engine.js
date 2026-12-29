import { teamEnabled, teamGate, syncTeam } from './team.js';
import { appendFile, mkdir, readFile, writeFile, lstat, readlink } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { basename, join, resolve } from 'node:path';
import { exists, listJsonFiles, now, pathOf, readJson, readTextOrEmpty, sha256, withLock, writeAtomic } from './io.js';
import { parseTechnologyProfileConfig, profileConfigPath as CONFIG } from './technology-profiles.js';
import { auditPaths, validateContracts, validateSpec } from './validation.js';
export const STAGES = ['requirements', 'spec', 'design', 'plan', 'implement', 'verify', 'review', 'deliver', 'learn'];
const STATE = '.ai-engineering/state.json';
const PROJECT_DIRS = ['.ai-engineering/evidence', '.ai-engineering/prompts', 'docs/01-requirements', 'docs/02-product-design', 'docs/03-architecture', 'docs/04-database', 'docs/05-api', 'docs/06-tasks/contracts', 'docs/07-verification', 'docs/08-reviews', 'docs/09-delivery', 'docs/10-feedback'];
const artifactPaths = { requirements: 'docs/01-requirements/analysis.md', spec: 'docs/01-requirements/spec.md', design: 'docs/03-architecture/design.md', deliver: 'docs/09-delivery/acceptance.md', learn: 'docs/10-feedback/lessons.md' };
function configFor(kind, risk) { return { schemaVersion: '1.0', projectKind: kind, riskProfile: risk, autonomy: 'L1', runner: 'local', technologyProfiles: [], customRules: [] }; }
export async function initProject(root, options = {}) {
    if (options.risk && !['basic', 'standard', 'regulated'].includes(options.risk))
        throw new Error(`Unsupported risk profile: ${options.risk}`);
    if (options.kind && !['greenfield', 'feature'].includes(options.kind))
        throw new Error(`Unsupported project kind: ${options.kind}`);
    const base = resolve(root);
    const actions = [];
    // Existing nested symlinks are never a safe place to initialize project-owned assets.
    for (const rel of [...PROJECT_DIRS, CONFIG, '.ai-engineering/.evidence-key']) {
        let current = base;
        for (const part of rel.split('/')) {
            current = join(current, part);
            try {
                if ((await lstat(current)).isSymbolicLink())
                    throw new Error(`Unsafe symlink in initialization path: ${rel}`);
            }
            catch (err) {
                if (err.code !== 'ENOENT')
                    throw err;
            }
        }
    }
    const cfg = pathOf(base, CONFIG);
    for (const d of PROJECT_DIRS)
        if (!await exists(pathOf(base, d)))
            actions.push(`mkdir ${d}`);
    if (!await exists(cfg))
        actions.push(`create ${CONFIG}`);
    if (!options.dryRun) {
        for (const d of PROJECT_DIRS)
            await mkdir(pathOf(base, d), { recursive: true });
        if (!await exists(cfg))
            await writeAtomic(cfg, JSON.stringify(configFor(options.kind ?? 'greenfield', options.risk ?? 'standard'), null, 2) + '\n');
        const secret = pathOf(base, '.ai-engineering/.evidence-key');
        if (!await exists(secret))
            await writeFile(secret, randomBytes(32), { mode: 0o600, flag: 'wx' });
        const ignore = pathOf(base, '.ai-engineering/.gitignore');
        if (!await exists(ignore))
            await writeFile(ignore, 'state.json\nevents.ndjson\nevidence/\nagent-runs/\n.evidence-key\n.lock\n');
    }
    return { actions, conflicts: [] };
}
async function loadConfig(root) { return readJson(pathOf(root, CONFIG)); }
async function loadState(root) { return readJson(pathOf(root, STATE)); }
async function store(root, s, event) {
    s.updatedAt = now();
    await writeAtomic(pathOf(root, STATE), JSON.stringify(s, null, 2) + '\n');
    await appendFile(pathOf(root, '.ai-engineering/events.ndjson'), JSON.stringify({ at: s.updatedAt, runId: s.id, stage: s.currentStage, event }) + '\n');
}
async function update(root, event, fn) {
    return withLock(root, async () => { const s = await loadState(root); const result = await fn(s); await store(root, s, event); return result; });
}
export async function startRun(root, goal, mode) {
    if (!goal?.trim())
        throw new Error('Please provide a requirement, e.g. aek start "Build a leave management system"');
    return withLock(root, async () => {
        if (await exists(pathOf(root, STATE)))
            throw new Error('A run already exists. Use resume, or backup the state before starting a different run');
        const cfg = await loadConfig(root);
        const statuses = Object.fromEntries(STAGES.map((stage, i) => [stage, i === 0 ? 'active' : 'pending']));
        const s = { schemaVersion: '1.0', id: randomUUID(), goal: goal.trim(), mode: mode ?? (cfg.projectKind === 'feature' ? 'feature' : 'greenfield'), currentStage: 'requirements', stageStatus: statuses, artifactHashes: {}, questions: [], evidence: [], reviews: [], approvals: [], updatedAt: now() };
        await store(root, s, 'run_started');
        const goalFile = pathOf(root, 'docs/01-requirements/original-request.md');
        if (!await exists(goalFile))
            await writeFile(goalFile, `# 原始需求\n\n${s.goal}\n`);
        return s;
    });
}
export async function resume(root) { return getStatus(root); }
async function hashArtifact(root, stage) {
    if (stage === 'plan') {
        const files = await listJsonFiles(pathOf(root, 'docs/06-tasks/contracts'));
        return sha256((await Promise.all(files.map(async (f) => basename(f) + ':' + sha256(await readFile(f))))).join('\n'));
    }
    const file = artifactPaths[stage];
    return file ? sha256(await readTextOrEmpty(pathOf(root, file))) : '';
}
async function refreshStaleness(root, s) {
    for (const stage of STAGES) {
        const saved = s.artifactHashes[stage];
        if (!saved)
            continue;
        const actual = await hashArtifact(root, stage);
        if (saved !== actual) {
            const start = STAGES.indexOf(stage);
            for (const x of STAGES.slice(start)) {
                if (x !== stage)
                    s.stageStatus[x] = 'stale';
                else
                    s.stageStatus[x] = 'active';
            }
            s.currentStage = stage;
            for (const x of STAGES.slice(start))
                delete s.artifactHashes[x];
            s.evidence = [];
            s.reviews = [];
            return true;
        }
    }
    return false;
}
export async function getStatus(root) {
    return withLock(root, async () => {
        const s = await loadState(root);
        if (await refreshStaleness(root, s))
            await store(root, s, 'upstream_changed_invalidated');
        else if (refreshReviewProfileStaleness(root, s))
            await store(root, s, 'review_profiles_changed_invalidated');
        return s;
    });
}
export async function addQuestion(root, input) {
    if (!/^DEC-[A-Z0-9-]+$/.test(input.id) || !input.question || !STAGES.includes(input.phase))
        throw new Error('Invalid question ID / text / phase');
    if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 4 || input.options.some(x => !x.id || !x.label || !x.reason))
        throw new Error('Provide 2–4 options with labels and reasons');
    return update(root, 'question_added', async (s) => {
        if (s.questions.some(q => q.id === input.id))
            throw new Error(`Duplicate question ${input.id}`);
        s.questions.push(input);
        return input;
    });
}
export async function recordAnswer(root, id, answer, actor) {
    if (actor !== 'human')
        throw new Error('Only an explicit human decision can resolve a blocking question');
    return update(root, 'question_answered', async (s) => {
        const q = s.questions.find(q => q.id === id);
        if (!q)
            throw new Error(`Unknown question ${id}`);
        if (!q.options.some(o => o.id === answer))
            throw new Error('Answer must match one of the option IDs');
        q.answer = answer;
        q.answered_by = actor;
        q.answered_at = now();
        return q;
    });
}
export async function approve(root, stage, actor) {
    if (!STAGES.includes(stage) || !actor.trim())
        throw new Error('Invalid approval');
    return update(root, 'stage_approved', async (s) => { s.approvals.push({ stage, actor, at: now() }); });
}
export async function loadContracts(root) {
    const files = await listJsonFiles(pathOf(root, 'docs/06-tasks/contracts'));
    return Promise.all(files.map((readJson)));
}
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 }).trim();
const gitSha = (root) => {
    try {
        const sha = git(root, ['rev-parse', 'HEAD']);
        if (!/^[a-f0-9]{40}$/.test(sha))
            throw Error();
        return sha;
    }
    catch {
        throw new Error('Git repository must contain at least one commit before verification');
    }
};
function allowPostVerificationDocument(file) {
    return file.startsWith('.ai-engineering/') || file.startsWith('docs/09-delivery/') || file.startsWith('docs/10-feedback/');
}
function sourceTreeHash(root, commit = 'HEAD') {
    const entries = git(root, ['ls-tree', '-r', '-z', commit]).split('\0').filter(Boolean)
        .filter(line => !allowPostVerificationDocument(line.split('\t').slice(1).join('\t')));
    return sha256(entries.join('\0'));
}
function isAncestor(root, commit, head = 'HEAD') {
    if (!/^[a-f0-9]{40}$/.test(commit))
        return false;
    try {
        execFileSync('git', ['merge-base', '--is-ancestor', commit, head], { cwd: root, stdio: 'ignore', timeout: 10000 });
        return true;
    }
    catch {
        return false;
    }
}
function reviewProfilesMatch(root, head) {
    const selections = new Map();
    function selection(commit) {
        const cached = selections.get(commit);
        if (cached !== undefined)
            return cached;
        const entry = git(root, ['ls-tree', commit, '--', CONFIG]);
        const path = `${commit}:${CONFIG}`;
        if (entry && !/^100(?:644|755) blob /.test(entry))
            throw new Error(`Unsafe project configuration path (expected a regular file): ${path}`);
        const ids = entry ? parseTechnologyProfileConfig(git(root, ['show', path]), path).ids : [];
        const ordered = JSON.stringify(ids);
        selections.set(commit, ordered);
        return ordered;
    }
    return commit => commit === head || selection(commit) === selection(head);
}
function refreshReviewProfileStaleness(root, s) {
    if (s.currentStage !== 'deliver' || !s.reviews.length)
        return false;
    const head = gitSha(root);
    const profilesMatch = reviewProfilesMatch(root, head);
    if (!s.reviews.some(r => r.commitSha !== head && isAncestor(root, r.commitSha, head) && !profilesMatch(r.commitSha)))
        return false;
    s.currentStage = 'review';
    s.stageStatus.review = 'active';
    s.stageStatus.deliver = 'stale';
    s.approvals = s.approvals.filter(approval => approval.stage !== 'deliver');
    return true;
}
function dirtyPaths(root) {
    return git(root, ['status', '--porcelain=v1', '-z', '-uall']).split('\0')
        .filter(x => x.trim() && !allowPostVerificationDocument(x.slice(3)));
}
async function worktreeHash(root) {
    // Include content hashes for untracked files, not merely their names.
    const status = dirtyPaths(root);
    const diff = git(root, ['diff', 'HEAD', '--binary', '--', '.', ':!docs/09-delivery', ':!docs/10-feedback', ':!.ai-engineering']);
    const untracked = {};
    for (const line of status) {
        if (!line.startsWith('?? '))
            continue;
        const rel = line.slice(3);
        const full = pathOf(root, rel);
        try {
            untracked[rel] = (await lstat(full)).isSymbolicLink() ? sha256(await readlink(full)) : sha256(await readFile(full));
        }
        catch {
            untracked[rel] = 'UNREADABLE_OR_CHANGED';
        }
    }
    return sha256(JSON.stringify({ status, diff, untracked }));
}
const payload = (e) => JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'signature')));
async function sign(root, e) { const key = await readFile(pathOf(root, '.ai-engineering/.evidence-key')); return createHmac('sha256', key).update(payload(e)).digest('hex'); }
async function validEvidence(root, e) {
    try {
        const expected = await sign(root, e);
        return e.exitCode === 0 && /^[0-9a-f]{64}$/.test(e.signature) && timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(e.signature, 'hex'));
    }
    catch {
        return false;
    }
}
async function checkVerification(root, s) {
    const tasks = await loadContracts(root);
    const spec = await readTextOrEmpty(pathOf(root, 'docs/01-requirements/spec.md'));
    const report = validateContracts(tasks, spec);
    if (!report.ok)
        throw new Error('Contract validation failed: ' + report.errors.join('; '));
    const tree = await worktreeHash(root);
    const codeHash = sourceTreeHash(root);
    const specHash = sha256(spec);
    const dirty = dirtyPaths(root);
    if (dirty.length)
        throw new Error('Verification evidence invalid: working tree has uncommitted changes');
    for (const task of tasks) {
        const matching = s.evidence.filter(e => e.taskId === task.id && isAncestor(root, e.commitSha) && e.sourceTreeHash === codeHash && e.worktreeHash === tree && e.contractHash === sha256(JSON.stringify(task)) && e.specHash === specHash);
        for (const command of task.verification.commands) {
            const cmd = [...matching].reverse().find(e => JSON.stringify(e.command) === JSON.stringify(command));
            if (!cmd || !await validEvidence(root, cmd))
                throw new Error(`Verification evidence missing, stale, or signature invalid for ${task.id}: ${command.join(' ')}`);
            const actualLog = await readTextOrEmpty(pathOf(root, cmd.logPath));
            if (sha256(actualLog) !== cmd.outputHash)
                throw new Error(`Verification evidence log modified for ${task.id}`);
        }
    }
}
function getCommitChangedPaths(root) {
    try {
        return git(root, ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']).split('\n').filter(Boolean);
    }
    catch {
        return [];
    }
}
function sanitize(text) {
    return text.replace(/(password|token|secret|api[_-]?key)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
        .replace(/(Authorization:\s*Bearer\s+)\S+/gi, '$1[REDACTED]');
}
async function execute(root, argv, ms = 30000) {
    return new Promise(resolveResult => {
        const child = spawn(argv[0], argv.slice(1), { cwd: root, env: { ...process.env, CI: 'true' }, shell: false, windowsHide: true });
        let output = '';
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            output += `\nCommand timed out after ${ms} ms\n`;
            child.kill('SIGKILL');
            // Descendants can keep these pipes open after the direct child exits.
            child.stdout?.destroy();
            child.stderr?.destroy();
        }, ms);
        const absorb = (x) => { if (output.length < 128000)
            output += x.toString().slice(0, 128000 - output.length); };
        child.stdout?.on('data', absorb);
        child.stderr?.on('data', absorb);
        child.on('error', (err) => { output += '\n' + err.message; });
        child.once('close', (code, signal) => {
            clearTimeout(timer);
            resolveResult({ exitCode: timedOut || signal ? 124 : (code ?? 127), output: sanitize(output) });
        });
    });
}
export async function verifyTasks(root, options = {}) {
    if (!options.allowExec)
        throw new Error('Execution requires explicit --allow-exec approval; commands come from task contracts');
    const s = await getStatus(root);
    if (s.currentStage !== 'verify')
        throw new Error('Must be in verify stage');
    const tasks = await loadContracts(root);
    const spec = await readTextOrEmpty(pathOf(root, 'docs/01-requirements/spec.md'));
    const report = validateContracts(tasks, spec);
    if (!report.ok)
        throw new Error(report.errors.join('; '));
    const head = gitSha(root);
    const dirty = dirtyPaths(root);
    if (dirty.length)
        throw new Error('Verification requires a clean, committed working tree; commit all docs and task changes first: ' + dirty.map(x => x.slice(3)).join(', '));
    const tree = await worktreeHash(root);
    const changed = getCommitChangedPaths(root);
    for (const task of tasks) {
        const forbidden = auditPaths(task, changed);
        if (forbidden.length)
            throw new Error(`${task.id}: changed files outside task scope: ${forbidden.join(', ')}`);
    }
    const results = [];
    for (const task of tasks) {
        for (const command of task.verification.commands) {
            const startedAt = now();
            const result = await execute(root, command, task.verification.timeout_ms);
            const finishedAt = now();
            const id = randomUUID();
            const logPath = `.ai-engineering/evidence/${id}.log`;
            await writeAtomic(pathOf(root, logPath), result.output);
            const evidence = { id, taskId: task.id, command, commitSha: head, sourceTreeHash: sourceTreeHash(root), worktreeHash: tree, contractHash: sha256(JSON.stringify(task)), specHash: sha256(spec), exitCode: result.exitCode, outputHash: sha256(result.output), logPath, startedAt, finishedAt, signature: '' };
            evidence.signature = await sign(root, evidence);
            await update(root, 'verification_executed', async (s) => { s.evidence.push(evidence); });
            results.push({ taskId: task.id, command: command.join(' '), exitCode: result.exitCode });
        }
    }
    return { passed: results.every(x => x.exitCode === 0), results };
}
export async function submitReview(root, review, expectedCommitSha) {
    const tasks = await loadContracts(root);
    const task = tasks.find(t => t.id === review.task_id);
    if (!task)
        throw new Error(`Unknown task ${review.task_id}`);
    if (review.reviewer_id === task.implementer.id || review.context_id === task.implementer.context_id || !review.reviewer_id || !review.context_id || !review.source)
        throw new Error('Independent reviewer and separate context are required');
    if (review.findings.some(x => ['critical', 'high'].includes(x.severity.toLowerCase()) && x.status !== 'closed'))
        throw new Error('Unresolved high/critical review finding');
    if (!['new-session', 'external-agent', 'ci'].includes(review.source))
        throw new Error('Review must declare an independent external context');
    await getStatus(root);
    return update(root, 'review_submitted', async (state) => {
        if (state.currentStage !== 'review')
            throw new Error('Review is only accepted in review stage');
        await checkVerification(root, state);
        const commitSha = gitSha(root);
        if (expectedCommitSha !== undefined && commitSha !== expectedCommitSha)
            throw new Error('Project HEAD changed during independent review; rerun the review for the current commit');
        const data = { taskId: task.id, reviewerId: review.reviewer_id, contextId: review.context_id, source: review.source, findings: review.findings, commitSha, sourceTreeHash: sourceTreeHash(root, commitSha), at: now() };
        state.reviews = state.reviews.filter(x => x.taskId !== data.taskId);
        state.reviews.push(data);
        return data;
    });
}
async function checkReviews(root, s) {
    await checkVerification(root, s);
    const tasks = await loadContracts(root);
    const head = gitSha(root);
    const codeHash = sourceTreeHash(root, head);
    const profilesMatch = reviewProfilesMatch(root, head);
    for (const task of tasks) {
        const review = s.reviews.find(r => r.taskId === task.id && r.sourceTreeHash === codeHash && r.reviewerId !== task.implementer.id && r.contextId !== task.implementer.context_id && !r.findings.some(f => ['critical', 'high'].includes(f.severity.toLowerCase()) && f.status !== 'closed') && isAncestor(root, r.commitSha, head) && profilesMatch(r.commitSha));
        if (!review)
            throw new Error(`Independent review missing or stale for ${task.id}`);
    }
}
async function readiness(root, s, team) {
    const reasons = [];
    if (s.currentStage !== 'deliver')
        reasons.push('Not at deliver stage');
    try {
        await checkReviews(root, s);
    }
    catch (err) {
        reasons.push(err.message);
    }
    if (!(await readTextOrEmpty(pathOf(root, 'docs/09-delivery/acceptance.md'))).trim())
        reasons.push('Missing acceptance.md');
    const cfg = await loadConfig(root);
    if (cfg.riskProfile === 'regulated' && !s.approvals.some(a => a.stage === 'deliver'))
        reasons.push('Regulated project requires explicit deliver approval');
    if (team && teamEnabled()) {
        const gate = await teamGate(root, s);
        if (!gate.ok)
            reasons.push(...(gate.reasons.length ? gate.reasons : ['Team approval required']));
    }
    return { ok: !reasons.length, reasons };
}
export async function canDeliver(root) {
    return readiness(root, await getStatus(root), true);
}
export async function syncCandidate(root, ciRunId, sequence, version, implementers) {
    const s = await getStatus(root);
    return syncTeam(root, s, (await readiness(root, s, false)).ok, ciRunId, sequence, version, implementers);
}
export async function advance(root) {
    await getStatus(root); // Detect stale inputs before transition.
    return update(root, 'stage_advanced', async (s) => {
        const stage = s.currentStage;
        const unanswered = s.questions.filter(q => q.phase === stage && q.blocking && !q.answer);
        if (unanswered.length)
            throw new Error(`Blocking decisions unresolved: ${unanswered.map(q => q.id).join(', ')}`);
        if (stage === 'requirements') {
            if (!(await readTextOrEmpty(pathOf(root, artifactPaths.requirements))).trim())
                throw new Error('Missing or empty docs/01-requirements/analysis.md');
        }
        else if (stage === 'spec') {
            const spec = await readTextOrEmpty(pathOf(root, artifactPaths.spec));
            if (!spec)
                throw new Error('Missing spec.md');
            const result = validateSpec(spec);
            if (!result.ok)
                throw new Error(result.errors.join('; '));
        }
        else if (stage === 'design') {
            if (!(await readTextOrEmpty(pathOf(root, artifactPaths.design))).trim())
                throw new Error('Missing or empty design.md');
        }
        else if (stage === 'plan') {
            const tasks = await loadContracts(root);
            const spec = await readTextOrEmpty(pathOf(root, artifactPaths.spec));
            const result = validateContracts(tasks, spec);
            if (!result.ok)
                throw new Error(result.errors.join('; '));
        }
        else if (stage === 'implement') {
            gitSha(root);
        }
        else if (stage === 'verify') {
            await checkVerification(root, s);
        }
        else if (stage === 'review') {
            await checkReviews(root, s);
        }
        else if (stage === 'deliver') {
            const decision = await readiness(root, s, true);
            if (!decision.ok)
                throw Error(decision.reasons.join('; '));
        }
        else if (stage === 'learn') {
            if (!(await readTextOrEmpty(pathOf(root, artifactPaths.learn))).trim())
                throw new Error('Missing lessons.md');
        }
        if (['requirements', 'spec', 'design', 'plan', 'deliver', 'learn'].includes(stage))
            s.artifactHashes[stage] = await hashArtifact(root, stage);
        s.stageStatus[stage] = 'passed';
        const index = STAGES.indexOf(stage);
        if (index < STAGES.length - 1) {
            s.currentStage = STAGES[index + 1];
            s.stageStatus[s.currentStage] = 'active';
        }
        return s;
    });
}

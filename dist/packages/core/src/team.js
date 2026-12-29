import { execFileSync } from 'node:child_process';
import { sha256, readJson, pathOf } from './io.js';
export function teamEnabled() {
    return ['AEK_TEAM_URL', 'AEK_PROJECT_ID', 'AEK_TEAM_TOKEN'].some(k => process.env[k] !== undefined);
}
function binding() {
    const { AEK_TEAM_URL, AEK_PROJECT_ID, AEK_TEAM_TOKEN } = process.env;
    if (!AEK_TEAM_URL || !AEK_PROJECT_ID || !AEK_TEAM_TOKEN || !/^[\w-]+$/.test(AEK_PROJECT_ID))
        throw Error('团队配置不完整');
    const url = new URL(AEK_TEAM_URL);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))))
        throw Error('团队服务需要 HTTPS 或本机地址');
    return { base: url.origin + '/api/projects/' + AEK_PROJECT_ID + '/runs', token: AEK_TEAM_TOKEN };
}
async function request(path, body) {
    const { base, token } = binding();
    const response = await fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!response.ok)
        throw Error('团队服务请求失败 ' + response.status);
    return await response.json();
}
async function snapshot(root, state) {
    if (!/^[\w-]+$/.test(state.id))
        throw Error('运行 ID 无效');
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 5000 }).trim();
    if (git('status', '--porcelain=v1', '-uall', '--', '.', ':!.ai-engineering'))
        throw Error('同步前请提交候选改动');
    const config = await readJson(pathOf(root, '.ai-engineering/config.json'));
    const profiles = config.technologyProfiles ?? [];
    if (!Array.isArray(profiles) || profiles.some(p => typeof p !== 'string' || !/^[-a-z0-9]+$/.test(p)))
        throw Error('技术栈配置无效');
    return { id: state.id, sha: git('rev-parse', 'HEAD'), branch: git('branch', '--show-current'),
        tree: git('rev-parse', 'HEAD^{tree}'), requirements: sha256(JSON.stringify([state.artifactHashes.requirements, state.artifactHashes.spec])),
        config: sha256(JSON.stringify(config)), profiles, contract: git('rev-parse', 'HEAD:docs/06-tasks/contracts'),
        review: sha256(JSON.stringify(state.reviews)) };
}
export async function syncTeam(root, state, localReady, ciRunId, sequence, version, implementers) {
    if (!/^\d+$/.test(ciRunId) || !Number.isSafeInteger(sequence) || sequence < 1 || !Number.isSafeInteger(version) || version < 0 ||
        !implementers.length || implementers.some(id => !id.trim()))
        throw Error('需要 CI 运行编号、序号、版本和实施人');
    const data = { ...await snapshot(root, state), sequence, version, ciRunId, implementers, stages: state.stageStatus,
        reviewPassed: state.stageStatus.review === 'passed' && state.reviews.length > 0, localReady };
    const result = await request('', { ...data, eventId: sha256(JSON.stringify(data)) });
    return { id: state.id, version: result.version, sequence: result.sequence };
}
export async function teamGate(root, state) {
    try {
        const snapshotData = await snapshot(root, state);
        const result = await request('/' + state.id + '/gate');
        for (const key of ['sha', 'branch', 'tree', 'requirements', 'config', 'contract', 'review'])
            if (result[key] !== snapshotData[key])
                throw Error('候选已过期');
        if (typeof result.ok !== 'boolean' || typeof result.status !== 'string' || !Array.isArray(result.reasons) ||
            !result.reasons.every(v => typeof v === 'string') || typeof result.approved !== 'number' || typeof result.required !== 'number' ||
            result.ok && (result.status !== 'ready' || result.reasons.length || result.approved < result.required || result.required < 1))
            throw Error('判定异常');
        return { ok: result.ok, status: result.status, reasons: result.reasons, approved: result.approved, required: result.required };
    }
    catch {
        return { ok: false, status: 'unknown', reasons: ['无法核验团队候选，请检查同步版本、连接和身份'], approved: 0, required: 0 };
    }
}

import { createHash } from 'node:crypto';

type Input = { repository: string; workflow: string; sha: string; runId: string };
type Result = {
  status: 'passed' | 'failed' | 'pending' | 'unknown';
  attempt: number; url: string; reason: string; authors?: string[]; branch?: string;
};
type User = { login: string };
type Run = {
  id: number; run_attempt: number; path: string; event: string; head_sha: string;
  repository: { full_name: string }; head_repository: { full_name: string };
  actor: User; triggering_actor: User; head_branch: string;
  status: string; conclusion: string; updated_at: string;
};

function base(repository: string, sha: string) {
  if (!/^[\w-]+\/[\w.-]+$/.test(repository) || repository.split('/').includes('..') ||
      repository.endsWith('/.') || !/^[a-f0-9]{40}$/.test(sha)) throw Error('无效仓库或提交');
  return 'https://api.github.com/repos/' + repository;
}

async function request<T>(url: string, body?: object): Promise<T> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw Error('缺少 GitHub 访问配置');
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(6000),
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  if (!response.ok) throw Error('GitHub 请求失败 ' + response.status);
  return await response.json() as T;
}

export async function verifyGithub(input: Input): Promise<Result> {
  const { repository, sha, workflow, runId } = input;
  const unknown: Result = { status: 'unknown', reason: '无法核验 GitHub 来源', attempt: 0, url: '' };
  try {
    const api = base(repository, sha);
    const pin = process.env.AEK_WORKFLOW_SHA256;
    const required = (process.env.AEK_REQUIRED_JOBS ?? '').split(',').map(s => s.trim()).filter(Boolean);
    if (!pin || !required.length || !/^\d+$/.test(runId) || !/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(workflow)) return unknown;
    const path = api + '/actions/runs/' + runId;
    const run = await request<Run>(path);
    if (String(run.id) !== runId || run.head_sha !== sha || run.event !== 'push' ||
        run.path !== workflow || run.repository.full_name !== repository ||
        run.head_repository.full_name !== repository || !Number.isSafeInteger(run.run_attempt) ||
        run.run_attempt < 1 || !run.head_branch) return unknown;
    const [file, commit, branch] = await Promise.all([
      request<{content:string; encoding:string; type:string}>(api + '/contents/' + workflow + '?ref=' + sha),
      request<{author:User; committer:User}>(api + '/commits/' + sha),
      request<{commit:{sha:string}}>(api + '/branches/' + encodeURIComponent(run.head_branch))
    ]);
    if (branch.commit.sha !== sha) return {...unknown,reason:'候选已不是分支最新提交'};
    if (file.type !== 'file' || file.encoding !== 'base64' ||
        createHash('sha256').update(Buffer.from(file.content,'base64')).digest('hex') !== pin) return unknown;
    const authors = [run.actor.login, run.triggering_actor.login, commit.author.login, commit.committer.login];
    if (!authors.every(a => typeof a === 'string' && a.length)) return unknown;
    const info = { authors: [...new Set(authors)], branch: run.head_branch, attempt: run.run_attempt,
      url: 'https://github.com/' + repository + '/actions/runs/' + runId + '/attempts/' + run.run_attempt };
    if (run.status !== 'completed') return {...info, status:'pending', reason:'等待 CI'};
    const age = Date.now() - Date.parse(run.updated_at);
    if (!(age >= 0 && age <= 86400000)) return {...info,status:'unknown',reason:'CI 已过期或时间异常'};
    if (run.conclusion !== 'success') return {...info,status:'failed',reason:'CI 未通过'};
    type Job = {name:string; conclusion:string; head_sha:string; status:string; steps:{conclusion:string}[]};
    const jobs = await request<{jobs:Job[];total_count:number}>(path + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
    if (jobs.total_count !== jobs.jobs.length || !required.every(name => {
      const matching = jobs.jobs.filter(j => j.name === name);
      const job = matching[0];
      return matching.length === 1 && job?.status === 'completed' && job.head_sha === sha &&
        job.conclusion === 'success' && job.steps.length > 0 && job.steps.every(s => s.conclusion === 'success');
    })) return {...info,status:'failed',reason:'必需任务不完整或步骤未通过'};
    const current = await request<Run>(path);
    if (current.run_attempt !== run.run_attempt || current.status !== 'completed' ||
        current.conclusion !== 'success' || current.head_sha !== sha) return unknown;
    return {...info,status:'passed',reason:'来源与必需任务已核验'};
  } catch { return unknown; }
}

export async function publishGithub(input:{repository:string;sha:string;status:'passed'|'blocked';reason:string}):Promise<void> {
  await request(base(input.repository,input.sha) + '/statuses/' + input.sha, {
    context:'AEK/team', state:input.status === 'passed' ? 'success' : 'failure',
    description: input.status === 'passed' ? '团队交付判定通过' : '团队交付条件未满足'
  });
}

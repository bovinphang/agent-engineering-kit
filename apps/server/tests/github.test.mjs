import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyGithub,publishGithub} from '../dist/github.js';

test('校验独立工作流、提交、任务、时间、尝试与失败回写',async t=>{
  const sha='a'.repeat(40),repo='org/project',workflow='.github/workflows/test.yml';
  const input={repository:repo,sha,workflow,runId:'42'};
  const user={login:'alice'},repository={full_name:repo};
  const run={id:42,run_attempt:2,event:'push',head_sha:sha,head_branch:'feature/test',path:workflow,
    repository,head_repository:repository,actor:user,triggering_actor:user,status:'completed',conclusion:'success',updated_at:new Date().toISOString()};
  process.env.GITHUB_TOKEN='fixture';
  process.env.AEK_WORKFLOW_SHA256=createHash('sha256').update('trusted').digest('hex');
  process.env.AEK_REQUIRED_JOBS='test';
  let initial=run,latest=run,count=0,body,job={name:'test',steps:[{conclusion:'success'}],head_sha:sha,status:'completed',conclusion:'success'};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    if(opts.method==='POST'){body=JSON.parse(opts.body);return Response.json({})}
    if(url.includes('/contents/'))return Response.json({type:'file',encoding:'base64',content:Buffer.from('trusted').toString('base64')});
    if(url.includes('/branches/'))return Response.json({commit:{sha}});
    if(url.includes('/commits/'))return Response.json({author:user,committer:user});
    if(url.includes('/jobs?'))return Response.json({total_count:1,jobs:[job]});
    return Response.json(count++===0?initial:latest);
  });
  const check=async()=>{count=0;return (await verifyGithub(input)).status};
  assert.equal(await check(),'passed');
  for(const change of [{head_sha:'b'.repeat(40)},{event:'pull_request_target'},{path:'other'},{repository:{full_name:'another'}},{updated_at:'2001-01-01'},{conclusion:'cancelled'}]){
    initial={...run,...change};assert.notEqual(await check(),'passed');
  }
  initial=run;latest={...run,run_attempt:3};assert.equal(await check(),'unknown');
  latest=run;job.steps[0].conclusion='skipped';assert.equal(await check(),'failed');
  job.steps[0].conclusion='success';process.env.AEK_WORKFLOW_SHA256='wrong';assert.equal(await check(),'unknown');
  await publishGithub({...input,status:'blocked',reason:'internal'});
  assert.equal(body.state,'failure');assert.ok(!body.description.includes('internal'));
});

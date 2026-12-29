import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {agentInvocation} from '../dist/packages/agents/src/runtime.js';
import {syncTeam,teamGate} from '../dist/packages/core/src/team.js';

test('Claude CLI 将提示词与多值工具限制隔开',()=>{
  assert.deepEqual(agentInvocation('claude','task',true).args.slice(-4),['--disallowedTools','Bash','--','task']);
});
test('MCP 只公开四个查询，拒绝路径、审批与超长输入',()=>{
  const messages=['initialize','tools/list','tools/call','tools/call'].map((method,id)=>JSON.stringify({
    jsonrpc:'2.0',id,method,params:id===2?{name:'approve'}:{name:'project_status',arguments:{path:'../'}}}));
  const run=spawnSync(process.execPath,[resolve('bin/ai-engineering.mjs'),'mcp'],{
    input:[...messages,'x'.repeat(17000),''].join('\n'),encoding:'utf8',env:{...process.env,AEK_PROJECT_ID:'fixture'}});
  assert.equal(run.status,0,run.stderr);
  const rows=run.stdout.trim().split('\n').map(v=>JSON.parse(v));
  assert.equal(rows[1].result.tools.length,4);
  assert.ok(rows.slice(2).every(r=>r.error));
});
test('团队快照与提交绑定，拒绝过期、断网及不安全服务地址',async t=>{
  const root=await mkdtemp(join(tmpdir(),'aek-team-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'ignore'});
  git('init','-b','feature/test');
  await mkdir(join(root,'docs/06-tasks/contracts'),{recursive:true});
  await mkdir(join(root,'.ai-engineering'));
  await writeFile(join(root,'.ai-engineering/config.json'),'{}');
  await writeFile(join(root,'docs/06-tasks/contracts/one.json'),'{}');
  git('add','.');git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-m','fixture');
  Object.assign(process.env,{AEK_TEAM_URL:'https://test.invalid',AEK_PROJECT_ID:'p1',AEK_TEAM_TOKEN:'fixture'});
  const state={id:'r1',stageStatus:{requirements:'passed',spec:'passed',design:'passed',plan:'passed',implement:'passed',verify:'passed',review:'passed',deliver:'active',learn:'pending'},artifactHashes:{},reviews:[{secret:'sensitive'}],evidence:[]};
  let candidate;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    if(opts.body){
      assert.ok(!opts.body.includes('sensitive'));
      candidate=JSON.parse(opts.body);
      return Response.json({version:1,sequence:1});
    }
    return Response.json({...candidate,ok:true,status:'ready',approved:1,required:1,reasons:[]});
  });
  await syncTeam(root,state,true,'12',1,0,['dev']);
  assert.equal((await teamGate(root,state)).ok,true);
  await writeFile(join(root,'unsaved.txt'),'unexpected');
  assert.equal((await teamGate(root,state)).ok,false);
  await rm(join(root,'unsaved.txt'));
  git('switch','-q','-c','feature/other');
  assert.equal((await teamGate(root,state)).ok,false);
  git('switch','-q','feature/test');
  state.reviews=[];
  assert.equal((await teamGate(root,state)).ok,false);
  globalThis.fetch.mock.mockImplementation(()=>{throw Error('offline')});
  assert.equal((await teamGate(root,state)).ok,false);
  process.env.AEK_TEAM_URL='http://test.invalid';
  await assert.rejects(syncTeam(root,state,true,'12',1,0,['dev']),/HTTPS/);
});

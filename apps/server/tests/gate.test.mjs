import test from 'node:test'
import assert from 'node:assert/strict'
import { gate, projectSchema } from '../dist/domain.js'

const project = { version: 1, required: 2, ttlHours: 1, members: ['a','b','c'].map(id=>({id,roles:['approver']})) }
const at = new Date().toISOString()
const approvals = project.members.map(({id})=>({actor:id,github:id,decision:'approve',at}))
const run = {
  actor:'c',implementers:[],reviewPassed:true,localReady:true,policy:1,decisions:approvals,
  ci:{status:'passed',authors:['author'],attempt:1},checkedAt:at
}
test('撤权、失效、重复身份及自批均不得计数',()=>{
  assert.equal(gate(project,run).ok,true)
  assert.equal(gate({...project,members:project.members.slice(1)},run).status,'approval')
  assert.equal(gate(project,{...run,ci:{...run.ci,authors:['A']}}).approved,1)
  assert.equal(gate(project,{...run,implementers:['b']}).approved,1)
  assert.equal(gate(project,{...run,decisions:[approvals[0],approvals[0]]}).approved,1)
  assert.equal(gate(project,{...run,decisions:[approvals[0],{...approvals[1],github:'a'}]}).approved,1)
  assert.equal(gate(project,{...run,decisions:approvals.map(d=>({...d,at:'2021-01-01T00:00:00Z'}))}).approved,0)
})
test('过期候选、驳回及故障具有优先级',()=>{
  assert.equal(gate(project,{...run,localReady:false}).status,'local')
  assert.equal(gate(project,{...run,policy:0}).status,'stale')
  assert.equal(gate(project,{...run,ci:{status:'unknown'},policy:0}).status,'unknown')
  assert.equal(gate(project,{...run,ci:{status:'failed'}}).status,'failed')
  assert.equal(gate(project,{...run,decisions:[{...approvals[0],decision:'reject'}]}).status,'rejected')
  assert.equal(gate(project,{...run,checkedAt:'2021-01-01T00:00:00Z'}).status,'unknown')
})
test('项目策略禁止重复身份、越界及过低的受监管审批人数',()=>{
  const base={name:'项目',repository:'org/repo',workflow:'.github/workflows/check.yml',risk:'regulated',required:2,ttlHours:1,retentionDays:30,members:[...project.members,{id:'admin',roles:['admin']}]}
  projectSchema.parse(base)
  for(const change of [{required:1},{members:[...base.members,base.members[0]]},{ttlHours:0},{workflow:'../a.yml'}]) assert.equal(projectSchema.safeParse({...base,...change}).success,false)
})

import test from 'node:test';import assert from 'node:assert/strict';
import {localQuotaSnapshots,mergeAccountSnapshots,retainSavedMeters,savedLocalSnapshots} from '@agentrouter/core/providers/local-account-snapshots.ts';
test('local quotas retain every window, correct remaining percentage and account plan',()=>{
 const rows=localQuotaSnapshots({fetched_at:'2026-09-30T00:00:00Z',cursor:{configured:true,primary_window:{used_percent:1},secondary_window:{used_percent:2},tertiary_window:{used_percent:0},grok_bot_plan_label:'SuperGrok Heavy',quaternary_window:{used_percent:4}},zcode:{configured:true,plan_label:'Start',primary_window:{used_percent:71,reset_at:2000000000}},copilot:{configured:false}});
 assert.equal(rows.length,3);assert.equal(rows[0].meters.length,3);const bot=rows.find(r=>r.localSource==='grokbot');assert.equal(bot.displayName,'Grok Bot · SuperGrok Heavy');assert.equal(bot.meters[0].remaining,96);const zcode=rows.find(r=>r.localSource==='zcode');assert.equal(zcode.displayName,'ZCode Start');assert.equal(zcode.meters[0].remaining,29);assert.equal(zcode.meters[0].resetAt,new Date(2000000000000).toISOString());
});
test('only proven same local login is deduplicated; paid credentials stay separate',()=>{
 const local=localQuotaSnapshots({codex:{configured:true,primary_window:{used_percent:10}}});
 const row={provider:'Renamed Codex',meters:[{id:'quota'}]};const provider={name:'Renamed Codex',api_key:'ar-local-agent-login',baseUrl:'https://chatgpt.com/backend-api/codex'};
 assert.equal(mergeAccountSnapshots([provider],[row],local).length,1);
 assert.equal(mergeAccountSnapshots([{...provider,api_key:'paid-api-key'}],[row],local).length,2);
 assert.equal(mergeAccountSnapshots([provider],[{...row,credentialId:'other-account'}],local).length,2);
 assert.equal(mergeAccountSnapshots([provider],[{...row,meters:[]}],local).length,2);
});

test('Grok product usage is a share of the pool, not a remaining quota',()=>{
 const [snapshot]=localQuotaSnapshots({grok:{configured:true,primary_window:{used_percent:20},products:[{product:'GrokBot',label:'Grok Bot',window:{used_percent:12}}]}});
 assert.equal(snapshot.status,'ok');
 const share=snapshot.meters.find(m=>m.id==='product_GrokBot');
 assert.equal(share.used,12);assert.equal(share.remaining,undefined);assert.equal(share.displayMode,'used-share');
});

test('Antigravity snapshot labels Claude and Gemini 7d/5h windows distinctly',()=>{
 const [snapshot]=localQuotaSnapshots({antigravity:{configured:true,plan_label:'Google AI Pro',primary_window:{used_percent:0},secondary_window:{used_percent:0},tertiary_window:{used_percent:32,reset_at:'2026-12-10T12:26:58.000Z'},quaternary_window:{used_percent:59,reset_at:'2026-12-04T07:09:52.000Z'}}});
 assert.equal(snapshot.displayName,'Antigravity Google AI Pro');
 assert.deepEqual(snapshot.meters.map(m=>[m.label,m.remaining]),[['Claude 7d',100],['Claude 5h',100],['Gemini 7d',68],['Gemini 5h',41]]);
});

test('a Codex account switch never keeps the previous account meters',()=>{
 const accountA=savedLocalSnapshots({codex:{configured:true,account_key:'aaa',primary_window:{used_percent:40},cached_at:'2026-12-01T00:00:00Z'}});
 assert.equal(accountA[0].accountKey,'aaa');assert.equal(accountA[0].snapshot.meters.length,1);
 const [switched]=retainSavedMeters(accountA,savedLocalSnapshots({codex:{configured:true,account_key:'bbb',error:'Fetch failed'}}));
 assert.equal(switched.snapshot.status,'error');assert.equal(switched.snapshot.message,'Fetch failed');assert.deepEqual(switched.snapshot.meters,[]);
 const [loggedOut]=retainSavedMeters(accountA,savedLocalSnapshots({codex:{configured:true,error:'Fetch failed'}}));
 assert.deepEqual(loggedOut.snapshot.meters,[]);
 const [same]=retainSavedMeters(accountA,savedLocalSnapshots({codex:{configured:true,account_key:'aaa',error:'Fetch failed'}}));
 assert.equal(same.snapshot.meters[0].used,40);assert.equal(same.snapshot.updatedAt,'2026-12-01T00:00:00.000Z');
 const cursor=savedLocalSnapshots({cursor:{configured:true,primary_window:{used_percent:5}}});
 const [kept]=retainSavedMeters(cursor,savedLocalSnapshots({cursor:{configured:true,error:'Fetch failed'}}));
 assert.equal(kept.snapshot.meters.length,1);
 assert.equal('accountKey' in kept.snapshot,false);
});

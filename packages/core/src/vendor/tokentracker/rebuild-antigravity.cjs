'use strict';
// One-time Antigravity aggregate rebuild for the corrected ModelUsageStats
// mapping (TokenTracker extractor revision 3, #1121). History is replaced only
// when every previously parsed session is still readable from the same ledger;
// otherwise the counted history stays in place and the corrected mapping
// applies to new turns.
const fs=require('node:fs/promises'),fssync=require('node:fs'),path=require('node:path');const rollout=require('./lib/rollout');
const EXTRACTOR_REVISION=3;
const SOURCE='antigravity';
const SEPARATOR='|';
async function readRows(file){try{return(await fs.readFile(file,'utf8')).split('\n').filter(Boolean).map(JSON.parse)}catch(e){if(e.code==='ENOENT')return[];throw e}}
function latest(rows){const m=new Map();for(const r of rows)m.set(JSON.stringify([r.project_key??null,r.source,r.model,r.hour_start]),r);return [...m.values()]}
const isAntigravityCursor=(file)=>Boolean(rollout.resolveAntigravityDbPath(file));
// Counters read from a conversation database are never replaced by text-length
// estimates: those sessions need their database as well as their transcript.
const NATIVE_LEDGERS=new Set(['native','sqlite']);
function readable(file,cursor){
 const db=rollout.resolveAntigravityDbPath(file);
 if(cursor?.usageSource==='native')return fssync.existsSync(db);
 if(cursor?.usageSource==='sqlite'&&!fssync.existsSync(db))return false;
 return fssync.existsSync(file);
}
// Upstream fails closed when SQLite cannot be read during a rebuild
// ("Cannot rebuild Antigravity usage while SQLite is unavailable"). The staged
// pass must have re-read every database-counted session from a database (a
// db-only cascade that has since gained a transcript is re-read through both).
function assertStagedLedgers(previous,cursors,fresh){
 for(const file of previous){
  const before=cursors.files[file]?.usageSource,after=fresh.files[file]?.usageSource;
  if(!fresh.files[file]||(NATIVE_LEDGERS.has(before)&&!NATIVE_LEDGERS.has(after)))throw new Error('Cannot rebuild Antigravity usage while a conversation database is unavailable');
 }
}
async function rebuildAntigravity({cursors,files,queuePath,projectQueuePath}){
 if(cursors.arAntigravityExtractor===EXTRACTOR_REVISION)return false;
 const previous=Object.keys(cursors.files||{}).filter(isAntigravityCursor);
 if(!previous.length){cursors.arAntigravityExtractor=EXTRACTOR_REVISION;return false}
 const listed=new Set(files);
 // Never drop collected history whose source sessions are gone or not rescanned.
 if(!previous.every((file)=>listed.has(file)&&readable(file,cursors.files[file])))return false;
 const dataDir=path.dirname(queuePath);
 const stage=await fs.mkdtemp(path.join(dataDir,'.antigravity-rebuild-'));const fresh={files:{}};
 try{
  const stageQueue=path.join(stage,'queue.jsonl'),stageProject=path.join(stage,'project.queue.jsonl');
  await rollout.parseAntigravityIncremental({sessionFiles:files,cursors:fresh,queuePath:stageQueue,projectQueuePath:projectQueuePath?stageProject:undefined,source:SOURCE});
  assertStagedLedgers(previous,cursors,fresh);
  const targets=[[queuePath,stageQueue],...(projectQueuePath?[[projectQueuePath,stageProject]]:[])];
  for(const[target,staged]of targets){
   const rows=[...latest(await readRows(target)).filter((r)=>r.source!==SOURCE),...latest(await readRows(staged))];
   await fs.writeFile(path.join(stage,'new-'+path.basename(target)),rows.map((r)=>JSON.stringify(r)+'\n').join(''),{mode:0o600});
  }
  // Commit cursors last (the coordinator persists them). A restart before that
  // reruns this replacement instead of adding a second set of buckets.
  for(const[target]of targets)await fs.rename(path.join(stage,'new-'+path.basename(target)),target);
  for(const file of previous)delete cursors.files[file];
  Object.assign(cursors.files,fresh.files);
  for(const name of['hourly','projectHourly']){
   if(name==='projectHourly'&&!projectQueuePath)continue;
   const target=cursors[name]||={buckets:{}};target.buckets||={};
   // hourly: source|model|hour; projectHourly: projectKey|source|hour.
   const sourceOf=(key)=>{const parts=key.split(SEPARATOR);return name==='hourly'?parts[0]:parts[parts.length-2]};
   for(const key of Object.keys(target.buckets))if(sourceOf(key)===SOURCE)delete target.buckets[key];
   Object.assign(target.buckets,fresh[name]?.buckets||{});
   if(name==='hourly'&&target.groupQueued){for(const key of Object.keys(target.groupQueued))if(key.split(SEPARATOR)[0]===SOURCE)delete target.groupQueued[key];}
   if(name==='hourly'&&fresh.hourly?.groupQueued)target.groupQueued={...target.groupQueued,...fresh.hourly.groupQueued};
   if(name==='projectHourly')target.projects={...target.projects,...fresh.projectHourly?.projects};
  }
  cursors.arAntigravityExtractor=EXTRACTOR_REVISION;return true;
 }finally{await fs.rm(stage,{recursive:true,force:true})}
}
module.exports={rebuildAntigravity,EXTRACTOR_REVISION};

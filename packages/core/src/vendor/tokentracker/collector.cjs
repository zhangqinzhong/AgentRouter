const {collectAdditionalSources}=require('./local-sources.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const rollout = require('./lib/rollout');
const { queryOffline } = require('./lib/offline-api');
const { getUsageLimits, resetUsageLimitsCache } = require('./lib/usage-limits');
const subscriptions = require('./lib/subscription-manager');
const {collectionInstances,attributeFiles}=require('./usage-instances.cjs');
const {ensurePricingLoaded,refreshPricing}=require('./lib/pricing');

const PRICING_MAX_AGE_MS=24*60*60*1000;
const PRICING_RETRY_MS=60*60*1000;

// Parsing runs in a worker. Source files are read-only; only aggregate queues and
// incremental cursors are stored here. No CLI initialization, hooks or upload.
function createCollector({ home = os.homedir(), dataDir = path.join(home, '.agentrouter', 'collector'), fetchImpl = fetch, now = Date.now } = {}) {
  const queuePath = path.join(dataDir, 'queue.jsonl');
  const projectQueuePath = path.join(dataDir, 'project.queue.jsonl');
  const cursorsPath = path.join(dataDir, 'cursors.json');
  let inFlight, lastSync = 0, pricingReady, nextPricingRefresh = Infinity, lastRemoteSync = 0;
  let backgroundRefresh, lastBackgroundAttempt = 0, backgroundFailed = false;
  function pricing() {
    if (!pricingReady) pricingReady=(async()=>{
      await fs.mkdir(dataDir,{recursive:true,mode:0o700});
      const cachePath=path.join(dataDir,'pricing.json');
      try{await fs.copyFile(path.join(home,'.tokentracker/cache/pricing.json'),cachePath,require('node:fs').constants.COPYFILE_EXCL);}catch(e){if(!['ENOENT','EEXIST'].includes(e.code))throw e;}
      await ensurePricingLoaded({cachePath,fetchImpl:async({url,timeoutMs})=>{
        const response=await fetchImpl(url,{signal:AbortSignal.timeout(timeoutMs)});
        if(!response.ok)throw new Error('Pricing unavailable');return response.json();
      }});
      // The loader only checks the cache age once per process, and the app can
      // stay open for weeks. A failed first fetch leaves an old file: retry soon.
      const stat=await fs.stat(cachePath).catch(()=>null);
      nextPricingRefresh=Math.max((stat?.mtimeMs||0)+PRICING_MAX_AGE_MS,now()+PRICING_RETRY_MS);
    })();
    // Runs behind the answer: queries keep using the loaded prices meanwhile.
    if(now()>=nextPricingRefresh) {
      nextPricingRefresh=now()+PRICING_RETRY_MS;
      void refreshPricing({now:now()}).then(updated=>{if(updated)nextPricingRefresh=now()+PRICING_MAX_AGE_MS;});
    }
    return pricingReady;
  }
  async function sync(force = false) {
    if (inFlight) return inFlight;
    if (!force && Date.now() - lastSync < 10000) return;
    inFlight = (async () => {
      await fs.mkdir(dataDir, {recursive:true,mode:0o700});
      let cursors;
      try { cursors=JSON.parse(await fs.readFile(cursorsPath,'utf8')); }
      catch (e) { if(e.code !== 'ENOENT') throw e; cursors={}; }
      const roots = await require('./collection-roots.cjs').collectionRoots({home});
      const instances=await collectionInstances({home,dataDir,roots});
      await fs.writeFile(path.join(dataDir,'instances.json.tmp'),JSON.stringify(instances),{mode:0o600});
      await fs.rename(path.join(dataDir,'instances.json.tmp'),path.join(dataDir,'instances.json'));
      const codexPaths = [...new Set((await Promise.all(roots.codexStores.map(dir => rollout.listRolloutFilesDeep(dir)))).flat())].sort();
      const claudePaths = [...new Set((await Promise.all(roots.claudeProjects.map(dir => rollout.listClaudeProjectFiles(dir)))).flat())].sort();
      await require('./rebuild-codex.cjs').rebuildCodex({dataDir,cursors,files:codexPaths});
      const codexFiles=await attributeFiles(codexPaths,'codex',instances);
      const claudeFiles=await attributeFiles(claudePaths,'claude',instances);
      await require('./rebuild-instances.cjs').rebuildInstances({dataDir,cursors,codexFiles,claudeFiles});
      await rollout.parseRolloutIncremental({rolloutFiles:codexFiles,cursors,queuePath,projectQueuePath,source:'codex'});
      await rollout.parseClaudeIncremental({projectFiles:claudeFiles,cursors,queuePath,projectQueuePath,source:'claude'});
      const includeCursor = force || Date.now() - lastRemoteSync >= 60000;
      if (includeCursor) lastRemoteSync = Date.now();
      const additional=await collectAdditionalSources({home,cursors,queuePath,projectQueuePath,fetchImpl,includeCursor});
      // Complete queue snapshots are appended by upstream parsers. Compact latest
      // snapshots after each successful scan so this store cannot grow per poll.
      for (const file of [queuePath,projectQueuePath]) await compactQueue(file);
      const temp=cursorsPath+'.tmp';
      await fs.writeFile(temp,JSON.stringify(cursors),{mode:0o600});
      await fs.rename(temp,cursorsPath);
      lastSync=Date.now();
      return {codexFiles:codexFiles.length,claudeFiles:claudeFiles.length,additional};
    })().finally(()=>{inFlight=undefined});
    return inFlight;
  }
  async function queryEndpoint(endpoint, query = {}) {
    if(endpoint.endsWith('instance-names')) {
      const roots=await require('./collection-roots.cjs').collectionRoots({home});
      if(query.path)await require('./usage-instances.cjs').setInstanceName(dataDir,query.source,query.path,query.name||'');
      return {instances:await collectionInstances({home,dataDir,roots})};
    }
    if(endpoint.endsWith('usage-instances')) {
      const roots=await require('./collection-roots.cjs').collectionRoots({home});
      const instances=await collectionInstances({home,dataDir,roots});
      return {instances:instances.map(({id,source,name})=>({id,source,name}))};
    }
    if(endpoint.endsWith('usage-trend')) return require('./trend.cjs').queryTrend(query,(path,params)=>queryEndpoint(path,params));
    if(endpoint.endsWith('usage-category-breakdown')) {
      const {getCategoryBreakdown}=require('./context.cjs');
      return getCategoryBreakdown({home,dataDir,...query});
    }
    if(endpoint.endsWith('usage-limits')) {
      if(query.refresh==='1' && !query.provider) resetUsageLimitsCache();
      // Never rotate a refresh token concurrently with the user's active CLI.
      // The CLI owns login renewal; this observer reads its current credentials.
      return getUsageLimits({home,env:{...process.env,CODEX_HOME:path.join(home,'.codex')},fetchImpl,allowCodexTokenRefresh:false,forceRefresh:query.refresh==='1',provider:query.provider,devinEnabled:query.devin==='1'});
    }
    if(endpoint.endsWith('subscription-manager')) {
      const own=await subscriptions.listSubscriptions({trackerDir:dataDir});
      const originalFile=path.join(home,'.tokentracker','tracker','subscription-manager.json');
      // Read existing manual subscription records without repairing/writing the source.
      let inherited=[];
      try { const raw=JSON.parse(await fs.readFile(originalFile,'utf8')); inherited=Array.isArray(raw.items)?raw.items:[]; } catch(e) { if(e.code!=='ENOENT' && !(e instanceof SyntaxError))throw e; }
      return {subscriptions:[...new Map([...inherited,...own].map(row=>[row.id,row])).values()]};
    }
    if(endpoint.endsWith('session-transcript')) return require('./lib/session-analytics').getSessionTranscript({home,sessionHash:query.sessionHash,offset:Number(query.offset || 0)});
    if(endpoint.endsWith('local-sync')) { await sync(query.auto!=='true'); if(query.sessions==='1')await require('./lib/session-analytics').buildSessionAnalytics({home,force:true}); if(query.auto!=='true')resetUsageLimitsCache();return {ok:true,code:0}; }
    // Overview reads the persisted snapshot first; optional network sources and
    // price refresh must never hold its initial response hostage.
    if (query.background === '1') {
      const data = await queryOffline(queuePath,endpoint,query);
      if (!backgroundRefresh && Date.now() - lastBackgroundAttempt >= 10000) {
        lastBackgroundAttempt = Date.now();
        backgroundFailed = false;
        backgroundRefresh = new Promise(resolve => setImmediate(resolve))
          .then(() => Promise.all([sync(),pricing()]))
          .catch(() => { backgroundFailed = true; })
          .finally(() => { backgroundRefresh = undefined; });
      }
      return {...data, collectionState: backgroundRefresh ? 'loading' : backgroundFailed ? 'error' : 'ready'};
    }
    await Promise.all([sync(),pricing()]);
    return queryOffline(queuePath,endpoint,query);
  }
  return {sync,query:queryEndpoint};
}
async function compactQueue(file) {
  let raw;try{raw=await fs.readFile(file,'utf8')}catch(e){if(e.code==='ENOENT')return;throw e}
  const latest=new Map();
  for(const line of raw.split('\n')) {if(!line.trim())continue;const row=JSON.parse(line);const key=JSON.stringify([row.project_key??null,row.source,row.model,row.hour_start]);latest.set(key,row);}
  const compacted=[...latest.values()].map(row=>JSON.stringify(row)+'\n').join('');
  // Preserve file identity and the aggregation cache when nothing changed.
  if(compacted===raw)return;
  const temp=file+'.compact';await fs.writeFile(temp,compacted,{mode:0o600});await fs.rename(temp,file);
}
module.exports={createCollector,compactQueue};

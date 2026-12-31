// Display-only Sporttery refresh. The browser cannot update model locks or reviews.
(() => {
  const api = 'https://webapi.sporttery.cn/gateway/';
  const bj = (delta=0) => new Date(Date.now()+8*3600000+delta).toISOString().slice(0,19);
  const sides = ['home','away'];
  const leagues = new Set(['英超','德甲','法甲','意甲','西甲']);
  const get = async path => {
    const control = new AbortController(), timer = setTimeout(()=>control.abort(),7500);
    try {
      const res = await fetch(api+path,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:control.signal});
      if (!res.ok) return null;
      const d = await res.json();
      return d.success ? d.value : null;
    } catch { return null; } finally { clearTimeout(timer); }
  };
  const rank = raw => +(String(raw||'').match(/(\d+)\]?$/)?.[1] || 0);
  function overlay(book, fixtures, now) {
    if (!fixtures?.matchInfoList) return;
    for (const m of fixtures.matchInfoList.flatMap(g=>g.subMatchList || [])) {
      const id = String(m.matchId), old = book.get(id);
      if (!/^\d+$/.test(id) || old?.h!=null || old?.status==='已取消' ||
          !/^周[一二三四五六日]\d{3}$/.test(m.matchNumStr)) continue;
      if (old && sides.some(s=>old[s+'Id']!==String(m[s+'TeamId']))) continue;
      const code = String(m.matchNumDate || '');
      const issue = /^\d{6}$/.test(code) ? '20'+code.slice(0,2)+'-'+code.slice(2,4)+'-'+code.slice(4) : m.businessDate;
      const start = m.matchDate+'T'+String(m.matchTime).slice(0,5)+':00';
      if (!issue || !Number.isFinite(Date.parse(start+'+08:00')) || start<=now) continue;
      const same = old?.start===start;
      const row = Object.assign(same ? old : {ht:'',sp:[],spUpdated:'',h:null,a:null,single:null},
        {id,code:m.matchNumStr,issue,start,date:m.matchDate,league:m.leagueAbbName,leagueId:String(m.leagueId),
         archive:false,status:'未开赛',startSource:'体彩赛程'});
      for (const s of sides) {
        row[s]=m[s+'TeamAbbName'];
        row[s+'Id']=String(m[s+'TeamId']);
        row[s+'Key']=old?.[s+'Key']||'';
        if (rank(m[s+'Rank'])) row[s+'Rank']=rank(m[s+'Rank']);
      }
      const pools = m.poolList?.filter(p=>p.poolCode==='HAD') || [];
      const pool = pools[0], states=[m.matchStatus,pool?.poolStatus];
      if (pools.length>1 || states.some(v=>v && !['Selling','Define'].includes(v))) row.liveSuspended=true;
      if (states.includes('Selling')) row.liveSelling=true;
      if (pool && !states.includes('Define') && !row.hadConflict) {
        const single=pool.bettingSingle??(String(pool.cbtValue)==='1' ? pool.cbtSingle : undefined);
        const sp=m.had;
        if (!row.liveSuspended && sp?.goalLine==='') {
          const updated=sp.updateDate+'T'+sp.updateTime, values=[+sp.h,+sp.d,+sp.a];
          if (Number.isFinite(Date.parse(updated+'+08:00')) && updated<=now && updated>=(row.spUpdated || '') &&
              values.every(v=>Number.isFinite(v)&&v>1)) {
            const flag = [0,1,'0','1'].includes(single) ? Number(single) : null;
            Object.assign(row,{single:flag,sp:values,spUpdated:updated,spSeen:now,hadSeen:flag==null ? '' : now,liveHad:true});
          }
        }
      }
      book.set(id,row);
    }
  }
  const fields = {played:'totalLegCnt',points:'points',w:'winGoalMatchCnt',d:'drawMatchCnt',
                  l:'lossGoalMatchCnt',gf:'goalCnt',ga:'lossGoalCnt'};
  function split(row) {
    const part = Object.fromEntries(Object.entries(fields).map(([k,field])=>[k,Number(row?.[field])]));
    return Object.values(part).every(Number.isInteger) && part.w+part.d+part.l===part.played ? part : null;
  }
  async function updateTables(data, changed) {
    const queue=[], entries=new Map(), wanted=new Set(), year=+bj().slice(0,4)-(bj().slice(5,7)<'07');
    for (const [lg,meta] of Object.entries(data.tableSources||{})) {
      if (!leagues.has(lg)) continue;
      if (changed.has(lg) || meta.source!=='中国体彩网' || meta.updated.replace(' ','T')<bj(-3*3600000)) wanted.add(lg);
    }
    if (!wanted.size) return;
    const covered=new Set();
    for (const m of [...data.official.rows].sort((a,b)=>b.issue.localeCompare(a.issue))) {
      const keys=[m.homeKey,m.awayKey];
      if (!wanted.has(m.league) || m.issue<year+'-07-01' || !keys.every(Boolean) ||
          keys.every(t=>covered.has(t)) || !/^\d+$/.test(m.id)) continue;
      keys.forEach(t=>covered.add(t));
      queue.push(m);
    }
    if (wanted.has('英超') && year===2026 && !covered.has('Brighton')) {
      const info=await get('uniform/football/getMatchHeadV1.qry?source=web&matchId=2535410');
      const br=data.tables['英超'].find(t=>t.team==='Brighton'), b=info?.wbsjStats?.home;
      if (b && info.homeTeamShortName==='布赖顿' && br && br.w===+b.sWinGoalMatchCnt &&
          br.d===+b.sDrawMatchCnt && br.l===+b.sLossGoalMatchCnt)
        entries.set('Brighton',{...br,rank:+b.ranking});
    }
    let failures = 0;
    async function worker() {
      while (queue.length && failures < 3) {
        const r=queue.shift(), d=await get('uniform/football/getMatchTablesV2.qry?gmMatchId='+r.id);
        if (!d) {failures++;continue;}
        if (d?.leagueShortName!==r.league || d.seasonName!==year+'/'+(year+1)) continue;
        for (const s of sides) {
          const t=d[s+'Tables'], team=r[s+'Key'];
          if (!t?.total || String(t.total.gmTeamId)!==r[s+'Id']) continue;
          const all=split(t.total), home=split(t.home), away=split(t.away);
          if (!all||!home||!away||all.played!==home.played+away.played) continue;
          entries.set(team,{...all,team,home,away,rank:+t.total.ranking});
        }
      }
    }
    await Promise.all(Array.from({length:3},worker));
    for (const league of wanted) {
      const rows=data.tables[league].map(t=>entries.get(t.team));
      if (!rows.every(Boolean) || rows.some((t,i)=>t.played<data.tables[league][i].played)) continue;
      rows.sort((a,b)=>a.rank-b.rank);
      if (!rows.every((t,i)=>t.rank===i+1)) continue;
      data.tables[league]=rows;
      data.tableSources[league]={source:'中国体彩网',updated:bj().slice(0,16).replace('T',' ')};
    }
  }
  window.refreshSporttery = async (data, notify) => {
    if (!data.official?.rows) return;
    try {
      const now=bj(), from=bj(-2*86400000).slice(0,10);
      const [schedule,odds,scores]=await Promise.all([
        get('uniform/football/getMatchListV1.qry?clientCode=3001'),
        get('uniform/football/getMatchCalculatorV1.qry?channel=c&poolCode=hhad,had'),
        get('uniform/football/getUniformMatchResultV1.qry?matchBeginDate='+from+'&matchEndDate='+now.slice(0,10)+
            '&leagueId=&pageSize=100&pageNo=1&isFix=0&matchPage=1&pcOrWap=1')]);
      if (!schedule && !odds && !scores) {
        data.official.live='暂未连上官网，显示云端快照';
        notify();return;
      }
      const book=new Map(data.official.rows.map(r=>[r.id,r])), changed=new Set();
      overlay(book,schedule,now);
      overlay(book,odds,now);
      const config = odds?.vtoolsConfig;
      data.official.salePaused = ['offLine','onLine'].every(k=>String(config?.[k+'SaleStatus'])==='1' &&
        /停止销售/.test(config?.[k+'StopMessage'] || ''));
      // A new issue can appear before cloud inference. Link only a unique
      // fixture with the same league, kickoff and both teams, never by time alone.
      const listed = [...book.values()].filter(r=>leagues.has(r.league) && r.status==='未开赛' && r.start>now);
      for (const g of data.fixtures) {
        if (g.officialId || g.backupId) continue;
        const matched = listed.filter(r=>r.start===g.start && r.league===g.league &&
          sides.every(s=>r[s+'Key'] ? r[s+'Key']===g[s] : r[s]===data.names?.[g[s]]));
        if (matched.length===1) g.officialId=matched[0].id;
      }
      // A result can arrive for a fixture previously known only to the fallback feed.
      const closed = new Set();
      for (const m of scores?.matchResult||[]) {
        if (m.poolStatus==='Refund' || String(m.matchResultStatus)==='2') closed.add(String(m.matchId));
        const r=book.get(String(m.matchId));
        if (!r || sides.some(s=>r[s+'Id']!==String(m[s+'TeamId']))) continue;
        if (m.poolStatus==='Refund') {r.status='已取消';r.sp=[];r.single=null;continue;}
        if (String(m.matchResultStatus)!=='2'||!/^\d+:\d+$/.test(m.sectionsNo999)) continue;
        if (r.h+':'+r.a!==m.sectionsNo999) changed.add(r.league);
        [r.h,r.a]=m.sectionsNo999.split(':').map(Number);
        if (/^\d+:\d+$/.test(m.sectionsNo1)) r.ht=m.sectionsNo1;
        r.status='已完成';
      }
      data.official.rows=[...book.values()];
      data.official.closed=closed;
      data.fixtures=data.fixtures.filter(g=>{
        const id=String(g.officialId ?? g.backupId), r=book.get(id);
        return !closed.has(id) && (!r || (r.h==null && !['已取消','已完成'].includes(r.status) && (!r.start || r.start===g.start)));
      });
      const checked = [];
      if (schedule?.matchInfoList) checked.push('赛程');
      if (odds?.matchInfoList) checked.push('固定奖金');
      if (scores?.matchResult && Number(scores.pages)<=1) checked.push('赛果');
      data.official.confirmed=checked;
      data.official.live=(checked.length===3 ? '官网核对 ' : '已核对'+checked.join('、')+' ')+now.slice(11,16);
      notify();
      await updateTables(data,changed);
      notify();
    } catch { data.official.live='部分资料沿用云端快照'; notify(); }
  };
})();

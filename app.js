const el = id => document.getElementById(id);
const labels = ['主胜', '平局', '客胜'];
const pct = n => (100 * n).toFixed(1) + '%';
const escapeText = text => String(text ?? '—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const pick = game => game.p.indexOf(Math.max(...game.p));
const result = game => game.h > game.a ? 0 : game.h === game.a ? 1 : 2;
const actualProbability = game => game.actualP ?? game.p[result(game)];
const logLoss = game => game.loss ?? -Math.log(Math.max(actualProbability(game), 1e-15));
const [JC, FIXTURES, STANDINGS, HISTORY, REVIEW, MODELS] = [0, 1, 2, 3, 4, 5];
let data, page = JC, league = '', live = true, venue = '', limit = 36, visible = [];
let cards = new Map(), predictions = new Map(), teamStats = new Map();
let compareMode = 'all', marketMode = 'all';
const nameOf = key => data.names?.[key] || key;
const esc = escapeText;
const line = (a,b) => '<div class="line"><span>'+esc(a)+'</span><b>'+esc(b)+'</b></div>';
const tag = s => '<span class="tag" data-league="'+esc(s)+'">'+esc(s)+'</span>';
const stamp = iso => String(iso || '').replace('T',' ').slice(0,16);
const chinaNow = () => new Date(Date.now()+8*3600000).toISOString().slice(0,19);
const weekday = day => '周'+'日一二三四五六'[new Date(day+'T12:00:00Z').getUTCDay()];
const issueCode = day => day.slice(2).replaceAll('-','');
const officialURL = id => 'https://www.sporttery.cn/jc/zqdz/index.html?showType=3&amp;mid='+encodeURIComponent(id);

function selected(buttons, active) {
  for (const button of buttons) {
    button.classList.toggle('active',button === active);
    button.setAttribute('aria-pressed',button === active);
  }
}
function tabs(id, change) {
  const buttons = [...el(id).querySelectorAll('button')];
  selected(buttons,buttons[0]);
  buttons.forEach((button,index) => button.onclick = () => {
    selected(buttons,button);
    change(index,button.textContent);
    render();
  });
}
tabs('pages',(index,title) => {
  page = index;
  el('heading').textContent = title;
  el('date').value = el('query').value = '';
  el('single').checked = false;
  clearMode();
});
tabs('leagues',(index,title) => league = index ? title : '');
tabs('types',index => { live = !index; clearMode(); });
tabs('venues',index => venue = ['', 'home', 'away'][index]);
tabs('compareFilter',index => compareMode = el('compareFilter').children[index].dataset.mode);
tabs('marketFilter',index => marketMode = el('marketFilter').children[index].dataset.market);
function clearMode() {
  marketMode = 'all';
  selected(el('marketFilter').children,el('marketFilter').firstElementChild);
  compareMode = 'all';
  selected(el('compareFilter').children,el('compareFilter').firstElementChild);
}
function matchesMode(c) {
  if (compareMode==='all') return true;
  if (!c || c.stage==='void') return false;
  if (compareMode==='quoted') return c.kind==='official' || c.kind==='backup';
  if (compareMode==='split') return pick(c.v2)!==pick(c.v52);
  return c.v2[compareMode] || c.v52[compareMode];
}
el('query').oninput = el('date').onchange = el('single').onchange = () => render();
el('reset').onclick = () => {
  clearMode();
  el('query').value = el('date').value = '';
  el('single').checked = false;
  venue = '';
  selected(el('venues').children,el('venues').firstElementChild);
  el('leagues').firstElementChild.click();
};
el('issues').onclick = event => {
  const button = event.target.closest('button[data-date]');
  if (!button) return;
  el('date').value = button.dataset.date;
  render();
};
el('more').onclick = () => render(limit + 36);
function stats(items) {
  return items.map(([label,value]) => '<div class="stat"><small>'+label+'</small><b>'+value+'</b></div>').join('');
}
function performance(games, title) {
  games = games.filter(g=>!g.comparison || g.comparison.stage==='reviewed');
  const count = games.length;
  const hits = games.filter(g => pick(g) === result(g)).length;
  const loss = games.reduce((total,g) => total + logLoss(g),0);
  return stats([[title,count],['首选命中',hits],['命中率',count ? pct(hits/count) : '—'],['对数损失 · 越低越好',count ? (loss/count).toFixed(3) : '—']]);
}
function trialGroup(title, group, target, promoted) {
  const {n, hits, losses, gained, lost, p} = group;
  const rows = ['V2','V5.2'].map((name,i) =>
    `<tr><th scope="row">${name}</th><td>${Number(hits[i])}</td>
      <td>${n ? pct(hits[i]/n) : '—'}</td>
      <td>${n && losses[i]!=null ? Number(losses[i]).toFixed(4) : '—'}</td></tr>`
  ).join('');
  const left = Math.max(0,target-n);
  const progress = promoted ? '' :
    `<progress aria-label="${title}复盘进度" value="${Math.min(n,target)}" max="${Number(target)}"></progress>
      <small>${left ? '距评估场数还差 '+left+' 场' : '已满足本轮场数要求'}</small>`;
  const paired = n
    ? `仅 V5.2 命中 ${Number(gained)} 场 · 仅 V2 命中 ${Number(lost)} 场 · <span>p 值 ${p==null ? '—' : Number(p).toPrecision(3)}</span>`
    : '尚无两版共同复盘的赛果';
  return `<div class="trial-group">
    <h3>${title}<span>${Number(n)}${promoted || !left ? '' : ' / '+Number(target)} 场</span></h3>
    ${progress}
    <table aria-label="${title}同场对照">
      <thead><tr><th>模型</th><th>命中</th><th>命中率</th><th>对数损失</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <small>${paired}</small>
  </div>`;
}
function trialPanel(race) {
  if (!race?.all || !race.single) return '';
  const promoted = race.champion==='V5.2';
  const since = race.started ? '自 '+esc(stamp(race.started).slice(0,10))+' 起，' : '';
  const extra = race.extra?.n
    ? `另有 ${Number(race.extra.n)} 场补充复盘，其中单关 ${Number(race.extraSingle?.n ?? 0)} 场。`
    : '';
  const status = promoted
    ? `V5.2 于 ${esc(stamp(race.promoted))} 通过两组检验。原有预测保持锁定，新场次资料不足时使用 V2。`
    : `首次评估需满 ${Number(race.minimum)} 场，其中单关至少 ${Number(race.minimumSingle)} 场。之后每增加 100 场评估一次。只有两组的 V5.2 命中率都高于 V2、对数损失都不升，且双侧配对检验均通过，才会自动升级。下次检验要求 p 值 ≤ ${Number(race.threshold).toPrecision(3)}。`;
  return `<section class="panel race trial">
    <div class="line"><h2>V5.2 ${promoted ? '实测表现' : '后台验证'}</h2>
      <span class="champion">${esc(race.champion)} 正式预测</span></div>
    <p>${since}只比较五大联赛中两版赛前同步锁定、赛果经体彩核对的比赛。单关按赛前确认的非让球胜平负标记统计。</p>
    <div class="trial-groups">
      ${trialGroup('胜平负',race.all,race.nextCheck,promoted)}
      ${trialGroup('其中单关',race.single,race.minimumSingle,promoted)}
    </div>
    <div class="trial-counts">
      <span>累计同步锁定 <b>${Number(race.locked)}</b> 场</span>
      <span>完赛待核对 <b>${Number(race.waiting)}</b> 场</span>
      <span>错过同步 <b>${Number(race.skipped)}</b> 场</span>
    </div>
    <p>${status}</p>
    <small>须在开球前至少 60 分钟取得体彩官方报价。${extra}无赔率参考、备用报价、晚于 V2 锁定的补充预测和历史回测都不参与升级评估。</small>
  </section>`;
}
function referencePanel(race) {
  if (!race) return '';
  const {n, gained, lost} = race;
  const rows = [2,3].map(version => {
    const hits = race['hits' + version];
    const loss = race['loss' + version];
    return `<tr><th scope="row">V${version}</th><td>${Number(hits)}</td>
      <td>${n ? pct(hits/n) : '—'}</td><td>${n ? Number(loss).toFixed(4) : '—'}</td></tr>`;
  }).join('');
  return `<section class="panel race">
    <h2>V3 后台对照</h2>
    <p>与 V2 共同复盘 ${Number(n)} 场。V3 继续记录表现，不参与自动升级。</p>
    <table><thead><tr><th>模型</th><th>命中场次</th><th>命中率</th><th>对数损失</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <p>仅 V3 命中 ${Number(gained)} 场 · 仅 V2 命中 ${Number(lost)} 场 · p 值 ${n && race.p != null ? Number(race.p).toPrecision(3) : '—'}</p>
  </section>`;
}
function modelDashboard() {
  const liveGames = data.reviews.filter(g => g.live);
  el('metrics').innerHTML = performance(liveGames,'正式预测已复盘');
  const pane = el('learning');
  if (!data.learning) {
    pane.innerHTML = '<div class="empty">当前数据未包含模型权重与学习记录。</div>';
    return;
  }
  const {count, weights, benchmark, updated} = data.learning;
  const latest = updated ? ' · 最近学习 ' + escapeText(updated) : '';
  const bars = Object.entries(weights).map(([name, weight]) =>
    '<div class="weight"><div class="line"><span>' + escapeText(name) +
    '</span><b>' + pct(weight) + '</b></div><meter min="0" max="1" value="' +
    Number(weight) + '"></meter></div>').join('');
  const rows = benchmark.map(row =>
    '<tr><th scope="row">' + escapeText(row.name) + '</th><td>' + Number(row.n) +
    '</td><td>' + (row.n ? pct(row.accuracy) : '—') + '</td><td>' +
    (row.n ? row.loss.toFixed(3) : '—') + '</td></tr>').join('');
  pane.innerHTML = trialPanel(data.race52) + referencePanel(data.competition) + '<div class="panel"><h2>V2 模型权重</h2><p>已从 ' +
    Number(count) + ' 场真实赛前预测中学习' + latest + '</p>' + bars +
    '</div><div class="panel"><h2>历史回测对比</h2>' +
    '<p>命中率衡量首选是否正确。实际赛果的预测概率越高，对数损失越低。</p>' +
    '<table><thead><tr><th>模型</th><th>场次</th><th>命中率</th><th>对数损失</th></tr></thead><tbody>' +
    rows + '</tbody></table></div>';
}
function duelTable(game) {
  if (!game.duel) return '';
  const rows = ['V2', 'V3'].map(name => {
    const p = game.duel[name];
    const first = p.indexOf(Math.max(...p));
    const status = first === result(game) ? '命中' : '未中';
    return `<tr><th scope="row">${name}</th>${p.map(value => '<td>'+pct(value)+'</td>').join('')}
      <td>${labels[first]} · ${status}</td></tr>`;
  }).join('');
  return `<h3>V2 与 V3 赛前预测对比</h3>
    <table><thead><tr><th>模型</th><th>主胜</th><th>平局</th><th>客胜</th><th>首选</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}
function diagnosis(game) {
  const actual = result(game);
  const best = pick(game);
  const prob = actualProbability(game);
  const rank = 1 + game.p.filter(p => p > game.p[actual]).length;
  const gap = (100 * (game.p[best] - game.p[actual])).toFixed(1);
  const note = best === actual
    ? '首选命中。其他两种赛果的合计概率为 ' + pct(1 - prob) + '。'
    : '实际赛果的预测概率排第 ' + rank + '，与首选相差 ' + gap + ' 个百分点。';
  const comparisons = Object.entries(game.experts || {}).map(([name,p]) =>
    '<tr><th scope="row">' + escapeText(name) + '</th><td>' +
    labels[p.indexOf(Math.max(...p))] + '</td><td>' + pct(p[actual]) + '</td></tr>').join('');
  return '<h3>' + (game.live ? '赛前预测复盘' : '历史回测复盘') + '</h3>' +
    '<div class="line"><span>实际赛果 · 赛前概率</span><b>' + labels[actual] + ' · ' + pct(prob) + '</b></div>' +
    '<div class="line"><span>对数损失</span><b>' + logLoss(game).toFixed(3) + '</b></div>' +
    '<p class="note">' + note + '</p>' + duelTable(game) +
    (comparisons ? '<table><thead><tr><th>模型</th><th>首选</th><th>给' +
      labels[actual] + '的概率</th></tr></thead><tbody>' + comparisons + '</tbody></table>' : '');
}
function badge(name) {
  const hue = [...name].reduce((n,c) => (n*31+c.charCodeAt(0))%360,0);
  return '<span class="shield" aria-hidden="true" style="--club:hsl('+hue+' 48% 35%)">'+escapeText(name.slice(0,2).toUpperCase())+'</span>';
}
// The two feeds keep their own clocks. Only the display map may use fallback rows.
function cardId(game) {
  const id = String(game.officialId ?? game.backupId ?? '');
  return cards.get(id)?.unlink ? '' : id;
}
function sameCard(a,b) {
  return ['league','issue','code','start'].every(k=>a[k] && a[k]===b[k]) &&
    ['home','away'].every(side=>{
      const key = side+'Key';
      return a[key] && b[key] ? a[key]===b[key] : a[side] && a[side]===b[side];
    });
}
const age = s => {
  const t = String(s).replace(' ','T');
  return Date.now() - Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(t) ? t : t+'+08:00');
};
const fresh = s => age(s)>=-300000 && age(s)<=7200000;
const validPrices = sp => Array.isArray(sp) && sp.length===3 && sp.every(n=>Number.isFinite(n) && n>1);
function displayCards(book, backup) {
  const rows = new Map(), withheld = new Set(backup?.withheld || []);
  for (const r of book.rows || []) {
    const id = String(r.id);
    const hold = r.status==='待确认' || r.liveSuspended ||
      (r.status==='未开赛' && (r.hadBlocked || withheld.has(id)) && !r.liveHad);
    const stale = r.status==='未开赛' && (r.sp?.length || r.single!=null) && !fresh(r.spSeen || r.hadSeen);
    rows.set(id,hold || stale ? {...r,sp:[],single:null,withheld:hold,expired:!hold} : r);
  }
  for (const b of backup?.rows || []) {
    const id = String(b.id), r = rows.get(id);
    if (r && !sameCard(r,b)) {
      // The browser's newly discovered official row can have no canonical team keys.
      rows.set(id,{...r,unlink:true});
      continue;
    }
    if (r?.liveSuspended || r?.hadBlocked || b.status!=='未开赛' || !(age(b.start)<0) || book.closed?.has(id) || (r && r.status!=='未开赛')) continue;
    const seen = r?.spSeen || r?.hadSeen;
    if (r && !r.withheld && fresh(seen) && (r.liveHad || !fresh(b.observed) || age(seen)<=age(b.observed))) continue;
    const current = fresh(b.observed);
    const sp = current && b.sp?.length===3 && b.sp.every(v=>Number.isFinite(v) && v>1) ? b.sp : [];
    const single = current && [0,1].includes(b.single) ? b.single : null;
    rows.set(id,{...r,...b,sp,single,spUpdated:'',hadSeen:'',withheld:false,expired:!current,backup:backup.source});
  }
  return rows;
}
// Current quote availability is distinct from whichever quote a locked model used.
function currentMarket(g,r) {
  const saved = g.market;
  if (g.comparison?.stage==='void' || r?.withheld || r?.unlink ||
      (r && (r.status!=='未开赛' || r.start!==g.start)) || ((g.officialId || g.backupId) && !cardId(g)))
    return {status:'verify'};
  const observed = r?.backup ? r.observed : r?.spSeen || r?.hadSeen;
  if (r?.liveHad && fresh(observed) && validPrices(r.sp)) {
    const changed = saved?.status!=='quoted' || !validPrices(saved.sp) || r.sp.some((v,i)=>v!==saved.sp[i]);
    return {status:'quoted',source:'official',observed,sp:r.sp,single:r.single,changed};
  }
  if (saved?.status==='verify') return {status:'verify'};
  if (saved?.status==='quoted')
    return fresh(saved.observed) && validPrices(saved.sp) ? saved : {status:'verify'};
  if (fresh(observed) && validPrices(r?.sp))
    return {status:'quoted',source:r.backup ? 'backup':'official',observed,sp:r.sp,single:r.single,
      changed:!!saved || g.comparison?.kind==='local'};
  if (r?.expired || r?.liveSelling || r?.sp?.length || r?.single!=null) return {status:'verify'};
  return {status:r || saved?.status==='pending' ? 'pending':'unlisted'};
}
function coverage(counts) {
  for (const b of el('marketFilter').children) b.querySelector('b').textContent = counts[b.dataset.market];
  const note = {all:'赛程包括未来多轮，竞彩按场次公布赔率。',quoted:'已有非让球胜平负报价，实际销售以中国体彩为准。',
    pending:'已有竞彩编号，暂未收到胜平负报价。',unlisted:'当前竞彩清单未列出这些比赛，后续不一定开售。',
    verify:'报价过期、资料不全或场次有变，等待下次同步核对。'};
  el('coverageNote').textContent = note[marketMode]+' 有新报价后，云端会更新 V5.2 试算。';
}
function fixtureQuote(market) {
  if (market.status!=='quoted') {
    const status = {pending:'已编号 · 待报价',unlisted:'暂未列入竞彩',verify:'待核验 · 报价或场次需更新'};
    return '<div class="card-market"><small>'+status[market.status]+'</small></div>';
  }
  const origin = sources[market.source]+' · '+stamp(market.observed).slice(5)+' 采集';
  return '<div class="card-market"><small>'+esc(origin)+(market.single==null ? ' · 单关待核':'')+
    '</small>'+sp(market)+(market.changed ? '<small class="market-note">官网报价已变，等待云端重算</small>':'')+'</div>';
}
function marketNote(r) {
  if (r?.withheld) return '<small class="market-note">赔率与单关暂停展示</small>';
  if (r?.expired) return '<small class="market-note">赔率与单关待更新</small>';
  if (!r?.backup) return '';
  const note = [r.backup+'备用', stamp(r.observed).slice(5)+' 采集',
    !r.sp.length && '赔率待核', r.single==null && '单关待核'].filter(Boolean);
  return '<small class="market-note">'+note.map(esc).join(' · ')+'</small>';
}
// The issue date groups the ticket. A match can start on the following Beijing day.
function matchInfo(game) {
  const row = game.issue ? game : cards.get(cardId(game));
  const start = row?.start || game.start || '';
  const date = start.slice(0,10) || row?.date || game.date;
  return {game, row, start, date, issue:row?.issue, day:row?.issue || date,
    home:row?.home || nameOf(game.home), away:row?.away || nameOf(game.away)};
}
function actualTime(info, short=false) {
  const value = info.start ? stamp(info.start) :
    info.row?.date ? info.date + ' 时间待定' : info.date + ' 原始日期';
  return short ? value.slice(5) : value;
}
function isPregame(m) {
  return m.game.h == null && (!m.row || m.row.status === '未开赛') && m.start && m.start > chinaNow();
}
function place(m,side) {
  const key = m.row?.[side+'Key'] || m.game[side];
  return m.row?.[side+'Table'] || teamStats.get(m.game.league)?.get(key);
}
function rankText(m,side) {
  const rank = place(m,side)?.rank || m.row?.[side+'Rank'];
  return rank && isPregame(m) ? '<span class="ranking">第 '+Number(rank)+' 名</span>' : '';
}
function teams(m) {
  const team = side => '<b>'+badge(m[side])+esc(m[side])+rankText(m,side)+'</b>';
  const g = m.game;
  return '<div class="teams">'+team('home')+'<em>'+(g.h == null ? 'VS' : Number(g.h)+' : '+Number(g.a))+'</em>'+team('away')+'</div>';
}
function odds(g) {
  return '<div class="line odds">'+g.p.map((v,i) => '<span>'+labels[i]+'<b>'+pct(v)+'</b></span>').join('')+'</div>';
}
function distribution(g) {
  return '<div class="bar">'+g.p.map(v => '<span style="flex:'+Number(v)+'"></span>').join('')+'</div>'+odds(g);
}
function sp(row) {
  if (row?.sp?.length !== 3) return '';
  return '<span class="prices">'+row.sp.map((v,i)=>'<span>'+labels[i]+' <b>'+Number(v).toFixed(2)+'</b></span>').join('')+'</span>';
}
// Only the server snapshot can supply a comparison. Live prices never change a prior call.
const stages = {preview:'赛前试算',locked:'已锁定',waiting:'待核对',reviewed:'已复盘',
  provisional:'暂评 · 待核对',void:'已作废'};
const sources = {official:'中国体彩',backup:'500彩票网备用',local:'无赔率参考'};
const precise = p => (100*p).toFixed(2)+'%';
const models = c => [['V2',c.v2],['V5.2',c.v52]];
const officialModel = g => g.version?.includes('5.2') ? 'V5.2' : 'V2';
const graded = c => ['reviewed','provisional'].includes(c.stage) ? c.result : null;
const firstScore = model => model.scores[0][0];
function verdict(hit) {
  return hit ? '<strong class="hit">命中</strong>' : '<strong class="miss">未中</strong>';
}
function alertLabel(c,model,type) {
  const draw = type==='draw';
  const label = draw ? '平局' : '爆冷';
  if (!draw && c.fav==null) return '<span>爆冷不适用</span>';
  const actual = graded(c), flagged = model[type];
  let suffix = flagged ? '预警' : '未触发';
  if (actual) {
    const happened = result(actual)===(draw ? 1 : 2-c.fav);
    if (flagged) suffix = happened ? '预警命中' : '预警未中';
    else if (happened) suffix = '未预警';
  }
  return '<span class="'+(flagged ? 'triggered':'')+'">'+label+suffix+'</span>';
}
function comparisonCard(g) {
  const c = g.comparison, actual = graded(c);
  const heading = '<div class="duo-meta"><span>'+stages[c.stage]+'</span><small>'+
    sources[c.kind]+' · '+officialModel(g)+' 正式</small></div>';
  const renderSide = (name,m,snapshot) => {
    const top = pick(m);
    const values = m.p.map((p,i)=>'<span class="'+(i===top ? 'leading':'')+'">'+precise(p)+'</span>').join('');
    const verdicts = actual ? '<div class="duo-verdict"><span>'+labels[top]+' '+verdict(top===result(actual))+
      '</span><span>首选比分 '+verdict(firstScore(m)===actual.h+'-'+actual.a)+'</span></div>' : '';
    return '<div class="duo-side"><div class="duo-row"><b>'+name+'</b>'+values+'<b>'+esc(firstScore(m))+
      '</b></div><div class="bar">'+m.p.map(p=>'<span style="flex:'+Number(p)+'"></span>').join('')+
      '</div>'+verdicts+'<div class="duo-alerts">'+alertLabel(snapshot,m,'draw')+alertLabel(snapshot,m,'upset')+'</div></div>';
  };
  const rows = models(c).map(([name,model])=>renderSide(name,model,c)).join('');
  const latest = c.stage==='locked' && g.latest52;
  const revised = latest ? '<div class="duo-latest"><small>赔率更新后试算 · '+esc(stamp(latest.sampled).slice(5))+' · 不计复盘</small>'+
    renderSide('V5.2',latest.v52,latest)+'</div>' : '';
  return '<div class="duo">'+heading+
    '<div class="duo-row duo-legend"><span>模型</span><span>主胜</span><span>平局</span><span>客胜</span><span>首选比分</span></div>'+
    rows+revised+'</div>';
}
function revisedPanel(c) {
  const m = c.v52;
  const scores = m.scores.map(([score,p])=>'<span><b>'+esc(score)+'</b> '+precise(p)+'</span>').join('');
  return '<section class="duo-latest"><h3>V5.2 赔率更新后试算</h3><small>'+
    esc(sources[c.kind])+' · '+esc(stamp(c.sampled))+' 试算 · 不计复盘</small>'+
    '<div class="line odds">'+labels.map((name,i)=>'<span>'+name+'<b>'+precise(m.p[i])+'</b></span>').join('')+'</div>'+
    '<div class="duo-alerts">'+alertLabel(c,m,'draw')+alertLabel(c,m,'upset')+'</div>'+
    '<div class="latest-scores">'+scores+'</div><small>赛后只核对下方的锁定记录。</small></section>';
}
function comparisonPanel(g) {
  const c = g.comparison, actual = graded(c);
  const pair = models(c);
  const row = (name,cell) => '<tr><th scope="row">'+name+'</th>'+
    pair.map(([,m])=>'<td>'+cell(m)+'</td>').join('')+'</tr>';
  const probs = labels.map((name,i)=>row(name,m=>
    '<span class="'+(i===pick(m) ? 'leading':'')+'">'+precise(m.p[i])+'</span>')).join('');
  const scores = ['首选比分','次选比分','第三比分'].map((label,i)=>row(label,m=>{
    if (!m.scores[i]) return '—';
    const [score,p] = m.scores[i];
    return '<b>'+esc(score)+'</b> <small>'+precise(p)+'</small>'+
      (i===0 && actual ? verdict(score===actual.h+'-'+actual.a) : '');
  })).join('');
  const delta = c.v52.p.map((v,i)=>(v-c.v2.p[i])*100);
  const largest = delta.reduce((i,v,j)=>Math.abs(v)>Math.abs(delta[i]) ? j : i,0);
  const gap = delta[largest];
  const difference = Math.abs(gap)<.005 ? '两版胜平负概率接近。' :
    '差异最大的是'+labels[largest]+'，V5.2 比 V2 '+(gap>0 ? '高 ':'低 ')+Math.abs(gap).toFixed(2)+' 个百分点。';
  const origin = c.kind==='local' ? '无赔率参考采用联赛基础概率，忽略赔率因素。' :
    sources[c.kind]+'报价采集于 '+esc(stamp(c.observed))+'。';
  const favorite = c.fav==null ? '无一方达到 50%，爆冷预警不适用。' :
    (c.fav===0 ? '主队':'客队')+'为热门，'+labels[2-c.fav]+'视为爆冷。';
  const status = c.stage==='void' ? '比赛信息变动，本场不评分。' :
    c.stage==='preview' ? '试算随赛前数据更新，尚未锁定。' :
    c.paired ? '两版同步锁定，赛果经体彩核对后计入升级评估。' : '仅作补充对照，不计入升级评估。';
  return (c.stage==='locked' && g.latest52 ? revisedPanel(g.latest52) : '')+
    '<section class="duo-panel"><h3>V2 与 V5.2 对比<span>'+stages[c.stage]+'</span></h3>'+
    (actual ? line(c.stage==='provisional' ? '联赛比分 · 待体彩核对' : '实际赛果',actual.h+'–'+actual.a+' · '+labels[result(actual)]) : '')+
    '<p>'+difference+'</p><table aria-label="双模型赛前预测"><thead><tr><th>预测项目</th>'+
    pair.map(([name])=>'<th scope="col">'+name+(officialModel(g)===name ? ' · 正式':'')+'</th>').join('')+
    '</tr></thead><tbody>'+row('首选赛果',m=>'<b>'+labels[pick(m)]+'</b>'+(actual ? verdict(pick(m)===result(actual)) : ''))+
    probs+scores+row('平局预警',m=>alertLabel(c,m,'draw'))+
    row('爆冷预警',m=>alertLabel(c,m,'upset')+(m.risk!=null ? '<small>'+precise(m.risk)+'</small>' : ''))+
    row('赛前记录',m=>esc(stamp(m===c.v2 ? c.saved : c.sampled).slice(5)))+'</tbody></table>'+
    '<div class="duo-explain"><small>'+origin+status+'</small>'+
    '<small>平局概率达到 '+precise(c.drawCut)+'，或冷门一方胜率达到 '+precise(c.riskCut)+' 时分别预警。V2 沿用 V5.2 的联赛阈值作对照。</small>'+
    '<small>热门按'+(c.kind==='local' ? '联赛基础胜率':'赔率归一化后的胜率')+'达到 50% 判定。'+favorite+'</small>'+
    '<small>V5.2 按胜平负概率调整 V2 的比分分布。复盘分别核对首选赛果和首选比分。</small></div></section>';
}
function item(m,i) {
  const g = m.game, r = m.row;
  const link = ' data-id="'+i+'"';
  const code = r ? esc(r.code)+((m.market || r).single===1 ? '<span class="single">单关</span>' : '') : '';
  const time = actualTime(m,true);
  if (page===FIXTURES || (page===REVIEW && g.comparison)) return '<button class="card'+(g.comparison ? ' compare-card':'')+'"'+link+'><div class="line">'+tag(g.league)+
    '<small>'+code+' '+esc(time)+' ↗</small></div>'+teams(m)+
    (g.comparison ? comparisonCard(g) : distribution(g)+'<small>本场暂无双模型预测</small>')+
    (page===FIXTURES ? fixtureQuote(m.market) : '')+'</button>';
  const unconfirmed = r && r.h==null && data.provisional?.[r.id];
  const score = unconfirmed ? Number(unconfirmed.h)+' : '+Number(unconfirmed.a) :
    (g.h == null ? 'VS' : Number(g.h)+' : '+Number(g.a));
  const main = '<span class="pair"><span>'+esc(m.home)+rankText(m,'home')+'</span>'+
    '<b class="score">'+score+'</b><span>'+esc(m.away)+rankText(m,'away')+'</span></span>';
  const details = page===REVIEW ? odds(g) : page===JC ? sp(r)+marketNote(r) : '';
  let state = page===REVIEW ? (pick(g)===result(g) ? '命中' : '未中') : r?.status || '已完成';
  if (state==='未开赛' && m.start && m.start<=chinaNow()) state='待更新';
  if (unconfirmed && page!==REVIEW) state='待体彩确认';
  return '<button class="match"'+link+'>'+
    '<span class="when">'+tag(g.league)+'<time>'+esc(time)+'</time></span>'+
    '<span class="num">'+code+'</span>'+main+
    '<span class="half">'+(r?.ht ? '半场 '+esc(r.ht) : '')+'</span>'+
    '<span class="market">'+details+'</span>'+
    '<span class="state '+(state==='未开赛' ? 'scheduled':'')+'">'+esc(state)+'<span aria-hidden="true">›</span></span></button>';
}
function venueRecord(v) {
  return v?.played ? [v.w+'胜',v.d+'平',v.l+'负'].join(' ') : '暂无战绩';
}
function teamRecord(v) {
  return '<table><thead><tr><th>赛场</th><th>场次</th><th>胜 / 平 / 负</th><th>进 / 失</th><th>积分</th></tr></thead><tbody>'+
    [[v,'全部'],[v.home,'主场'],[v.away,'客场']].filter(([row])=>row).map(([row,title])=>
    '<tr><th>'+title+'</th><td>'+esc(row.played)+'</td><td>'+[row.w,row.d,row.l].map(esc).join(' / ')+'</td>'+
    '<td>'+[row.gf,row.ga].map(esc).join(' / ')+'</td><td>'+esc(row.points)+'</td></tr>').join('')+'</tbody></table>';
}
function sourceNote(competition) {
  const meta = data.tableSources?.[competition];
  if (!meta) return '';
  return '<small>'+esc(meta.source)+' · '+esc(stamp(meta.updated))+
    (meta.source==='赛果推算' ? ' · 同分按净胜球、进球数排序' : '')+'</small>';
}
function leaders(key, display, row=null, side=null) {
  const book = data.players;
  if (!book) return '';
  const here = row && book.other?.[row.id];
  const meta = here || book.meta?.[key];
  const list = here ? here[side] : row && meta?.league!==row.league ? [] : book.teams?.[key];
  if (!list?.length) return '<p class="caption">'+esc(display)+' · 暂无该赛事球员统计</p>';
  const recent = meta?.updated && Date.now()-Date.parse(meta.updated.replace(' ','T')+':00+08:00') < 4*3600000;
  const current = recent && row && row.start > chinaNow() && row.status==='未开赛' &&
    (here || (meta?.injuryChecked && String(meta.matchId)===String(row.id) && meta.start===row.start));
  const flagged = current && !here ? book.availability?.[key] || [] : [];
  const absences = flagged.filter(p=>p.status && !list.some(member=>member.id===p.id && member.status));
  return '<h4>'+esc(display)+' · 进攻贡献</h4><table class="players"><thead><tr><th>球员</th><th>出场</th><th>首发</th><th>进球</th><th>助攻</th></tr></thead><tbody>'+
    list.map(p=>'<tr><th>'+esc(p.name)+(current && p.status ? ' <span class="injury">'+esc(p.status)+'</span>' : '')+
    '<small>'+esc(p.position || '')+'</small></th>'+[p.played,p.starts,p.goals,p.assists].map(n=>'<td>'+esc(n)+'</td>').join('')+'</tr>').join('')+
    '</tbody></table>'+(absences.length ? '<p class="injury">其他伤停 · '+absences.map(p=>esc(p.name)+'（'+esc(p.status)+'）').join('、')+'</p>':'')+
    '<small>'+[meta?.season,book.source,stamp(meta?.updated || book.updated)].filter(Boolean).map(esc).join(' · ')+'</small>';
}
function matchup(m) {
  if (!isPregame(m)) return '';
  const clubs = ['home','away'].map(side=>place(m,side));
  const left = clubs[0]?.home, right = clubs[1]?.away;
  let html = '<h3>本赛季主客场对比</h3>';
  if (left && right) {
    const compare = (title,values) => '<div class="compare"><b>'+esc(values[0])+'</b><span>'+title+'</span><b>'+esc(values[1])+'</b></div>';
    const both = [left,right];
    html += compare('场地',[m.home+' · 主场',m.away+' · 客场'])+
      compare('联赛排名',clubs.map(v=>v.rank))+
      compare('战绩',both.map(venueRecord))+
      compare('场均积分',both.map(v=>v.played ? (v.points/v.played).toFixed(2) : '—'))+
      compare('胜率',both.map(v=>v.played ? pct(v.w/v.played) : '—'))+
      compare('进 / 失球',both.map(v=>[v.gf,v.ga].join(' / ')))+
      (sourceNote(m.game.league) || '<small>中国体彩网 · 当前赛事排名及战绩</small>');
  } else {
    html += '<p class="caption">暂无双方主客场战绩</p>';
  }
  html += '<h3>关键球员</h3><small>按进球和助攻之和展示前 3 人，伤停以该场已发布信息为准。</small>';
  for (const side of ['home','away']) html += leaders(m.row?.[side+'Key'] || m.game[side],m[side],m.row,side);
  return html+'<p class="caption">排名、战绩和球员数据用于对阵分析。正式预测仍沿用已验证模型。</p>';
}
function modelPanel(g, review) {
  if (!g?.p) return '';
  if (g.comparison) {
    const scores = g.scores?.slice(3).map(([score,p])=>line(score,pct(p))).join('');
    return (g.xg?.length ? '<h3>正式模型补充数据</h3>'+line('预计进球 · 主 / 客',g.xg.map(v=>Number(v).toFixed(2)).join(' / ')) : '')+
      (scores ? '<small>第 4、5 顺位比分</small>'+scores : '')+
      (review && g.comparison.stage==='reviewed' ? diagnosis(g) : '');
  }
  return '<h3>'+(review && !g.live ? '历史回测' : '赛前预测')+'</h3>'+distribution(g)+
    (review && g.live ? '<small>本场没有赛前双模型记录，仅复盘已保存的预测。</small>' : '')+
    line('模型首选',labels[pick(g)])+line('预测版本',g.version || 'poisson-1')+
    (review ? diagnosis(g) : '')+
    (g.xg?.length ? line('模型预计进球 · 主 / 客',g.xg.map(v=>Number(v).toFixed(2)).join(' / ')) : '')+
    (g.scores?.length ? '<h3>最可能的比分</h3>'+g.scores.slice(0,5).map(([score,p]) => line(score,pct(p))).join('') : '');
}
function matchPanel(m) {
  const r = m.row;
  const related = m.game.p ? m.game : predictions.get(String(r?.id));
  const market = related && isPregame(m) ? currentMarket(related,r) : null;
  const heading = [m.game.league, r?.code, (market || r)?.single===1 ? '单关' : '', r?.issue && '编号日 '+issueCode(r.issue)].filter(Boolean).map(esc).join(' · ');
  const quote = market ? '' : sp(r);
  const pending = r && r.h==null && data.provisional?.[r.id];
  return '<small>'+heading+'</small>'+teams(m)+
    line(m.start ? '北京时间' : '比赛日期',actualTime(m))+
    (pending ? line('联赛比分 · 待体彩确认',pending.h+' : '+pending.a) : '')+
    (r?.startSource==='历史赛程换算' ? '<small>开球时间由历史赛程换算</small>' : '')+
    (r?.ht ? line('半场比分',r.ht) : '')+
    (market ? fixtureQuote(market) : '')+
    (related?.comparison ? comparisonPanel(related) : '')+
    (quote ? '<h3>竞彩胜平负 · 固定奖金</h3>'+quote+
      (r.spUpdated ? '<small>报价时间 '+esc(stamp(r.spUpdated))+'</small>' : '') : '')+
    (market ? '' : marketNote(r))+
    (market?.status==='quoted' || (!market && r?.backup && r.single!=null) ?
      line('胜平负单关标记',(market || r).single==null ? '待核' : (market || r).single===1 ? '是' : '否') : '')+
    (r ? '<a class="official" href="'+officialURL(r.id)+'" target="_blank" rel="noopener noreferrer">中国体彩网 · 赛事详情 ↗</a>' : '')+
    matchup(m)+modelPanel(related,page===REVIEW || related?.h!=null);
}
function standings(q) {
  const tables = Object.entries(data.tables || {}).filter(([name])=>!league || league===name);
  visible = [];
  const rendered = tables.map(([name,rows])=>{
    const list = rows.map(v=>({team:v.team,stats:venue ? v[venue] : v,overall:v})).filter(t=>t.stats);
    if (venue) list.sort(({stats:a},{stats:b})=>b.points-a.points || (b.gf-b.ga)-(a.gf-a.ga) || b.gf-a.gf);
    const body = list.map(({team,stats,overall},i)=>{
      const display = nameOf(team);
      if (q && ![display,team,...(data.players?.teams?.[team] || []).map(p=>p.name)].join(' ').toLowerCase().includes(q)) return '';
      const n = visible.push({display,team,overall,name})-1;
      const rank = venue ? i+1 : overall.rank;
      return '<tr><td><b>'+esc(rank)+'</b></td><th scope="row"><button data-id="'+n+'">'+esc(display)+' ›</button></th>'+
        [stats.played,stats.w,stats.d,stats.l,stats.gf+' / '+stats.ga,stats.gf-stats.ga,stats.points].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
    }).join('');
    return body ? '<h3>'+tag(name)+' '+sourceNote(name)+'</h3><div class="table standings"><table><thead><tr>'+
      ['名次','球队','场','胜','平','负','进 / 失','净胜','积分'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>' : '';
  });
  el('list').innerHTML = rendered.join('') || '<div class="empty">暂无匹配的球队</div>';
}
function clubPanel(v) {
  return '<small>'+esc(v.name)+' · 总榜第 '+esc(v.overall.rank)+' 名</small><h2>'+esc(v.display)+'</h2>'+
    teamRecord(v.overall)+sourceNote(v.name)+leaders(v.team,v.display);
}
function dayBar(rows,date,today) {
  const days = [...new Set(rows.filter(r=>!r.archive).map(r=>r.issue))].sort();
  const past = days.filter(d=>d<today).reverse();
  const actual = [past[0],days.find(d=>d===today),...days.filter(d=>d>today),...past.slice(1)].filter(Boolean);
  const choices = [['','近期全部'],...actual.map(d=>[d,(d===today ? '今天' : weekday(d))+' '+d.slice(5)])];
  const keepScroll = el('issues').scrollLeft;
  el('issues').innerHTML = choices.map(([d,name])=>'<button data-date="'+esc(d)+'" aria-pressed="'+(d===date)+'" class="'+
    (d===date ? 'active':'')+'">'+esc(name)+'</button>').join('');
  el('issues').scrollLeft = keepScroll;
}
function sectionTitle(m,total) {
  const day = m.day;
  const label = m.issue ? '编号日期 '+issueCode(day) : m.start ? '北京时间' : '原始日期';
  return '<h3 class="group"><span>'+esc(weekday(day)+' '+day)+'</span><small>'+esc(label)+'</small><small>共 '+total+' 场</small></h3>';
}
function render(size=36) {
  if (!data) return;
  limit = size;
  const jc = page===JC, model = page===MODELS, board = page===STANDINGS;
  const book = data.official || {};
  cards = displayCards(book,data.backupOdds);
  predictions = new Map([...data.fixtures,...data.reviews.filter(r=>r.live)].filter(cardId).map(g=>[cardId(g),g]));
  el('updated').textContent = jc ? ['中国体彩网',book.live || (book.updated && '同步于 '+stamp(book.updated)),'北京时间'].filter(Boolean).join(' · ') :
    [data.updated && '更新于 '+data.updated,data.status].filter(Boolean).join(' · ');
  const snapshots = Object.entries(book.times || {}).filter(([k])=>!book.confirmed?.includes(k))
    .map(([k,v])=>k+' '+stamp(v).slice(5));
  const warnings = [];
  if (jc && book.warning && (!book.confirmed || snapshots.length))
    warnings.push('体彩快照 · '+(snapshots.join(' · ') || stamp(book.updated)));
  if (jc || page===FIXTURES) {
    if (book.salePaused) warnings.push('官网提示当前暂停销售，已公布的赔率仍可查看。');
    const rows = [...cards.values()].filter(r=>(jc || predictions.has(String(r.id))) && (!league || r.league===league));
    if (page===FIXTURES && [...cards.values()].some(r=>r.liveHad && !predictions.has(String(r.id)) &&
        Object.hasOwn(data.tables || {},r.league) && r.start>chinaNow()))
      warnings.push('有新报价尚未匹配到联赛赛程，等待云端核对。');
    if (rows.some(r=>r.backup && !r.expired)) {
      const kept = data.backupOdds.status==='保留上次快照' ? '沿用上次采集的' : '使用';
      warnings.push('五大联赛部分场次'+kept+'500彩票网备用赔率和单关标记，采集时间见各场。');
    }
    if (rows.some(r=>r.expired && r.start>chinaNow()))
      warnings.push('已隐藏过期的赛前赔率和单关标记。');
    if (data.backupOdds?.missing && !book.confirmed?.includes('固定奖金'))
      warnings.push('五大联赛仍有 '+Number(data.backupOdds.missing)+' 场竞彩数据待核对。');
  }
  el('warning').textContent = warnings.join(' ');
  el('types').hidden = page!==REVIEW;
  const showCompare = page===FIXTURES || (page===REVIEW && live);
  el('compareFilter').hidden = !showCompare;
  el('compareFilter').querySelector('[data-mode="quoted"]').hidden = page===FIXTURES;
  el('coverage').hidden = page!==FIXTURES;
  el('learning').hidden = !model;
  el('metrics').hidden = board || jc || page===FIXTURES;
  el('venues').hidden = !board;
  el('issues').hidden = !jc;
  el('dateLabel').hidden = el('onlySingle').hidden = board;
  el('dateLabel').firstElementChild.textContent = jc ? '编号日' : '日期';
  el('date').setAttribute('aria-label',jc ? '竞彩编号日期' : '竞彩编号日或非竞彩开球日期');
  el('query').placeholder = board ? '球队 / 球员' : '搜索球队';
  el('query').setAttribute('aria-label',board ? '搜索球队或球员' : '搜索球队或场次');
  document.querySelector('.controls').hidden = el('list').hidden = model;
  el('more').hidden = true;
  el('context').textContent = '';
  if (model) return modelDashboard();
  const q = el('query').value.trim().toLowerCase();
  if (board) {
    el('context').textContent = venue ? '按场地积分、净胜球和进球数排序 · 点球队查看球员' : '排名随完赛数据更新 · 点球队查看主客场战绩和关键球员';
    return standings(q);
  }
  const date = el('date').value;
  const single = el('single').checked;
  const today = chinaNow().slice(0,10);
  const source = jc ? [...cards.values()] : page===HISTORY ? data.matches : page===REVIEW ? data.reviews : data.fixtures;
  const games = [], counts={all:0,quoted:0,pending:0,unlisted:0,verify:0};
  for (const g of source) {
    if ((league && g.league!==league) || (jc && g.archive && !date && !q) || (page===REVIEW && Boolean(g.live)!==live)) continue;
    if (showCompare && !matchesMode(g.comparison) && !(page===FIXTURES && g.comparison?.stage==='locked' && matchesMode(g.latest52))) continue;
    const m = matchInfo(g);
    if (page===FIXTURES) m.market=currentMarket(g,m.row);
    if ((date && date!==m.day) || (single && (m.market || m.row)?.single!==1)) continue;
    if (q && ![m.home,m.away,g.home,g.away,m.row?.homeKey,m.row?.awayKey,m.row?.code,m.row?.id,
      m.row?.league,m.issue && issueCode(m.issue)].join(' ').toLowerCase().includes(q)) continue;
    if (page===FIXTURES) {
      counts.all++;
      counts[m.market.status]++;
      if (marketMode!=='all' && m.market.status!==marketMode) continue;
    }
    games.push(m);
  }
  const asc = page===FIXTURES;
  const next = new Map();
  if (jc) {
    const now = chinaNow();
    for (const m of games) {
      if (m.game.h!=null || !m.start || m.row.status==='已取消' || data.provisional?.[m.row.id]) continue;
      if (m.start < now && Date.parse(m.start+'+08:00') < Date.now()-4*3600000) continue;
      if (!next.has(m.day) || m.start<next.get(m.day)) next.set(m.day,m.start);
    }
  }
  games.sort((a,b)=>{
    if (a.day!==b.day) {
      if (jc && next.has(a.day)!==next.has(b.day)) return next.has(a.day) ? -1 : 1;
      if (jc && next.has(a.day)) return next.get(a.day).localeCompare(next.get(b.day));
      return (asc ? 1 : -1)*a.day.localeCompare(b.day);
    }
    if (!!a.issue!==!!b.issue) return a.issue ? -1 : 1;
    if (a.issue) return String(a.row.code).localeCompare(String(b.row.code),'zh-CN',{numeric:true});
    return a.start.localeCompare(b.start);
  });
  if (jc) {
    dayBar(source,date,today);
    el('context').textContent = '按编号日分组，开球用北京时间。'+
      (games.some(m=>m.row.archive) ? '早期归档仅含五大联赛。' : '点比赛看详情。');
  } else {
    el('context').textContent = '竞彩按编号日分组，其余按北京时间分组。无开球时间时保留原始日期。';
    if (showCompare) el('context').textContent = '竞彩按编号日分组，时间为北京时间。V2 按 V5.2 阈值提示风险，任一版预警即可筛出。点比赛看前三比分。';
    if (page===FIXTURES) {
      coverage(counts);
    } else if (page===HISTORY) {
      el('metrics').innerHTML = stats([['已完赛',games.length],...labels.map((label,i)=>[label,games.filter(m=>result(m.game)===i).length])]);
    } else el('metrics').innerHTML = performance(games.map(m=>m.game),live ? '正式模型已复盘' : '历史回测');
  }
  const key = m => m.day + (m.issue ? 'issue' : m.start ? 'start' : 'original');
  let end = Math.min(size,games.length);
  while (end && end<games.length && key(games[end-1])===key(games[end])) end++;
  visible = games.slice(0,end);
  el('more').hidden = games.length<=end;
  const groups = new Map();
  visible.forEach((m,i)=>{
    const k = key(m);
    if (!groups.has(k)) groups.set(k,{m,items:[],dual:false});
    const group = groups.get(k);
    if (page===REVIEW && m.game.comparison) group.dual=true;
    group.items.push(item(m,i));
  });
  const empty = page===REVIEW && live && !data.reviews.some(g=>g.live)
    ? '赛前预测将在赛果同步后自动复盘。可切换到「历史回测」查看模型表现。'
    : q || league || date || single || compareMode!=='all' || marketMode!=='all' ? '当前条件下没有比赛，请调整筛选。' : '暂无比赛记录，可尝试更新数据。';
  const style = asc ? 'grid' : 'table '+(page===REVIEW ? 'reviews' : page===HISTORY ? 'results' : 'schedule');
  el('list').innerHTML = [...groups.values()].map(({m,items,dual})=>sectionTitle(m,items.length)+'<div class="'+(dual?'grid dual-review':style)+'">'+items.join('')+'</div>').join('') ||
    '<div class="empty">'+empty+'</div>';
}
el('list').onclick = event => {
  const button = event.target.closest('[data-id]');
  if (!button) return;
  const item = visible[button.dataset.id];
  const details = el('details');
  details.querySelector('article').innerHTML = page===STANDINGS ? clubPanel(item) : matchPanel(item);
  details.showModal();
  details.scrollTop = 0;
};
el('details').onclick = event => {
  const modal = event.currentTarget;
  if (event.target===modal) {
    const box = modal.getBoundingClientRect();
    if (event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom) modal.close();
  }
};
const cloud = !['127.0.0.1','localhost'].includes(location.hostname) || location.port !== '8765';
const syncLabel = cloud ? '↻ 刷新数据' : '↻ 更新数据';
function indexData() {
  const now = chinaNow();
  data.fixtures = data.fixtures.filter(g=>!g.start || g.start>now);
  teamStats = new Map(Object.entries(data.tables || {}).map(([lg,list])=>[lg,new Map(list.map(v=>[v.team,v]))]));
}
async function load(update=false) {
  const button = el('sync');
  const previous = data;
  button.disabled = true;
  button.textContent = '同步中…';
  el('error').textContent = '';
  try {
    if (update && !cloud) {
      const response = await fetch('/api/update',{method:'POST'});
      if (!response.ok) throw Error('同步失败，请检查数据源或稍后重试。');
    }
    const response = await fetch(cloud ? './data.json' : '/api/data',{cache:'no-store'});
    if (!response.ok) throw Error('无法读取比赛数据。');
    data = await response.json();
    if (data.competition) {
      const title = 'FootballMind ' + data.competition.champion;
      document.title = title + ' · 五大联赛';
      document.querySelector('.top strong').lastChild.textContent = ' ' + title;
    }
    indexData();
    render(limit);
    const snapshot = data;
    window.refreshSporttery?.(data,()=>{
      if (snapshot!==data) return;
      indexData();
      if (!el('details').open) render(limit);
      else el('details').addEventListener('close',()=>render(limit),{once:true});
    });
  } catch (err) {
    if (!data) el('updated').textContent = '';
    else if (data===previous) render(limit);
    el('error').textContent = err.message;
  } finally {
    button.disabled = false;
    button.textContent = syncLabel;
  }
}
el('sync').onclick = () => load(true);
// Shared links keep the lottery issue independent of the viewer’s time zone.
function initialView() {
  const params = new URLSearchParams(location.search);
  const index = ['schedule','fixtures','standings','history','review','models'].indexOf(params.get('view'));
  if (index>0) el('pages').children[index].click();
  if (index===FIXTURES)
    [...el('marketFilter').children].find(b=>b.dataset.market===params.get('market'))?.click();
  const issue = params.get('issue') || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(issue)) el('date').value = issue;
}
initialView();
load();
setInterval(() => {
  if (!document.hidden && !el('sync').disabled && !el('details').open) load();
}, cloud ? 600000 : 60000);

const el = id => document.getElementById(id);
const labels = ['主胜', '平局', '客胜'];
const pct = n => (100 * n).toFixed(1) + '%';
const escapeText = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const pick = game => game.p.indexOf(Math.max(...game.p));
const result = game => game.h > game.a ? 0 : game.h === game.a ? 1 : 2;
let data, page = 0, league = '', live = true, limit = 36, visible = [];

function tabs(id, change) {
  const buttons = [...el(id).querySelectorAll('button')];
  buttons.forEach((button,index) => button.onclick = () => {
    buttons.forEach(item => item.classList.toggle('active',item === button));
    change(index,button.textContent);
    render();
  });
}
tabs('pages',(index,title) => {
  page = index;
  el('heading').textContent = title;
  el('date').value = '';
});
tabs('leagues',(index,title) => league = index ? title : '');
tabs('types',index => live = !index);
el('query').oninput = el('date').onchange = () => render();
el('reset').onclick = () => {
  el('query').value = el('date').value = '';
  el('leagues').firstElementChild.click();
};
el('more').onclick = () => render(limit + 36);

function stats(items) {
  return items.map(([label,value]) => '<div class="stat"><small>'+label+'</small><b>'+value+'</b></div>').join('');
}
function performance(games, title) {
  const count = games.length;
  const hits = games.filter(g => pick(g) === result(g)).length;
  const loss = games.reduce((total,g) => total - Math.log(Math.max(g.p[result(g)],1e-15)),0);
  return stats([[title,count],['首选命中',hits],['命中率',count ? pct(hits/count) : '—'],['对数损失 · 越低越好',count ? (loss/count).toFixed(3) : '—']]);
}
function badge(name) {
  const hue = [...name].reduce((n,c) => (n*31+c.charCodeAt(0))%360,0);
  return '<span class="shield" aria-hidden="true" style="--club:hsl('+hue+' 48% 35%)">'+escapeText(name.slice(0,2).toUpperCase())+'</span>';
}
function teams(g) {
  const team = name => '<b>'+badge(name)+escapeText(name)+'</b>';
  return '<div class="teams">'+team(g.home)+'<em>'+(g.h == null ? 'VS' : g.h+' : '+g.a)+'</em>'+team(g.away)+'</div>';
}
function odds(g) {
  return '<div class="line odds">'+g.p.map((v,i) => '<span>'+labels[i]+'<b>'+pct(v)+'</b></span>').join('')+'</div>';
}
function distribution(g) {
  return '<div class="bar">'+g.p.map(v => '<span style="flex:'+Number(v)+'"></span>').join('')+'</div>'+odds(g);
}
function item(g,i) {
  const tag = '<div class="tag">'+escapeText(g.league)+'</div>';
  if (!page) return '<button class="card" data-id="'+i+'"><div class="line">'+tag+'<small>'+escapeText(g.time)+' 英国时间 · 比分分析 ↗</small></div>'+teams(g)+distribution(g)+'</button>';
  const score = tag+'<span>'+escapeText(g.home)+'</span><b>'+g.h+' : '+g.a+'</b><span>'+escapeText(g.away)+'</span>';
  if (page === 1) return '<div class="row">'+score+'</div>';
  return '<button class="row" data-id="'+i+'">'+score+odds(g)+'<b>'+(pick(g) === result(g) ? '命中' : '未中')+'</b></button>';
}
function render(size=36) {
  if (!data) return;
  limit = size;
  el('types').hidden = page !== 2;
  const q = el('query').value.trim().toLowerCase();
  const date = el('date').value;
  const source = [data.fixtures,data.matches,data.reviews][page];
  const games = source.filter(g => (!league || g.league === league) &&
    (!date || date === g.date) && (page !== 2 || Boolean(g.live) === live) &&
    (g.home+' '+g.away).toLowerCase().includes(q));
  games.sort((a,b) => (page ? -1 : 1)*a.date.localeCompare(b.date));
  const backtest = data.reviews.filter(g => !g.live);
  const hits = backtest.filter(g => pick(g) === result(g)).length;
  if (page === 0) {
    el('metrics').innerHTML = stats([['当前赛程',games.length],['全部历史赛果',data.matches.length.toLocaleString()],['全联赛回测命中率',backtest.length ? pct(hits/backtest.length) : '—'],['已复盘赛前预测',data.reviews.length-backtest.length]]);
  } else if (page === 1) {
    el('metrics').innerHTML = stats([['已完赛',games.length],...labels.map((label,i) => [label,games.filter(g => result(g)===i).length])]);
  } else {
    el('metrics').innerHTML = performance(games,live ? '赛前记录' : '历史回测');
  }
  visible = games.slice(0,limit);
  el('more').hidden = games.length <= limit;
  const groups = new Map();
  visible.forEach((g,i) => {
    if (!groups.has(g.date)) groups.set(g.date,[]);
    groups.get(g.date).push(item(g,i));
  });
  const empty = page === 2 && live && !data.reviews.some(g => g.live)
    ? '赛前预测将在赛果同步后自动复盘。可切换到「历史回测」查看模型表现。'
    : q || league || date ? '当前条件下没有比赛，请调整筛选。' : '暂无比赛记录，可尝试更新数据。';
  el('list').innerHTML = [...groups].map(([day,items]) => '<h3>'+escapeText(day)+'<small>'+new Date(day+'T12:00').toLocaleDateString('zh-CN',{weekday:'long'})+'</small></h3><div class="'+(page ? 'table':'grid')+'">'+items.join('')+'</div>').join('') || '<div class="empty">'+empty+'</div>';
}
el('list').onclick = event => {
  const button = event.target.closest('[data-id]');
  if (!button) return;
  const g = visible[button.dataset.id];
  const line = (a,b) => '<div class="line"><span>'+escapeText(a)+'</span><b>'+escapeText(b)+'</b></div>';
  const details = el('details');
  details.querySelector('article').innerHTML = '<small>'+escapeText(g.date+' · '+g.league)+'</small>'+teams(g)+distribution(g)+
    line('模型首选',labels[pick(g)])+(page === 2 ? line('实际结果',labels[result(g)]) : '')+
    (g.xg?.length ? line('模型预计进球 · 主 / 客',g.xg.map(v => v.toFixed(2)).join(' / ')) : '')+
    (g.scores?.length ? '<h3>最可能的比分</h3>'+g.scores.slice(0,5).map(([score,p]) => line(score,pct(p))).join('') : '');
  details.showModal();
};
const cloud = !['127.0.0.1','localhost'].includes(location.hostname) || location.port !== '8765';
const syncLabel = cloud ? '↻　刷新页面数据' : '↻　更新数据';
function upcoming(game) {
  const london = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'Europe/London', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  });
  return game.date + ' ' + game.time > london.format(new Date());
}
async function load(update=false) {
  const button = el('sync');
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
    if (cloud) data.fixtures = data.fixtures.filter(upcoming);
    el('updated').textContent = [data.updated && '更新于 '+data.updated,data.status].filter(Boolean).join(' · ');
    render(limit);
  } catch (err) {
    if (!data) el('updated').textContent = '';
    el('error').textContent = err.message;
  } finally {
    button.disabled = false;
    button.textContent = syncLabel;
  }
}
el('sync').onclick = () => load(true);
load();
setInterval(() => { if (!el("sync").disabled) load(); }, cloud ? 600000 : 60000);
setInterval(() => {
  if (!document.hidden && !el('sync').disabled && !el('details').open) load();
setInterval(() => { if (!el("sync").disabled) load(); }, cloud ? 600000 : 60000);
}, 300000);

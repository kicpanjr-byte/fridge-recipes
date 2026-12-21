'use strict';
const KEY = 'fridge-recipes-v1';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const todayStr = () => ymd(new Date());
const shortDate = s => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Number(m[1]) + '/' + Number(m[2]) : ''; };
const UNIT = '개';
const r2 = n => Math.round(n * 100) / 100;
const fmt = n => String(r2(n));
// 입력한 수량 글자를 숫자로 바꾼다. 잘못된 값이면 def를 돌려준다.
function parseQty(v, def) {
  const n = parseFloat(String(v).replace(',', '.'));
  return isFinite(n) && n >= 0 ? r2(n) : def;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const CAT_OF = {};
for (const [cat, list] of Object.entries(CATALOG)) list.forEach(n => (CAT_OF[n] = cat));
PANTRY_ALL.forEach(n => (CAT_OF[n] = '양념'));
const LOCS = ['냉장', '냉동', '실온'];
const RCATS = ['전체', '찌개·국', '볶음·구이', '반찬', '밥·면', '전·간식'];

// 입력한 이름을 대표 재료명으로 바꾼다 (삼겹살 → 돼지고기)
function canon(name) {
  const n = String(name).replace(/\s+/g, '').trim();
  if (CAT_OF[n]) return n;
  if (ALIASES[n]) return ALIASES[n];
  return n;
}

let S = load();
function load() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { s = {}; }
  return {
    items: (Array.isArray(s.items) ? s.items : []).map(i => Object.assign(i, { qty: typeof i.qty === 'number' && i.qty >= 0 ? i.qty : 1 })),
    pantry: Array.isArray(s.pantry) ? s.pantry : PANTRY_DEFAULT.slice(),
    cart: Array.isArray(s.cart) ? s.cart : [],
    custom: Array.isArray(s.custom) ? s.custom : [],
    fav: Array.isArray(s.fav) ? s.fav : []
  };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('저장하지 못했습니다'); }
}

const UI = { tab: 'fridge', filter: '전체', rcat: '전체', q: '', loc: '냉장', quickOpen: false };

/* ---------- 계산 ---------- */
function dday(exp) {
  if (!exp) return null;
  const d = new Date(exp + 'T00:00:00');
  if (isNaN(d)) return null;
  return Math.round((d - today()) / 86400000);
}
function ddayLabel(n) {
  if (n === null) return '';
  if (n < 0) return '지남';
  if (n === 0) return '오늘까지';
  return 'D-' + n;
}
function ownedKeys() {
  const set = new Set(S.pantry);
  S.items.forEach(i => { if (i.qty > 0) set.add(i.key); });
  return set;
}
function urgentKeys() {
  const set = new Set();
  S.items.forEach(i => { const n = dday(i.exp); if (i.qty > 0 && n !== null && n <= 3) set.add(i.key); });
  return set;
}
function allRecipes() {
  return RECIPES.concat(S.custom.map(c => Object.assign({ custom: true }, c)));
}
function analyze(r, own, urgent) {
  const have = [], miss = [];
  r.main.forEach(slot => {
    const alts = Array.isArray(slot) ? slot : [slot];
    const hit = alts.find(a => own.has(a));
    if (hit) have.push(hit); else miss.push(alts);
  });
  const subHave = r.sub.filter(s => own.has(s));
  const used = have.concat(subHave);
  return {
    r, have, miss, subHave,
    total: r.main.length,
    seasonMiss: r.season.filter(s => !own.has(s)),
    urgent: used.filter(k => urgent.has(k))
  };
}
function ranked() {
  const own = ownedKeys(), urgent = urgentKeys();
  return allRecipes().map(r => analyze(r, own, urgent)).sort((a, b) =>
    a.miss.length - b.miss.length ||
    b.urgent.length - a.urgent.length ||
    b.have.length / b.total - a.have.length / a.total ||
    b.subHave.length - a.subHave.length ||
    a.r.min - b.r.min);
}

/* ---------- 동작 ---------- */
function addItem(name, loc, exp, bought, qty) {
  name = String(name).trim();
  if (!name) return false;
  const key = canon(name);
  const q = qty === undefined ? 1 : qty;
  const ex = S.items.find(i => i.name === name || (i.key === key && i.name === key));
  if (ex) { // 이미 있는 재료는 수량만 더한다
    ex.qty = r2(ex.qty + q);
    if (exp) ex.exp = exp;
    save(); toast(`${ex.name} ${fmt(q)}${UNIT} 더함 (모두 ${fmt(ex.qty)}${UNIT})`);
    return true;
  }
  S.items.push({ id: uid(), name, key, loc: loc || '냉장', exp: exp || '', bought: bought || todayStr(), qty: q });
  save();
  return true;
}
function setQty(id, q) {
  const i = S.items.find(x => x.id === id);
  if (!i) return;
  q = Math.max(0, r2(q));
  if (q === 0 && confirm(`${i.name}을(를) 다 썼어요. 냉장고에서 뺄까요?`)) S.items = S.items.filter(x => x.id !== id);
  else i.qty = q;
  save();
}
function removeItemByKey(key) {
  S.items = S.items.filter(i => i.key !== key);
  save();
}
function addCart(name) {
  name = String(name).trim();
  if (!name || S.cart.some(c => c.name === name)) return;
  S.cart.push({ id: uid(), name, done: false });
  save();
}

/* ---------- 화면: 냉장고 ---------- */
function viewFridge() {
  const groups = LOCS.map(loc => ({ loc, list: S.items.filter(i => i.loc === loc) })).filter(g => g.list.length);
  const ownedNames = new Set(S.items.map(i => i.key));
  let h = `
  <form data-form="add">
    <div class="addbar">
      <input name="name" type="text" placeholder="재료 이름" autocomplete="off" enterkeyhint="done" aria-label="재료 이름">
      <input name="qty" class="qty" type="text" inputmode="decimal" value="1" autocomplete="off" aria-label="수량">
      <span class="unit">${UNIT}</span>
      <button class="btn primary" type="submit">추가</button>
    </div>
    <div class="dates">
      <label>구입한 날<input name="bought" type="date" value="${todayStr()}" max="${todayStr()}"></label>
      <label>유통기한 (선택)<input name="exp" type="date"></label>
    </div>
  </form>
  <div class="seg" role="group" aria-label="보관 위치">
    ${LOCS.map(l => `<button type="button" class="${UI.loc === l ? 'on' : ''}" data-act="loc" data-v="${l}">${l}</button>`).join('')}
  </div>
  <button class="linkbtn" data-act="quick">${UI.quickOpen ? '▲ 빠른 추가 접기' : '▼ 자주 쓰는 재료에서 고르기'}</button>`;
  if (UI.quickOpen) {
    h += `<div class="quick">` + Object.entries(CATALOG).map(([cat, list]) => `
      <div class="qcat">${cat}</div>
      <div class="chips">${list.map(n => `<button class="chip ${ownedNames.has(n) ? 'on' : ''}" data-act="toggle" data-v="${n}">${ownedNames.has(n) ? '✓ ' : ''}${n}</button>`).join('')}</div>`).join('') + `</div>`;
  }
  if (!S.items.length) {
    h += `<div class="empty"><div class="big">🧊</div><p>냉장고가 비어 있어요.<br>위에 재료를 입력하거나 '자주 쓰는 재료'에서 골라 보세요.</p></div>`;
  } else {
    h += `<p class="hint">쓸 때마다 − 를 누르거나 숫자를 직접 고치세요. 이름을 누르면 날짜·보관 위치를 바꿀 수 있어요.</p>`;
    groups.forEach(g => {
      const list = g.list.slice().sort((a, b) => (dday(a.exp) ?? 9999) - (dday(b.exp) ?? 9999));
      h += `<h2>${g.loc} <span class="count">${list.length}</span></h2><ul class="ilist">` + list.map(i => {
        const n = dday(i.exp);
        const cls = n === null ? '' : n < 0 ? 'bad' : n <= 3 ? 'warn' : 'ok';
        const nm = esc(i.name);
        return `<li class="${i.qty > 0 ? '' : 'out'}">
          <button class="iname" data-act="edit" data-id="${i.id}"><b>${nm}</b>${n !== null ? `<span class="dd ${cls}">${ddayLabel(n)}</span>` : ''}${shortDate(i.bought) ? `<span class="bt">${shortDate(i.bought)} 구입</span>` : ''}${i.qty > 0 ? '' : '<span class="bt">다 씀</span>'}</button>
          <div class="step">
            <button data-act="dec" data-id="${i.id}" aria-label="${nm} 하나 줄이기">−</button>
            <input type="text" inputmode="decimal" data-qty="${i.id}" value="${fmt(i.qty)}" autocomplete="off" aria-label="${nm} 수량">
            <button data-act="inc" data-id="${i.id}" aria-label="${nm} 하나 늘리기">+</button>
            <span class="unit">${UNIT}</span>
          </div></li>`;
      }).join('') + `</ul>`;
    });
  }
  return h;
}

/* ---------- 화면: 레시피 ---------- */
function missText(alts) { return alts.join(' 또는 '); }
const metaOf = r => r.custom ? "내 레시피" : `${r.min}분 · ${esc(r.level)}`;
function searchUrl(site, q) {
  q = encodeURIComponent(q);
  if (site === 'man') return 'https://www.10000recipe.com/recipe/list.html?q=' + q;
  if (site === 'yt') return 'https://www.youtube.com/results?search_query=' + q;
  return 'https://search.naver.com/search.naver?query=' + q;
}
function viewRecipes() {
  let list = ranked();
  const ready = list.filter(a => !a.miss.length).length;
  const q = UI.q.replace(/\s+/g, '');
  if (q) list = list.filter(a => a.r.name.replace(/\s+/g, '').includes(q) || a.r.main.flat().concat(a.r.sub).some(n => n.includes(q) || canon(q) === n));
  if (UI.rcat !== '전체') list = list.filter(a => a.r.cat === UI.rcat);
  if (UI.filter === '바로 가능') list = list.filter(a => !a.miss.length);
  else if (UI.filter === '조금 부족') list = list.filter(a => a.miss.length >= 1 && a.miss.length <= 2 && a.have.length);
  else if (UI.filter === '즐겨찾기') list = list.filter(a => S.fav.includes(a.r.name));

  const urgentItems = S.items.filter(i => { const n = dday(i.exp); return i.qty > 0 && n !== null && n <= 3; });
  let h = `<input class="search" type="search" placeholder="요리 이름이나 재료로 찾기" value="${esc(UI.q)}" data-input="q" aria-label="레시피 검색" enterkeyhint="search">
  <div class="scroller">${['전체', '바로 가능', '조금 부족', '즐겨찾기'].map(f => `<button class="pill ${UI.filter === f ? 'on' : ''}" data-act="filter" data-v="${f}">${f}${f === '바로 가능' ? ' ' + ready : ''}</button>`).join('')}</div>
  <div class="scroller">${RCATS.map(c => `<button class="pill sub ${UI.rcat === c ? 'on' : ''}" data-act="rcat" data-v="${c}">${c}</button>`).join('')}</div>`;
  if (urgentItems.length) h += `<div class="banner">⏰ 빨리 써야 하는 재료: <b>${urgentItems.map(i => esc(i.name)).join(', ')}</b><br><span>이 재료를 쓰는 요리를 위쪽에 올렸어요.</span></div>`;
  if (!S.items.length) h += `<div class="banner plain">냉장고에 재료를 넣으면 만들 수 있는 요리부터 보여 드려요.</div>`;

  if (!list.length) h += `<div class="empty"><p>조건에 맞는 레시피가 없어요.</p></div>`;
  h += list.map(a => {
    const pct = Math.round(a.have.length / a.total * 100);
    return `<button class="card" data-act="open" data-v="${esc(a.r.name)}">
      <div class="row"><b class="rname">${S.fav.includes(a.r.name) ? '★ ' : ''}${esc(a.r.name)}</b><span class="meta">${metaOf(a.r)}</span></div>
      <div class="bar"><i style="width:${pct}%" class="${a.miss.length ? '' : 'full'}"></i></div>
      <div class="row small">
        ${a.miss.length ? `<span class="need">부족: ${a.miss.map(m => esc(missText(m))).join(', ')}</span>` : `<span class="go">지금 바로 만들 수 있어요</span>`}
        <span class="meta">${a.have.length}/${a.total}</span>
      </div>
      ${a.urgent.length ? `<div class="small urgent">⏰ ${a.urgent.map(esc).join(', ')} 사용</div>` : ''}
    </button>`;
  }).join('');

  const mine = S.items.slice(0, 3).map(i => i.key).join(' ');
  if (mine) h += `<h2>다른 레시피 더 찾기</h2><div class="links">
    <a href="${searchUrl('man', mine)}" target="_blank" rel="noopener">만개의레시피에서 '${esc(mine)}'</a>
    <a href="${searchUrl('yt', mine + ' 요리')}" target="_blank" rel="noopener">유튜브에서 찾기</a></div>`;
  return h;
}

function openRecipe(name) {
  const r = allRecipes().find(x => x.name === name);
  if (!r) return;
  const a = analyze(r, ownedKeys(), urgentKeys());
  const own = ownedKeys();
  const fav = S.fav.includes(r.name);
  const mainRows = r.main.map(slot => {
    const alts = Array.isArray(slot) ? slot : [slot];
    const hit = alts.find(x => own.has(x));
    return `<li class="${hit ? 'has' : 'no'}">${hit ? '✓' : '✗'} ${esc(hit || alts.join(' 또는 '))}</li>`;
  }).join('');
  const li = n => `<li class="${own.has(n) ? 'has' : 'opt'}">${own.has(n) ? '✓' : '·'} ${esc(n)}</li>`;
  sheet(`
    <div class="row"><h3>${esc(r.name)}</h3><button class="star ${fav ? 'on' : ''}" data-act="fav" data-v="${esc(r.name)}" aria-label="즐겨찾기">${fav ? '★' : '☆'}</button></div>
    <p class="meta">${r.custom ? "" : esc(r.cat) + " · "}${metaOf(r)}</p>
    <h4>꼭 필요한 재료</h4><ul class="ing">${mainRows}</ul>
    ${r.sub.length ? `<h4>있으면 좋은 재료</h4><ul class="ing">${r.sub.map(li).join('')}</ul>` : ''}
    ${r.season.length ? `<h4>양념</h4><ul class="ing">${r.season.map(li).join('')}</ul>` : ''}
    ${a.miss.length ? `<button class="btn primary wide" data-act="cartmiss" data-v="${esc(r.name)}">부족한 재료 ${a.miss.length}개 장보기에 담기</button>` : ''}
    ${r.steps.length ? `<h4>만드는 법</h4><ol class="steps">${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <h4>자세한 레시피 보기</h4>
    <div class="links">
      <a href="${searchUrl('man', r.name)}" target="_blank" rel="noopener">만개의레시피</a>
      <a href="${searchUrl('yt', r.name + ' 만들기')}" target="_blank" rel="noopener">유튜브</a>
      <a href="${searchUrl('nv', r.name + ' 레시피')}" target="_blank" rel="noopener">네이버</a>
    </div>
    ${r.custom ? `<button class="btn danger wide" data-act="delcustom" data-v="${esc(r.name)}">내 레시피 삭제</button>` : ''}
  `);
}

/* ---------- 화면: 장보기 ---------- */
function viewCart() {
  const done = S.cart.filter(c => c.done).length;
  let h = `<form class="addbar" data-form="cart">
    <input name="name" type="text" placeholder="살 것 추가" autocomplete="off" enterkeyhint="done" aria-label="살 것">
    <button class="btn primary" type="submit">추가</button></form>`;
  if (!S.cart.length) return h + `<div class="empty"><div class="big">🛒</div><p>장볼 것이 없어요.<br>레시피에서 '부족한 재료 담기'를 누르면 여기에 모여요.</p></div>`;
  h += `<ul class="cart">` + S.cart.map(c => `<li class="${c.done ? 'done' : ''}">
      <button class="check" data-act="check" data-id="${c.id}" aria-label="${esc(c.name)} 샀음 표시">${c.done ? '✓' : ''}</button>
      <span>${esc(c.name)}</span>
      <button class="x" data-act="delcart" data-id="${c.id}" aria-label="${esc(c.name)} 삭제">×</button></li>`).join('') + `</ul>`;
  if (done) h += `<button class="btn primary wide" data-act="movecart">산 것 ${done}개 냉장고로 옮기기</button>`;
  h += `<button class="btn wide" data-act="clearcart">목록 비우기</button>`;
  return h;
}

/* ---------- 화면: 설정 ---------- */
function viewSettings() {
  return `
  <h2>집에 늘 있는 양념</h2>
  <p class="hint">켜 둔 양념은 항상 있는 것으로 계산해요.</p>
  <div class="chips">${PANTRY_ALL.map(n => `<button class="chip ${S.pantry.includes(n) ? 'on' : ''}" data-act="pantry" data-v="${n}">${S.pantry.includes(n) ? '✓ ' : ''}${n}</button>`).join('')}</div>

  <h2>내 레시피 추가</h2>
  <form class="stack" data-form="custom">
    <input name="name" type="text" placeholder="요리 이름" autocomplete="off">
    <input name="main" type="text" placeholder="꼭 필요한 재료 (쉼표로 구분)" autocomplete="off">
    <input name="sub" type="text" placeholder="있으면 좋은 재료 (선택)" autocomplete="off">
    <textarea name="steps" rows="4" placeholder="만드는 법 (한 줄에 한 단계, 선택)"></textarea>
    <button class="btn primary wide" type="submit">레시피 저장</button>
  </form>
  ${S.custom.length ? `<p class="hint">내 레시피 ${S.custom.length}개: ${S.custom.map(c => esc(c.name)).join(', ')}</p>` : ''}

  <h2>백업</h2>
  <p class="hint">데이터는 이 기기의 브라우저에만 저장돼요. 홈 화면에 추가해서 쓰면 더 오래 보관되고, 아래 글자를 복사해 두면 다른 기기로 옮길 수 있어요.</p>
  <textarea id="backup" rows="3" placeholder="가져올 백업 글자를 여기에 붙여 넣으세요"></textarea>
  <div class="row gap">
    <button class="btn" data-act="export">내보내기(복사)</button>
    <button class="btn" data-act="import">가져오기</button>
  </div>
  <button class="btn danger wide" data-act="reset">모든 데이터 지우기</button>
  <p class="hint center">냉장고 레시피 · 기본 레시피 ${RECIPES.length}개</p>`;
}

/* ---------- 공통 ---------- */
const TITLES = { fridge: '내 냉장고', recipes: '레시피', cart: '장보기', settings: '설정' };
const WIDE = window.matchMedia('(min-width:700px)');
function render() {
  // 넓은 화면에서는 레시피가 오른쪽에 늘 보이므로, 왼쪽에는 레시피 탭 대신 냉장고를 둔다.
  const wide = WIDE.matches;
  const tab = wide && UI.tab === 'recipes' ? 'fridge' : UI.tab;
  const v = { fridge: viewFridge, recipes: viewRecipes, cart: viewCart, settings: viewSettings }[tab]();
  $('#title').textContent = TITLES[tab];
  $('#sub').textContent = tab === 'fridge' ? `재료 ${S.items.length}가지` : tab === 'cart' ? `${S.cart.length}개` : '';
  $('#view').innerHTML = v;
  $('#side').hidden = !wide;
  $('#side').innerHTML = wide ? `<p class="sidehead">추천 레시피</p><p class="hint">냉장고 재료를 바꾸면 바로 다시 계산해요.</p>` + viewRecipes() : '';
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
  const left = S.cart.filter(c => !c.done).length;
  $('#badge').textContent = left || '';
  $('#badge').hidden = !left;
}
function sheet(html) {
  $('#sheetBody').innerHTML = html;
  $('#sheetWrap').hidden = false;
  document.body.classList.add('lock');
  $('#sheetBody').scrollTop = 0;
}
function closeSheet() {
  $('#sheetWrap').hidden = true;
  document.body.classList.remove('lock');
}
let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), 1800);
}
function boughtAgo(b) {
  const n = dday(b);
  if (n === null || n > 0) return '';
  return n === 0 ? ' · 오늘 구입' : ` · 산 지 ${-n}일`;
}
function editItem(id) {
  const i = S.items.find(x => x.id === id);
  if (!i) return;
  sheet(`<h3>${esc(i.name)}</h3>
    ${i.key !== i.name ? `<p class="meta">레시피에서는 '${esc(i.key)}'(으)로 인식해요.</p>` : ''}
    <form class="stack" data-form="edit" data-id="${i.id}">
      <label>보관 위치
        <select name="loc">${LOCS.map(l => `<option ${i.loc === l ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>수량 (${UNIT})
        <input name="qty" type="text" inputmode="decimal" value="${fmt(i.qty)}" autocomplete="off"></label>
      <label>구입한 날${boughtAgo(i.bought)}
        <input name="bought" type="date" value="${esc(i.bought || '')}"></label>
      <label>유통기한 (선택)${i.exp && dday(i.exp) !== null ? ' · ' + ddayLabel(dday(i.exp)) : ''}
        <input name="exp" type="date" value="${esc(i.exp)}"></label>
      <button class="btn primary wide" type="submit">저장</button>
      <button class="btn danger wide" type="button" data-act="delitem" data-id="${i.id}">냉장고에서 빼기</button>
    </form>`);
}

document.addEventListener('click', e => {
  const tab = e.target.closest('.tab');
  if (tab) { UI.tab = tab.dataset.tab; render(); window.scrollTo(0, 0); return; }
  if (e.target.id === 'sheetWrap' || e.target.closest('#sheetClose')) { closeSheet(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, v, id } = b.dataset;
  switch (act) {
    case 'loc': UI.loc = v; break;
    case 'quick': UI.quickOpen = !UI.quickOpen; break;
    case 'toggle':
      if (S.items.some(i => i.key === v)) removeItemByKey(v); else addItem(v, UI.loc);
      break;
    case 'edit': editItem(id); return;
    case 'inc': { const i = S.items.find(x => x.id === id); if (i) setQty(id, i.qty + 1); break; }
    case 'dec': { const i = S.items.find(x => x.id === id); if (i) setQty(id, i.qty - 1); break; }
    case 'delitem': S.items = S.items.filter(i => i.id !== id); save(); closeSheet(); break;
    case 'filter': UI.filter = v; break;
    case 'rcat': UI.rcat = v; break;
    case 'open': openRecipe(v); return;
    case 'fav':
      S.fav = S.fav.includes(v) ? S.fav.filter(n => n !== v) : S.fav.concat(v);
      save(); render(); openRecipe(v); return;
    case 'cartmiss': {
      const r = allRecipes().find(x => x.name === v);
      const a = analyze(r, ownedKeys(), urgentKeys());
      a.miss.forEach(m => addCart(m[0]));
      closeSheet(); toast('장보기에 담았어요');
      break;
    }
    case 'delcustom':
      if (!confirm(`'${v}' 레시피를 삭제할까요?`)) return;
      S.custom = S.custom.filter(c => c.name !== v); S.fav = S.fav.filter(n => n !== v); save(); closeSheet(); break;
    case 'check': { const c = S.cart.find(x => x.id === id); if (c) c.done = !c.done; save(); break; }
    case 'delcart': S.cart = S.cart.filter(c => c.id !== id); save(); break;
    case 'movecart': {
      let n = 0;
      S.cart.filter(c => c.done).forEach(c => { if (addItem(c.name, '냉장')) n++; });
      S.cart = S.cart.filter(c => !c.done); save();
      toast(`냉장고에 ${n}개 넣었어요`);
      break;
    }
    case 'clearcart':
      if (!confirm('장보기 목록을 모두 지울까요?')) return;
      S.cart = []; save(); break;
    case 'pantry':
      S.pantry = S.pantry.includes(v) ? S.pantry.filter(n => n !== v) : S.pantry.concat(v); save(); break;
    case 'export': {
      const txt = JSON.stringify(S);
      $('#backup').value = txt;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => toast('복사했어요'), () => toast('아래 글자를 직접 복사하세요'));
      else toast('아래 글자를 직접 복사하세요');
      return;
    }
    case 'import': {
      try {
        const d = JSON.parse($('#backup').value);
        if (!d || !Array.isArray(d.items)) throw 0;
        localStorage.setItem(KEY, JSON.stringify(d)); S = load(); toast('가져왔어요');
      } catch (err) { toast('백업 글자가 올바르지 않아요'); return; }
      break;
    }
    case 'reset':
      if (!confirm('냉장고·장보기·내 레시피를 모두 지울까요? 되돌릴 수 없어요.')) return;
      localStorage.removeItem(KEY); S = load(); break;
    default: return;
  }
  render();
});

document.addEventListener('submit', e => {
  const f = e.target.closest('[data-form]');
  if (!f) return;
  e.preventDefault();
  const kind = f.dataset.form;
  if (kind === 'add') {
    const names = f.elements.name.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
    let n = 0; const exp = f.elements.exp.value, bought = f.elements.bought.value;
    const qty = parseQty(f.elements.qty.value, 1);
    names.forEach(x => { if (addItem(x, UI.loc, exp, bought, qty)) n++; });
    render();
    if (n) { const inp = $('[data-form="add"] input'); if (inp) inp.focus(); }
  } else if (kind === 'cart') {
    addCart(f.elements.name.value); render();
  } else if (kind === 'edit') {
    const i = S.items.find(x => x.id === f.dataset.id);
    if (i) { i.loc = f.elements.loc.value; i.exp = f.elements.exp.value; i.bought = f.elements.bought.value; i.qty = parseQty(f.elements.qty.value, i.qty); save(); }
    closeSheet(); render();
  } else if (kind === 'custom') {
    const name = f.elements.name.value.trim();
    const split = s => s.split(/[,，、]/).map(x => canon(x)).filter(Boolean);
    const main = split(f.elements.main.value);
    if (!name || !main.length) { toast('요리 이름과 꼭 필요한 재료를 적어 주세요'); return; }
    if (allRecipes().some(r => r.name === name)) { toast('같은 이름의 레시피가 있어요'); return; }
    S.custom.push({ name, cat: '내 레시피', min: 0, level: '내 레시피', main, sub: split(f.elements.sub.value), season: [], steps: f.elements.steps.value.split('\n').map(s => s.trim()).filter(Boolean) });
    save(); toast('레시피를 저장했어요'); render();
  }
});

let qT;
document.addEventListener('input', e => {
  if (e.target.dataset.input !== 'q') return;
  UI.q = e.target.value;
  clearTimeout(qT);
  qT = setTimeout(() => {
    render();
    const inp = $('[data-input="q"]');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  }, 250);
});
WIDE.addEventListener('change', render);
// 목록에서 수량 숫자를 직접 고쳤을 때
document.addEventListener('change', e => {
  const id = e.target.dataset.qty;
  if (!id) return;
  const i = S.items.find(x => x.id === id);
  if (i) setQty(id, parseQty(e.target.value, i.qty));
  render();
});
document.addEventListener('focusin', e => { if (e.target.dataset.qty || e.target.name === 'qty') e.target.select(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

if (TITLES[location.hash.slice(1)]) UI.tab = location.hash.slice(1);
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

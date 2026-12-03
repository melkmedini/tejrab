// Our Kitchen — meal, cooking and grocery planner for two.
// Data lives on the phone (localStorage) and, when Firebase is configured, syncs live
// between both phones through a shared "household code".

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const startOfWeek = (d, weekStart) => addDays(d, -((d.getDay() - weekStart + 7) % 7));
const fmt = (d, o) => d.toLocaleDateString(undefined, o);
const norm = (s) => String(s || '').trim().toLowerCase();

const SLOTS = [
  { id: 'breakfast', name: 'Breakfast', time: '08:00' },
  { id: 'lunch', name: 'Lunch', time: '12:30' },
  { id: 'dinner', name: 'Dinner', time: '19:00' },
];
const CATEGORIES = ['Produce', 'Meat & Fish', 'Dairy & Eggs', 'Bakery', 'Pantry', 'Spices', 'Frozen', 'Drinks', 'Household', 'Other'];
const CAT_WORDS = {
  'Produce': 'apple banana lemon lime orange tomato tomatoes potato potatoes onion onions garlic carrot carrots pepper peppers lettuce salad spinach cucumber zucchini courgette eggplant aubergine parsley coriander cilantro mint herb herbs fruit fruits vegetable vegetables avocado mushroom mushrooms grape grapes strawberries berries pear peach melon watermelon cabbage broccoli cauliflower celery leek ginger dates',
  'Meat & Fish': 'chicken beef lamb mutton turkey meat mince minced steak fish salmon tuna shrimp prawns sardines merguez sausage sausages veal',
  'Dairy & Eggs': 'milk cheese butter yogurt yoghurt cream egg eggs labneh mozzarella feta parmesan ricotta',
  'Bakery': 'bread baguette pita tortilla tortillas croissant buns bun flatbread',
  'Pantry': 'rice pasta spaghetti couscous flour sugar oil olive vinegar beans lentils chickpeas tomato-paste harissa honey jam cereal oats noodles semolina bulgur sauce stock broth canned tin tins nuts almonds coffee tea chocolate',
  'Spices': 'salt cumin paprika cinnamon turmeric caraway saffron spice spices oregano thyme bay',
  'Frozen': 'frozen ice-cream icecream peas',
  'Drinks': 'water juice soda coke drinks',
  'Household': 'soap detergent tissue tissues toilet paper towels sponge bin bags dish shampoo toothpaste',
};
function guessCategory(name) {
  const words = norm(name).replace(/[^a-z\u00c0-\u024f\s-]/g, ' ').split(/\s+/);
  for (const [cat, list] of Object.entries(CAT_WORDS)) {
    const set = list.split(' ');
    if (words.some((w) => set.includes(w) || set.includes(w.replace(/s$/, '')))) return cat;
  }
  return 'Other';
}

/* Baby & drugstore list */
const DRUG_SECTIONS = [
  { id: 'clothes', name: 'Baby clothes', ico: '👶' },
  { id: 'care', name: 'Baby care', ico: '🍼' },
  { id: 'drugstore', name: 'Drugstore', ico: '🧴' },
  { id: 'pharmacy', name: 'Apotheke', ico: '💊' },
];
const DRUG_STORES = ['dm', 'Rossmann', 'Müller', 'Apotheke'];
const QUICK_ADD = {
  clothes: ['Bodysuits', 'Sleepsuit', 'Trousers', 'Socks', 'Hat', 'Bibs'],
  care: ['Diapers', 'Wipes', 'Nappy cream', 'Baby formula', 'Baby food jars', 'Baby shampoo'],
  drugstore: ['Toilet paper', 'Shampoo', 'Toothpaste', 'Shower gel', 'Detergent', 'Cotton pads'],
  pharmacy: ['Vitamin D drops', 'Fever medicine', 'Saline nose drops', 'Plasters'],
};
const DRUG_WORDS = {
  clothes: 'body bodys bodysuit bodysuits onesie onesies romper rompers strampler sleepsuit pyjama pyjamas pajamas socks sock hat mütze jacket trousers pants leggings shirt tshirt t-shirt cardigan bib bibs mittens shoes overall jumpsuit dress clothes outfit',
  care: 'diaper diapers nappy nappies windel windeln wipes feuchttücher formula pre milchpulver brei pacifier schnuller bottle bottles teether baby food jars nappy-cream wundschutzcreme',
  pharmacy: 'medicine ibuprofen paracetamol nurofen fever fieber vitamin vitamins drops tropfen nasal spray saline thermometer plaster plasters pflaster prescription rezept antibiotic syrup',
};
function guessDrugSection(name) {
  const words = norm(name).split(/[^a-zà-ɏ-]+/);
  if (/baby/.test(norm(name)) && !words.some((w) => DRUG_WORDS.clothes.split(' ').includes(w))) return 'care';
  for (const sec of ['clothes', 'care', 'pharmacy']) {
    const set = DRUG_WORDS[sec].split(' ');
    if (words.some((w) => set.includes(w) || set.includes(w.replace(/s$/, '')))) return sec;
  }
  return 'drugstore';
}

/* Expenses */
const EXPENSE_STORES = ['dm', 'Rossmann', 'Müller', 'Apotheke', 'Other drugstore', 'Supermarket', 'Other'];
const storeGroup = (s) => (['dm', 'Rossmann', 'Müller', 'Other drugstore'].includes(s) ? 'Drugstores' : s === 'Apotheke' ? 'Apotheke' : 'Other');
// German formatting (0,89 €), matching how amounts are typed in.
const money = (n) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n || 0);
function parseAmount(s) {
  let t = String(s || '').replace(/[^\d.,-]/g, '');
  if (t.includes(',') && t.includes('.')) t = t.replace(/\./g, '');
  const n = parseFloat(t.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/* Shops: weekly-offer pages, and the shops prices are remembered for.
   Defaults are for Dresden; every link is editable in Settings. */
const DEFAULT_SHOPS = [
  { name: 'Lidl', url: 'https://www.lidl.de/prospekte', list: 'grocery' },
  { name: 'Netto', url: 'https://www.netto-online.de/filialangebote', list: 'grocery' },
  { name: 'REWE', url: 'https://www.rewe.de/angebote/', list: 'grocery' },
  { name: 'Konsum', url: 'https://www.kaufda.de/Filialen/Dresden/Konsum/v-r249', list: 'grocery' },
  { name: 'Aldi', url: 'https://www.aldi-nord.de/angebote.html', list: 'grocery' },
  { name: 'dm', url: 'https://www.dm.de/services/angebote', list: 'drug' },
  { name: 'Rossmann', url: 'https://www.rossmann.de/de/angebote', list: 'drug' },
  { name: 'Müller', url: 'https://www.mueller.de/angebote/', list: 'drug' },
  { name: 'Apotheke', url: '', list: 'drug' },
  { name: 'All Dresden offers', url: 'https://www.meinprospekt.de/dresden', list: 'both' },
];
const shops = (list) => (settings.shops || DEFAULT_SHOPS).filter((s) => s.list === list || s.list === 'both');
const priceShops = () => [...new Set([...(settings.shops || DEFAULT_SHOPS).filter((s) => s.name !== 'All Dresden offers').map((s) => s.name), 'Other'])];

/* Price memory: what we paid for an item, in which shop. */
const priceKey = (name) => norm(name).replace(/[^a-zà-ÿ0-9 ]/g, '').replace(/s$/, '');
function bestPrices(name) {
  const key = priceKey(name);
  const latest = new Map(); // one entry per shop: the most recent price seen there
  for (const p of store.list('price').filter((p) => p.item === key)) {
    const cur = latest.get(p.shop);
    if (!cur || p.date > cur.date) latest.set(p.shop, p);
  }
  return [...latest.values()].sort((a, b) => a.price - b.price);
}
function priceHint(name) {
  const best = bestPrices(name);
  if (!best.length) return '';
  const shown = best.slice(0, 2).map((p, i) => `<b class="${i === 0 ? 'cheap' : ''}">${esc(p.shop)} ${esc(money(p.price))}</b>`).join(' · ');
  return `<span class="phint">💶 ${shown}</span>`;
}
function recordPrice(name, shop, price) {
  if (!shop || !(price > 0)) return;
  const key = priceKey(name);
  const same = store.list('price').find((p) => p.item === key && p.shop === shop && p.date === iso(today()));
  store.put({ ...(same || { kind: 'price' }), item: key, label: name.trim(), shop, price, date: iso(today()) });
}
function offersRow(list) {
  const withUrl = shops(list).filter((s) => s.url);
  if (!withUrl.length) return '';
  return `<div class="filters offers">
    <span class="olabel">📰 This week's offers</span>
    ${withUrl.map((s) => `<a class="chipbtn" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>`).join('')}
  </div>`;
}
function priceFields(name, g) {
  const best = bestPrices(name);
  return `<div class="grid2">
      <label class="field"><span>Price paid (€)</span><input name="price" inputmode="decimal" placeholder="0,00"></label>
      <label class="field"><span>In which shop</span><select name="priceShop"><option value="">—</option>${priceShops().map((sh) => `<option ${sh === (g.lastShop || state.lastShop) ? 'selected' : ''}>${esc(sh)}</option>`).join('')}</select></label>
    </div>
    ${best.length ? `<p class="small muted" style="margin:-4px 0 12px">Seen before: ${best.map((p) => `${esc(p.shop)} <b>${esc(money(p.price))}</b>`).join(' · ')} <button type="button" class="btn ghost small" data-act="clearPrices" data-name="${esc(name)}">clear</button></p>` : '<p class="small muted" style="margin:-4px 0 12px">Fill these in as you shop and the app will remember where this is cheapest.</p>'}`;
}

/* ---------------- settings ---------------- */
const LS_SETTINGS = 'ok.settings';
const LS_ITEMS = 'ok.items';
const settings = Object.assign(
  { nameA: 'Me', nameB: 'My wife', me: 'A', weekStart: 1, household: '', firebase: null, pendingUpload: false, shops: null },
  JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}')
);
const saveSettings = () => localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
const personName = (who) => (who === 'A' ? settings.nameA : who === 'B' ? settings.nameB : who === 'both' ? 'Together' : '');
const whoChip = (who) => (who ? `<span class="chip ${who}">${who === 'both' ? '👫' : '👩‍🍳'} ${esc(personName(who))}</span>` : '');

/* ---------------- local database (IndexedDB) ---------------- */
const idb = (() => {
  let dbp;
  const open = () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('our-kitchen', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => res(req.result);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    get: (k) => tx('readonly', (s) => s.get(k)),
    set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
    del: (k) => tx('readwrite', (s) => s.delete(k)),
  };
})();

/* ---------------- store ---------------- */
let saveTimer;
const store = {
  items: new Map(),
  remote: null,
  async load() {
    let arr = null;
    try { arr = await idb.get('items'); } catch { /* IndexedDB unavailable */ }
    if (!arr) { try { arr = JSON.parse(localStorage.getItem(LS_ITEMS) || '[]'); } catch { arr = []; } }
    for (const it of arr) this.items.set(it.id, it);
  },
  save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const arr = [...this.items.values()];
      idb.set('items', arr).then(() => localStorage.removeItem(LS_ITEMS))
        .catch(() => localStorage.setItem(LS_ITEMS, JSON.stringify(arr)));
    }, 200);
  },
  put(it) {
    if (!it.id) { it.id = uid(); it.createdBy = settings.me; }
    it.updatedAt = Date.now();
    this.items.set(it.id, it);
    this.save();
    this.remote?.put(it);
    render();
    return it;
  },
  del(id) { this.items.delete(id); this.save(); this.remote?.del(id); render(); },
  get(id) { return this.items.get(id); },
  list(kind) { return [...this.items.values()].filter((i) => i.kind === kind); },
  replaceAll(arr) { this.items = new Map(arr.map((i) => [i.id, i])); this.save(); render(); },
};

/* Receipt photos/PDFs: kept apart from the item list so the list stays small and fast.
   Saved on the phone (IndexedDB) and, when syncing, in Firestore's "images" collection. */
const images = {
  mem: new Map(),
  remote: null,
  async put(id, data) {
    this.mem.set(id, data);
    await idb.set('img:' + id, data).catch(() => {});
    this.remote?.put(id, data);
  },
  async get(id) {
    if (this.mem.has(id)) return this.mem.get(id);
    let d = await idb.get('img:' + id).catch(() => null);
    if (!d && this.remote) {
      d = await this.remote.get(id);
      if (d) idb.set('img:' + id, d).catch(() => {});
    }
    if (d) this.mem.set(id, d);
    return d || null;
  },
  del(id) { this.mem.delete(id); idb.del('img:' + id).catch(() => {}); this.remote?.del(id); },
};
function hydrateImages(root = document) {
  root.querySelectorAll('img[data-img]:not([src])').forEach((img) => {
    images.get(img.dataset.img).then((d) => {
      if (!d) { img.alt = 'Not available'; return; }
      if (d.startsWith('data:application/pdf')) { img.replaceWith(Object.assign(document.createElement('div'), { className: img.className + ' pdf', textContent: '📄 PDF' })); return; }
      img.src = d;
    });
  });
}

/* ---------------- sync (Firebase) ---------------- */
let syncState = 'local';
function setSync(s, detail) {
  syncState = s;
  const el = $('#sync');
  const labels = { local: '📱 This phone only', connecting: '⏳ Connecting…', synced: '✅ Synced', offline: '📴 Offline — will sync', error: '⚠️ Sync error' };
  el.textContent = labels[s] || s;
  el.className = 'sync ' + (s === 'synced' ? 'ok' : s === 'error' ? 'err' : '');
  if (detail) console.warn('Sync:', detail);
  if (state.tab === 'settings') render();
}
const firebaseConfig = () => settings.firebase || window.FIREBASE_CONFIG || null;

async function startSync() {
  const cfg = firebaseConfig();
  if (!cfg || !cfg.apiKey || !settings.household) { setSync('local'); return; }
  setSync('connecting');
  try {
    const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
    const [{ initializeApp }, { getAuth, signInAnonymously }, fs] = await Promise.all([
      import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js'),
    ]);
    const app = initializeApp(cfg);
    await signInAnonymously(getAuth(app));
    let db;
    try {
      db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
    } catch { db = fs.getFirestore(app); }
    const col = fs.collection(db, 'households', settings.household, 'items');
    const fail = (e) => setSync('error', e);
    const clean = (o) => JSON.parse(JSON.stringify(o));
    store.remote = {
      put: (it) => fs.setDoc(fs.doc(col, it.id), clean(it)).catch(fail),
      del: (id) => fs.deleteDoc(fs.doc(col, id)).catch(fail),
    };
    const imgCol = fs.collection(db, 'households', settings.household, 'images');
    images.remote = {
      put: (id, data) => fs.setDoc(fs.doc(imgCol, id), { data }).catch(fail),
      get: async (id) => {
        try { const s = await fs.getDoc(fs.doc(imgCol, id)); return s.exists() ? s.data().data : null; } catch { return null; }
      },
      del: (id) => fs.deleteDoc(fs.doc(imgCol, id)).catch(fail),
    };
    if (settings.pendingUpload) {
      for (const it of store.items.values()) {
        store.remote.put(it);
        if (it.imageId) images.get(it.imageId).then((d) => d && images.remote.put(it.imageId, d));
      }
      settings.pendingUpload = false; saveSettings();
    }
    fs.onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
      store.replaceAll(snap.docs.map((d) => d.data()));
      setSync(snap.metadata.fromCache ? 'offline' : 'synced');
    }, fail);
  } catch (e) { setSync('error', e); }
}

function newHouseholdCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const s = [...bytes].map((b) => abc[b % abc.length]).join('');
  return s.match(/.{4}/g).join('-');
}

/* ---------------- app state ---------------- */
const state = {
  tab: 'plan', weekStart: startOfWeek(today(), settings.weekStart), recipeQuery: '',
  drugStore: 'all', month: new Date(today().getFullYear(), today().getMonth(), 1), moneyView: 'expenses',
};

/* ---------------- views ---------------- */
function render() {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
  const toBuy = store.list('grocery').filter((g) => !g.checked).length;
  $('#shopBadge').textContent = toBuy ? String(toBuy) : '';
  const drugs = store.list('drug').filter((g) => !g.checked).length;
  $('#drugBadge').textContent = drugs ? String(drugs) : '';
  const views = { plan: viewPlan, shop: viewShop, drug: viewDrug, money: viewMoney, recipes: viewRecipes, settings: viewSettings };
  const titles = { plan: 'Meal plan', shop: 'Groceries', drug: 'Baby & Drugstore', money: 'Expenses & Receipts', recipes: 'Recipes', settings: 'Settings' };
  $('#title').textContent = titles[state.tab];
  // keep the grocery input focused & its value across re-renders
  const active = document.activeElement;
  const keep = active && active.id ? { id: active.id, value: active.value } : null;
  $('#view').innerHTML = views[state.tab]();
  if (keep && keep.id && $('#' + keep.id)) { const el = $('#' + keep.id); el.value = keep.value; el.focus(); }
  hydrateImages($('#view'));
}

function viewPlan() {
  const ws = state.weekStart;
  const we = addDays(ws, 6);
  const t = iso(today());
  const meals = store.list('meal');
  const trips = store.list('trip');
  const sameMonth = ws.getMonth() === we.getMonth();
  const label = `${fmt(ws, { day: 'numeric', month: sameMonth ? undefined : 'short' })} – ${fmt(we, { day: 'numeric', month: 'short' })}`;
  const thisWeek = iso(ws) === iso(startOfWeek(today(), settings.weekStart));

  let html = `
    <div class="weeknav">
      <button class="iconbtn" data-act="week" data-d="-7" aria-label="Previous week">‹</button>
      <div class="label">${esc(label)}<small>${thisWeek ? 'This week' : `<a href="#" data-act="thisWeek">Back to this week</a>`}</small></div>
      <button class="iconbtn" data-act="week" data-d="7" aria-label="Next week">›</button>
    </div>
    <div class="actions">
      <button class="btn" data-act="weekToList">🛒 Add week's ingredients</button>
      <button class="btn" data-act="copyWeek">⧉ Copy last week</button>
    </div>`;

  for (let i = 0; i < 7; i++) {
    const day = addDays(ws, i);
    const key = iso(day);
    const cls = key === t ? 'today' : key < t ? 'past' : '';
    html += `<section class="card day ${cls}"><h3><span>${esc(fmt(day, { weekday: 'long', day: 'numeric', month: 'short' }))}</span>${key === t ? '<span class="tag">Today</span>' : ''}</h3>`;
    for (const s of SLOTS) {
      const m = meals.find((x) => x.date === key && x.slot === s.id);
      html += `<button class="slot" data-act="editMeal" data-date="${key}" data-slot="${s.id}" ${m ? `data-id="${m.id}"` : ''}>
        <span class="sname">${s.name}</span>
        ${m
          ? `<span class="mtitle ${m.done ? 'done' : ''}">${esc(m.title)}<span class="meta">${[m.time, m.notes].filter(Boolean).map(esc).join(' · ')}</span></span>${whoChip(m.cook)}`
          : `<span class="mtitle blank">+ Add</span><span></span>`}
      </button>`;
    }
    for (const tr of trips.filter((x) => x.date === key).sort((a, b) => (a.time || '').localeCompare(b.time || ''))) {
      html += `<button class="slot trip" data-act="editTrip" data-id="${tr.id}">
        <span class="sname">🛒 Shop</span>
        <span class="mtitle ${tr.done ? 'done' : ''}">${esc(tr.store || 'Groceries')}<span class="meta">${esc(tr.time || '')}</span></span>${whoChip(tr.who)}
      </button>`;
    }
    html += `<button class="slot" data-act="editTrip" data-date="${key}"><span class="sname">🛒</span><span class="mtitle blank">+ Shopping trip</span><span></span></button></section>`;
  }
  return html;
}

function viewShop() {
  const items = store.list('grocery');
  const t = iso(today());
  const trips = store.list('trip').filter((x) => !x.done && x.date >= t).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  let html = `<h2 style="margin-top:4px">Shopping trips</h2><div class="card">`;
  if (!trips.length) html += `<p class="muted small" style="margin:0 0 8px">No trip planned yet.</p>`;
  for (const tr of trips) {
    html += `<button class="slot trip" data-act="editTrip" data-id="${tr.id}">
      <span class="sname">${esc(fmt(parseDate(tr.date), { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
      <span class="mtitle">${esc(tr.store || 'Groceries')}<span class="meta">${esc(tr.time || '')}</span></span>${whoChip(tr.who)}
    </button>`;
  }
  html += `<button class="btn block" data-act="editTrip" data-date="${t}">+ Plan a shopping trip</button></div>`;

  html += `<h2>Offers near you</h2>${offersRow('grocery')}
    <h2>To buy</h2>
    <form class="addbar" data-form="addGrocery" autocomplete="off">
      <input id="gName" name="name" placeholder="Add item, e.g. Tomatoes" enterkeyhint="done" required>
      <input id="gQty" name="qty" placeholder="Qty">
      <button class="btn primary" aria-label="Add">Add</button>
    </form>`;

  const open = items.filter((g) => !g.checked);
  const done = items.filter((g) => g.checked);
  if (!items.length) {
    html += `<div class="empty"><div class="big">🧺</div>Your list is empty.<br>Add items above, or from a planned meal's recipe.</div>`;
    return html;
  }
  if (open.length) {
    for (const cat of CATEGORIES) {
      const inCat = open.filter((g) => (g.category || 'Other') === cat).sort((a, b) => a.name.localeCompare(b.name));
      if (!inCat.length) continue;
      html += `<div class="cat">${esc(cat)}</div><div class="card" style="padding:4px 8px">${inCat.map(groceryRow).join('')}</div>`;
    }
  } else {
    html += `<div class="empty"><div class="big">🎉</div>Everything's in the cart.</div>`;
  }
  if (done.length) {
    html += `<div class="row spread"><div class="cat">In the cart (${done.length})</div><button class="btn ghost small" data-act="clearChecked">Clear</button></div>
      <div class="card" style="padding:4px 8px">${done.sort((a, b) => a.name.localeCompare(b.name)).map(groceryRow).join('')}</div>`;
  }
  return html;
}
function groceryRow(g) {
  const from = [g.forMeal, g.createdBy ? `added by ${personName(g.createdBy)}` : ''].filter(Boolean).join(' · ');
  const hint = priceHint(g.name);
  return `<div class="gitem">
    <button class="check ${g.checked ? 'on' : ''}" data-act="toggleGrocery" data-id="${g.id}" aria-label="Toggle">${g.checked ? '✓' : ''}</button>
    <button class="gname ${g.checked ? 'done' : ''}" data-act="toggleGrocery" data-id="${g.id}">${esc(g.name)}${from ? `<span class="from">${esc(from)}</span>` : ''}${hint}</button>
    <span class="qty">${esc(g.qty || '')}</span>
    <button class="more" data-act="editGrocery" data-id="${g.id}" aria-label="Edit">⋯</button>
  </div>`;
}

/* ---- Baby & Drugstore ---- */
function viewDrug() {
  const f = state.drugStore;
  const all = store.list('drug');
  const shown = all.filter((g) => f === 'all' || g.store === f || !g.store || g.store === 'any');
  const count = (s) => all.filter((g) => !g.checked && (g.store === s || !g.store || g.store === 'any')).length;
  let html = `<div class="filters" role="tablist">
    <button class="chipbtn ${f === 'all' ? 'on' : ''}" data-act="drugStore" data-s="all">All</button>
    ${DRUG_STORES.map((s) => `<button class="chipbtn ${f === s ? 'on' : ''}" data-act="drugStore" data-s="${esc(s)}">${esc(s)} <small>${count(s) || ''}</small></button>`).join('')}
  </div>
  ${offersRow('drug')}
  <p class="small muted" style="margin:0 4px 10px">${f === 'all' ? 'Tap a shop when you are in it to see only what to buy there.' : `Showing what to buy at <b>${esc(f)}</b> (and items for any shop).`}</p>
  <form class="card" data-form="addDrug" autocomplete="off" style="padding:10px">
    <div class="addbar">
      <input id="dName" name="name" placeholder="Add item, e.g. Diapers size 2" required enterkeyhint="done">
      <input id="dQty" name="qty" placeholder="Qty">
      <button class="btn primary">Add</button>
    </div>
    <div class="grid2" style="margin-top:6px">
      <select name="section" class="search" aria-label="Section"><option value="">Section: auto</option>${DRUG_SECTIONS.map((s) => `<option value="${s.id}">${s.ico} ${s.name}</option>`).join('')}</select>
      <select name="store" class="search" aria-label="Shop"><option value="any">Any shop</option>${DRUG_STORES.map((s) => `<option ${f === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    </div>
  </form>`;

  const open = shown.filter((g) => !g.checked);
  const done = shown.filter((g) => g.checked);
  for (const sec of DRUG_SECTIONS) {
    const items = open.filter((g) => (g.section || 'drugstore') === sec.id).sort((a, b) => a.name.localeCompare(b.name));
    html += `<div class="row spread"><div class="cat">${sec.ico} ${sec.name}</div>
      <button class="btn ghost small" data-act="quickAdd" data-sec="${sec.id}">+ Quick add</button></div>`;
    html += items.length
      ? `<div class="card" style="padding:4px 8px">${items.map(drugRow).join('')}</div>`
      : `<p class="small muted" style="margin:0 8px 8px">Nothing needed.</p>`;
  }
  if (done.length) {
    html += `<div class="row spread"><div class="cat">In the basket (${done.length})</div><button class="btn ghost small" data-act="clearDrug">Clear</button></div>
      <div class="card" style="padding:4px 8px">${done.map(drugRow).join('')}</div>`;
  }
  return html;
}
function drugRow(g) {
  const meta = [g.size && `Size ${g.size}`, g.note].filter(Boolean).join(' · ');
  const hint = priceHint(g.name);
  return `<div class="gitem">
    <button class="check ${g.checked ? 'on' : ''}" data-act="toggleDrug" data-id="${g.id}" aria-label="Toggle">${g.checked ? '✓' : ''}</button>
    <button class="gname ${g.checked ? 'done' : ''}" data-act="toggleDrug" data-id="${g.id}">${esc(g.name)}${meta ? `<span class="from">${esc(meta)}</span>` : ''}${hint}</button>
    <span class="qty">${esc(g.qty || '')} ${g.store && g.store !== 'any' ? `<span class="chip store">${esc(g.store)}</span>` : ''}</span>
    <button class="more" data-act="editDrug" data-id="${g.id}" aria-label="Edit">⋯</button>
  </div>`;
}

/* ---- Expenses & Receipts ---- */
function viewMoney() {
  const m = state.month;
  const key = `${m.getFullYear()}-${pad(m.getMonth() + 1)}`;
  const all = store.list('expense');
  const month = all.filter((e) => (e.date || '').startsWith(key)).sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt));
  const year = all.filter((e) => (e.date || '').startsWith(String(m.getFullYear())));
  const sum = (arr) => arr.reduce((s, e) => s + (+e.amount || 0), 0);
  const total = sum(month);
  const isNow = key === iso(today()).slice(0, 7);

  let html = `
    <div class="weeknav">
      <button class="iconbtn" data-act="month" data-d="-1" aria-label="Previous month">‹</button>
      <div class="label">${esc(fmt(m, { month: 'long', year: 'numeric' }))}<small>${isNow ? 'This month' : '<a href="#" data-act="thisMonth">Back to this month</a>'}</small></div>
      <button class="iconbtn" data-act="month" data-d="1" aria-label="Next month">›</button>
    </div>
    <div class="actions">
      <label class="btn primary" style="text-align:center">📷 Add receipt<input type="file" accept="image/*,application/pdf" data-change="receipt" hidden></label>
      <button class="btn" data-act="editExpense">+ Expense</button>
    </div>
    <div class="seg" style="margin-bottom:12px">
      <label><input type="radio" name="mv" data-act="moneyView" data-v="expenses" ${state.moneyView === 'expenses' ? 'checked' : ''}><span>💶 Expenses</span></label>
      <label><input type="radio" name="mv" data-act="moneyView" data-v="receipts" ${state.moneyView === 'receipts' ? 'checked' : ''}><span>🧾 Receipts</span></label>
    </div>`;

  if (state.moneyView === 'receipts') {
    const withImg = month.filter((e) => e.imageId);
    if (!withImg.length) return html + `<div class="empty"><div class="big">🧾</div>No receipts this month.<br>Tap <b>📷 Add receipt</b> to take a photo or upload one.</div>`;
    return html + `<div class="rgrid">${withImg.map((e) => `
      <button class="rtile" data-act="editExpense" data-id="${e.id}">
        <img class="thumb" data-img="${esc(e.imageId)}" alt="Receipt ${esc(e.store)}">
        <span><b>${esc(e.store || 'Receipt')}</b> ${e.amount ? esc(money(e.amount)) : ''}<br><small class="muted">${esc(fmt(parseDate(e.date), { day: 'numeric', month: 'short' }))}</small></span>
      </button>`).join('')}</div>`;
  }

  // Summary
  const groups = ['Drugstores', 'Apotheke', 'Other'].map((g) => [g, sum(month.filter((e) => storeGroup(e.store) === g))]);
  const byStore = EXPENSE_STORES.map((s) => [s, sum(month.filter((e) => e.store === s))]).filter(([, v]) => v > 0);
  const max = Math.max(1, ...byStore.map(([, v]) => v));
  const baby = sum(month.filter((e) => e.forWhom === 'baby'));
  html += `<div class="card">
    <div class="row spread"><span class="muted small">Total this month</span><b style="font-size:1.4rem">${esc(money(total))}</b></div>
    <div class="kpis">${groups.map(([g, v]) => `<div><small>${g === 'Drugstores' ? '🧴' : g === 'Apotheke' ? '💊' : '🛍️'} ${g}</small><b>${esc(money(v))}</b></div>`).join('')}</div>
    ${byStore.length ? `<div class="bars">${byStore.map(([s, v]) => `<div class="bar"><span>${esc(s)}</span><i style="width:${Math.round((v / max) * 100)}%"></i><b>${esc(money(v))}</b></div>`).join('')}</div>` : ''}
    <p class="small muted" style="margin:10px 0 0">
      Paid by ${esc(settings.nameA)}: <b>${esc(money(sum(month.filter((e) => e.who === 'A'))))}</b> ·
      ${esc(settings.nameB)}: <b>${esc(money(sum(month.filter((e) => e.who === 'B'))))}</b>
      ${baby ? ` · 👶 For baby: <b>${esc(money(baby))}</b>` : ''}</p>
    <p class="small muted" style="margin:6px 0 0">${m.getFullYear()} so far: 🧴 Drugstores <b>${esc(money(sum(year.filter((e) => storeGroup(e.store) === 'Drugstores'))))}</b> · 💊 Apotheke <b>${esc(money(sum(year.filter((e) => storeGroup(e.store) === 'Apotheke'))))}</b></p>
  </div>`;

  if (!month.length) return html + `<div class="empty"><div class="big">💶</div>No expenses this month yet.</div>`;
  html += `<div class="card" style="padding:4px 8px">${month.map((e) => `
    <button class="erow" data-act="editExpense" data-id="${e.id}">
      <span class="edate">${esc(fmt(parseDate(e.date), { day: 'numeric', month: 'short' }))}</span>
      <span><b>${esc(e.store || 'Other')}</b>${e.imageId ? ' 🧾' : ''}<small class="muted">${esc([e.forWhom === 'baby' ? '👶 Baby' : '', e.note, e.who ? 'paid by ' + personName(e.who) : ''].filter(Boolean).join(' · '))}</small></span>
      <b>${esc(money(e.amount))}</b>
    </button>`).join('')}</div>
    <button class="btn block ghost small" data-act="exportCsv">⬇️ Export ${m.getFullYear()} as CSV (for taxes / Steuererklärung)</button>`;
  return html;
}

function viewRecipes() {
  const q = norm(state.recipeQuery);
  const recipes = store.list('recipe').filter((r) => !q || norm(r.title).includes(q) || (r.ingredients || []).some((i) => norm(i).includes(q)))
    .sort((a, b) => a.title.localeCompare(b.title));
  let html = `<div class="row" style="margin-bottom:12px">
      <input id="rSearch" class="search" placeholder="Search recipes or ingredients" value="${esc(state.recipeQuery)}" data-input="recipeQuery">
      <button class="btn primary" data-act="editRecipe">+ New</button>
    </div>`;
  if (!recipes.length) {
    html += `<div class="empty"><div class="big">🍲</div>${q ? 'No match.' : 'Save your family recipes here with their ingredients.<br>Then plan them in a day and send the ingredients to the grocery list in one tap.'}</div>`;
  }
  for (const r of recipes) {
    const n = (r.ingredients || []).length;
    html += `<button class="recipe" data-act="editRecipe" data-id="${r.id}"><b>${esc(r.title)}</b>
      <span class="muted small">${n} ingredient${n === 1 ? '' : 's'}${r.mins ? ` · ${esc(r.mins)} min` : ''}</span></button>`;
  }
  return html;
}

function viewSettings() {
  const cfg = firebaseConfig();
  const counts = ['meal', 'recipe', 'grocery', 'trip'].map((k) => store.list(k).length);
  let html = `<h2 style="margin-top:4px">Who's who</h2>
  <form class="card" data-form="names">
    <div class="grid2">
      <label class="field"><span>Person 1</span><input name="nameA" value="${esc(settings.nameA)}"></label>
      <label class="field"><span>Person 2</span><input name="nameB" value="${esc(settings.nameB)}"></label>
    </div>
    <div class="field"><span>On this phone, I am</span>
      <div class="seg">
        <label><input type="radio" name="me" value="A" ${settings.me === 'A' ? 'checked' : ''}><span>${esc(settings.nameA)}</span></label>
        <label><input type="radio" name="me" value="B" ${settings.me === 'B' ? 'checked' : ''}><span>${esc(settings.nameB)}</span></label>
      </div>
    </div>
    <label class="field"><span>Week starts on</span>
      <select name="weekStart">${[[1, 'Monday'], [6, 'Saturday'], [0, 'Sunday']].map(([v, n]) => `<option value="${v}" ${+settings.weekStart === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
    </label>
    <button class="btn primary block">Save</button>
  </form>

  <h2>Share with your partner</h2>
  <div class="card">`;
  if (!cfg) {
    html += `<p class="small" style="margin-top:0">Sync is not set up yet, so everything is saved on <b>this phone only</b>.
      To share one plan and one grocery list between both phones, add a free Firebase project (5 minutes, see README), then paste its config below or in <code>config.js</code>.</p>`;
  } else if (!settings.household) {
    html += `<p class="small" style="margin-top:0">Connect both phones to the same household:</p>
      <ol class="steps small"><li>On the <b>first</b> phone tap <b>Create household</b>.</li><li>On the <b>second</b> phone tap <b>Join</b> and type the code shown on the first.</li></ol>
      <div class="sheet-actions"><button class="btn primary" data-act="createHousehold">Create household</button><button class="btn" data-act="joinHousehold">Join with a code</button></div>`;
  } else {
    html += `<p class="small" style="margin-top:0">Household code. Type it on your partner's phone (Settings → Join with a code):</p>
      <div class="code">${esc(settings.household)}</div>
      <p class="small muted">Status: ${esc($('#sync').textContent)}</p>
      <div class="sheet-actions"><button class="btn" data-act="copyCode">Copy code</button><button class="btn danger" data-act="leaveHousehold">Disconnect</button></div>`;
  }
  html += `<details style="margin-top:12px"><summary class="small muted">Firebase config (advanced)</summary>
      <form data-form="firebase" style="margin-top:8px">
        <label class="field"><span>Paste the firebaseConfig object (JSON or JS)</span><textarea name="cfg" placeholder='{ "apiKey": "...", "projectId": "..." }'>${settings.firebase ? esc(JSON.stringify(settings.firebase, null, 1)) : ''}</textarea></label>
        <div class="sheet-actions"><button class="btn primary">Save config</button>${settings.firebase ? '<button type="button" class="btn danger" data-act="clearFirebase">Remove</button>' : ''}</div>
      </form></details>
  </div>

  <h2>Shops &amp; offer links</h2>
  <div class="card">
    <p class="small muted" style="margin-top:0">These shops appear as offer buttons on your lists, and as the shops the app remembers prices for. One line per shop: <code>Name | link | grocery/drug/both</code>. Leave the link empty for a shop with no offers page.</p>
    <form data-form="shops">
      <label class="field"><textarea name="shops" style="min-height:150px">${esc((settings.shops || DEFAULT_SHOPS).map((s) => `${s.name} | ${s.url} | ${s.list}`).join('\n'))}</textarea></label>
      <div class="sheet-actions"><button class="btn primary">Save shops</button><button type="button" class="btn" data-act="resetShops">Reset to Dresden defaults</button></div>
    </form>
    <p class="small muted" style="margin-bottom:0">${store.list('price').length} remembered price${store.list('price').length === 1 ? '' : 's'}.</p>
  </div>

  <h2>Install on your phone</h2>
  <div class="card small">
    <b>iPhone (Safari):</b> tap the Share button <span aria-hidden="true">⬆️</span> → <b>Add to Home Screen</b>.<br><br>
    <b>Android (Chrome):</b> tap the menu ⋮ → <b>Install app</b> / <b>Add to Home screen</b>.
  </div>

  <h2>Backup</h2>
  <div class="card">
    <p class="small muted" style="margin-top:0">${counts[0]} meals · ${counts[1]} recipes · ${counts[2]} grocery items · ${counts[3]} trips</p>
    <div class="sheet-actions">
      <button class="btn" data-act="exportData">Export</button>
      <label class="btn" style="text-align:center">Import<input type="file" accept="application/json" data-change="importData" hidden></label>
    </div>
  </div>
  <p class="small muted" style="text-align:center">Our Kitchen · works offline</p>`;
  return html;
}

/* ---------------- sheets (editors) ---------------- */
const sheet = $('#sheet');
function openSheet(html, onSubmit) {
  sheet.innerHTML = `<form class="sheet-in" method="dialog" autocomplete="off">${html}</form>`;
  const form = $('form', sheet);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const action = e.submitter?.value || 'save';
    if (action === 'cancel') return sheet.close();
    const data = Object.fromEntries(new FormData(form));
    if (onSubmit(action, data, form) !== false) sheet.close();
  });
  sheet.showModal();
}
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

const whoField = (name, value, withBoth = true) => `
  <div class="field"><span>${name === 'cook' ? 'Who cooks?' : 'Who goes?'}</span><div class="seg">
    <label><input type="radio" name="${name}" value="" ${!value ? 'checked' : ''}><span>—</span></label>
    <label><input type="radio" name="${name}" value="A" ${value === 'A' ? 'checked' : ''}><span>${esc(settings.nameA)}</span></label>
    <label><input type="radio" name="${name}" value="B" ${value === 'B' ? 'checked' : ''}><span>${esc(settings.nameB)}</span></label>
    ${withBoth ? `<label><input type="radio" name="${name}" value="both" ${value === 'both' ? 'checked' : ''}><span>Both</span></label>` : ''}
  </div></div>`;

function findRecipe(title) { return store.list('recipe').find((r) => norm(r.title) === norm(title)); }

function editMeal({ id, date, slot }) {
  const m = id ? store.get(id) : { kind: 'meal', date, slot, time: SLOTS.find((s) => s.id === slot)?.time };
  const slotName = SLOTS.find((s) => s.id === m.slot)?.name;
  const recipes = store.list('recipe');
  openSheet(`
    <h2>${esc(slotName)} · ${esc(fmt(parseDate(m.date), { weekday: 'long', day: 'numeric', month: 'short' }))}</h2>
    <label class="field"><span>Meal</span><input name="title" list="recipeList" value="${esc(m.title || '')}" placeholder="e.g. Couscous with lamb" required></label>
    <datalist id="recipeList">${recipes.map((r) => `<option value="${esc(r.title)}">`).join('')}</datalist>
    ${whoField('cook', m.cook)}
    <div class="grid2">
      <label class="field"><span>Cooking time</span><input type="time" name="time" value="${esc(m.time || '')}"></label>
      <label class="field"><span>Day</span><input type="date" name="date" value="${esc(m.date)}"></label>
    </div>
    <label class="field"><span>Notes</span><input name="notes" value="${esc(m.notes || '')}" placeholder="e.g. guests, thaw meat the night before"></label>
    ${id ? `<label class="checkline"><input type="checkbox" name="done" ${m.done ? 'checked' : ''}> Cooked ✓</label>` : ''}
    ${recipes.length ? `<label class="checkline"><input type="checkbox" name="toList"> Add recipe ingredients to the grocery list</label>` : ''}
    <div class="sheet-actions">
      <button class="btn primary" value="save">Save</button>
      <button class="btn" value="calendar">📆 Calendar</button>
      ${id ? '<button class="btn danger" value="delete" formnovalidate>Delete</button>' : ''}
      <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
    </div>`,
  (action, d) => {
    if (action === 'delete') { if (confirm('Delete this meal?')) store.del(id); return; }
    if (d.date !== m.date) {
      const clash = store.list('meal').find((x) => x.date === d.date && x.slot === m.slot && x.id !== m.id);
      if (clash && !confirm(`${slotName} on that day is already "${clash.title}". Replace it?`)) return false;
      if (clash) store.del(clash.id);
    }
    const r = findRecipe(d.title);
    const saved = store.put({ ...m, title: d.title.trim(), cook: d.cook || '', time: d.time, date: d.date, notes: d.notes.trim(), done: !!d.done, recipeId: r?.id || null });
    if (d.toList && r) toast(addIngredients(r, saved.title));
    else if (d.toList) toast('No saved recipe with that name — add it in Recipes first.');
    if (action === 'calendar') {
      downloadIcs({ title: `${slotName}: ${saved.title}${saved.cook ? ` (${personName(saved.cook)} cooks)` : ''}`, date: saved.date, time: saved.time || '19:00', mins: 60, notes: saved.notes });
    }
  });
}

function editTrip({ id, date }) {
  const t = id ? store.get(id) : { kind: 'trip', date, time: '10:00', who: settings.me };
  openSheet(`
    <h2>${id ? 'Shopping trip' : 'Plan a shopping trip'}</h2>
    <div class="grid2">
      <label class="field"><span>Day</span><input type="date" name="date" value="${esc(t.date)}" required></label>
      <label class="field"><span>Time</span><input type="time" name="time" value="${esc(t.time || '')}"></label>
    </div>
    <label class="field"><span>Where</span><input name="store" list="shopList" value="${esc(t.store || '')}" placeholder="e.g. Supermarket, dm, Apotheke"></label>
    <datalist id="shopList">${['Supermarket', 'Market', 'Butcher', ...DRUG_STORES].map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
    ${whoField('who', t.who)}
    <label class="field"><span>Notes</span><input name="notes" value="${esc(t.notes || '')}"></label>
    ${id ? `<label class="checkline"><input type="checkbox" name="done" ${t.done ? 'checked' : ''}> Done ✓</label>` : ''}
    <div class="sheet-actions">
      <button class="btn primary" value="save">Save</button>
      <button class="btn" value="calendar">📆 Calendar</button>
      ${id ? '<button class="btn danger" value="delete" formnovalidate>Delete</button>' : ''}
      <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
    </div>`,
  (action, d) => {
    if (action === 'delete') { if (confirm('Delete this trip?')) store.del(id); return; }
    const saved = store.put({ ...t, date: d.date, time: d.time, store: d.store.trim(), who: d.who || '', notes: d.notes.trim(), done: !!d.done });
    if (action === 'calendar') {
      const list = store.list('grocery').filter((g) => !g.checked).map((g) => `- ${g.name}${g.qty ? ` (${g.qty})` : ''}`).join('\n');
      downloadIcs({ title: `🛒 Shopping${saved.store ? ' · ' + saved.store : ''}${saved.who ? ` (${personName(saved.who)})` : ''}`, date: saved.date, time: saved.time || '10:00', mins: 60, notes: [saved.notes, list].filter(Boolean).join('\n\n') });
    }
  });
}

function editGrocery(id) {
  const g = store.get(id);
  openSheet(`
    <h2>Grocery item</h2>
    <div class="grid2">
      <label class="field"><span>Item</span><input name="name" value="${esc(g.name)}" required></label>
      <label class="field"><span>Quantity</span><input name="qty" value="${esc(g.qty || '')}"></label>
    </div>
    <label class="field"><span>Aisle</span><select name="category">${CATEGORIES.map((c) => `<option ${c === (g.category || 'Other') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    ${priceFields(g.name, g)}
    <div class="sheet-actions">
      <button class="btn primary" value="save">Save</button>
      <button class="btn danger" value="delete" formnovalidate>Delete</button>
      <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
    </div>`,
  (action, d) => {
    if (action === 'delete') return store.del(id);
    recordPrice(d.name, d.priceShop, parseAmount(d.price));
    if (d.priceShop) state.lastShop = d.priceShop;
    store.put({ ...g, name: d.name.trim(), qty: d.qty.trim(), category: d.category });
  });
}

function editRecipe(id) {
  const r = id ? store.get(id) : { kind: 'recipe', ingredients: [] };
  openSheet(`
    <h2>${id ? 'Recipe' : 'New recipe'}</h2>
    <label class="field"><span>Name</span><input name="title" value="${esc(r.title || '')}" required placeholder="e.g. Chicken tagine"></label>
    <label class="field"><span>Time (minutes)</span><input name="mins" inputmode="numeric" value="${esc(r.mins || '')}"></label>
    <label class="field"><span>Ingredients — one per line (quantity after a comma)</span>
      <textarea name="ingredients" placeholder="Chicken, 1 kg&#10;Onions, 2&#10;Olives&#10;Preserved lemon">${esc((r.ingredients || []).join('\n'))}</textarea></label>
    <label class="field"><span>Steps / notes</span><textarea name="notes">${esc(r.notes || '')}</textarea></label>
    <div class="sheet-actions">
      <button class="btn primary" value="save">Save</button>
      ${id ? '<button class="btn" value="toList">🛒 Add to list</button><button class="btn" value="plan">📅 Plan it</button><button class="btn danger" value="delete" formnovalidate>Delete</button>' : ''}
      <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
    </div>`,
  (action, d) => {
    if (action === 'delete') { if (confirm('Delete this recipe?')) store.del(id); return; }
    const saved = store.put({ ...r, title: d.title.trim(), mins: d.mins.trim(), notes: d.notes, ingredients: d.ingredients.split('\n').map((s) => s.trim()).filter(Boolean) });
    if (action === 'toList') toast(addIngredients(saved, saved.title));
    if (action === 'plan') {
      setTimeout(() => planRecipe(saved), 50);
    }
  });
}

const drugSectionSelect = (v) => `<select name="section">${DRUG_SECTIONS.map((s) => `<option value="${s.id}" ${s.id === v ? 'selected' : ''}>${s.ico} ${s.name}</option>`).join('')}</select>`;
const drugStoreSelect = (v) => `<select name="store"><option value="any">Any shop</option>${DRUG_STORES.map((s) => `<option ${s === v ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>`;

function editDrug(id) {
  const g = store.get(id);
  openSheet(`
    <h2>Item</h2>
    <label class="field"><span>Item</span><input name="name" value="${esc(g.name)}" required></label>
    <div class="grid2">
      <label class="field"><span>Quantity</span><input name="qty" value="${esc(g.qty || '')}"></label>
      <label class="field"><span>Size (clothes / diapers)</span><input name="size" value="${esc(g.size || '')}" placeholder="e.g. 62/68"></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Section</span>${drugSectionSelect(g.section)}</label>
      <label class="field"><span>Where to buy</span>${drugStoreSelect(g.store)}</label>
    </div>
    <label class="field"><span>Note</span><input name="note" value="${esc(g.note || '')}" placeholder="e.g. brand, colour, on offer"></label>
    ${priceFields(g.name, g)}
    <div class="sheet-actions">
      <button class="btn primary" value="save">Save</button>
      <button class="btn danger" value="delete" formnovalidate>Delete</button>
      <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
    </div>`,
  (action, d) => {
    if (action === 'delete') return store.del(id);
    recordPrice(d.name, d.priceShop, parseAmount(d.price));
    if (d.priceShop) state.lastShop = d.priceShop;
    store.put({ ...g, name: d.name.trim(), qty: d.qty.trim(), size: d.size.trim(), section: d.section, store: d.store, note: d.note.trim() });
  });
}

function quickAdd(sec) {
  const s = DRUG_SECTIONS.find((x) => x.id === sec);
  const open = store.list('drug').filter((g) => !g.checked).map((g) => norm(g.name));
  openSheet(`
    <h2>${s.ico} Quick add: ${esc(s.name)}</h2>
    <div class="quick">${QUICK_ADD[sec].map((n) => `<label><input type="checkbox" name="q" value="${esc(n)}" ${open.includes(norm(n)) ? 'disabled' : ''}><span>${esc(n)}${open.includes(norm(n)) ? ' ✓' : ''}</span></label>`).join('')}</div>
    <div class="grid2">
      <label class="field"><span>Size (optional)</span><input name="size" placeholder="${sec === 'clothes' ? 'e.g. 62/68' : sec === 'care' ? 'e.g. size 3' : ''}"></label>
      <label class="field"><span>Where to buy</span>${drugStoreSelect(state.drugStore)}</label>
    </div>
    <div class="sheet-actions"><button class="btn primary" value="save">Add selected</button><button class="btn ghost" value="cancel" formnovalidate>Cancel</button></div>`,
  (action, d, form) => {
    const names = new FormData(form).getAll('q');
    for (const name of names) store.put({ kind: 'drug', name, qty: '', size: d.size.trim(), section: sec, store: d.store, checked: false });
    if (names.length) toast(`Added ${names.length} item${names.length === 1 ? '' : 's'}`);
  });
}

async function readReceiptFile(file) {
  if (file.type === 'application/pdf') {
    if (file.size > 900 * 1024) throw new Error('This PDF is too large (max ~900 KB). Take a screenshot or photo of it instead.');
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read this picture.')); i.src = url; });
    let max = 1600, q = 0.75, out = '';
    for (let k = 0; k < 8; k++) {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', q);
      if (out.length < 900000) return out; // must fit in one Firestore document (1 MiB)
      if (q > 0.5) q -= 0.1; else max = Math.round(max * 0.8);
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

function editExpense(id, newImage) {
  const e = id ? store.get(id) : { kind: 'expense', date: iso(today()), who: settings.me, store: state.lastStore || 'dm' };
  const imgHtml = newImage
    ? (newImage.startsWith('data:application/pdf') ? '<div class="preview pdf">📄 PDF receipt</div>' : `<img class="preview" src="${newImage}" alt="Receipt">`)
    : e.imageId ? `<img class="preview" data-img="${esc(e.imageId)}" alt="Receipt">` : '';
  openSheet(`
    <h2>${newImage ? 'New receipt' : id ? (e.imageId ? 'Receipt' : 'Expense') : 'New expense'}</h2>
    ${imgHtml ? `<div class="previewwrap">${imgHtml}${e.imageId ? '<button type="button" class="btn small" data-act="openImage" data-img="' + esc(e.imageId) + '">Open full size</button>' : ''}</div>` : ''}
    <div class="grid2">
      <label class="field"><span>Shop</span><select name="store">${EXPENSE_STORES.map((s) => `<option ${s === e.store ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
      <label class="field"><span>Amount (€)</span><input name="amount" inputmode="decimal" value="${e.amount ? Number(e.amount).toFixed(2).replace('.', ',') : ''}" placeholder="0,00" ${newImage ? '' : 'required'}></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Date</span><input type="date" name="date" value="${esc(e.date)}" required></label>
      <label class="field"><span>For</span><select name="forWhom">
        <option value="">Family</option><option value="baby" ${e.forWhom === 'baby' ? 'selected' : ''}>👶 Baby</option>
        <option value="A" ${e.forWhom === 'A' ? 'selected' : ''}>${esc(settings.nameA)}</option><option value="B" ${e.forWhom === 'B' ? 'selected' : ''}>${esc(settings.nameB)}</option>
      </select></label>
    </div>
    <div class="field"><span>Paid by</span><div class="seg">
      <label><input type="radio" name="who" value="A" ${e.who === 'A' ? 'checked' : ''}><span>${esc(settings.nameA)}</span></label>
      <label><input type="radio" name="who" value="B" ${e.who === 'B' ? 'checked' : ''}><span>${esc(settings.nameB)}</span></label>
    </div></div>
    <label class="field"><span>Note</span><input name="note" value="${esc(e.note || '')}" placeholder="e.g. prescription, diapers, Zuzahlung"></label>
    <div class="sheet-actions">
      <button class="btn primary" value="save">Save</button>
      ${id ? '<button class="btn danger" value="delete" formnovalidate>Delete</button>' : ''}
      <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
    </div>`,
  (action, d) => {
    if (action === 'delete') {
      if (!confirm(e.imageId ? 'Delete this expense and its receipt?' : 'Delete this expense?')) return false;
      if (e.imageId) images.del(e.imageId);
      return store.del(id);
    }
    const item = { ...e, store: d.store, amount: parseAmount(d.amount), date: d.date, forWhom: d.forWhom, who: d.who || settings.me, note: d.note.trim() };
    if (newImage) { item.imageId = uid(); images.put(item.imageId, newImage); }
    state.lastStore = d.store;
    store.put(item);
    toast(newImage ? 'Receipt saved 🧾' : 'Saved');
  });
  hydrateImages(sheet);
}

async function openImage(imgId) {
  const d = await images.get(imgId);
  if (!d) return toast('Receipt not available yet — check your connection.');
  const blob = await (await fetch(d)).blob();
  if (window.AndroidBridge) return saveBlob(blob, blob.type === 'application/pdf' ? 'receipt.pdf' : 'receipt.jpg');
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank');
  if (!w) location.href = url;
}

function exportCsv() {
  const y = String(state.month.getFullYear());
  const rows = store.list('expense').filter((e) => (e.date || '').startsWith(y)).sort((a, b) => a.date.localeCompare(b.date));
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const csv = ['Date;Shop;Group;Amount;For;Paid by;Note;Receipt',
    ...rows.map((e) => [e.date, e.store, storeGroup(e.store), String(e.amount || 0).replace('.', ','),
      e.forWhom === 'baby' ? 'Baby' : personName(e.forWhom) || 'Family', personName(e.who), e.note, e.imageId ? 'yes' : ''].map(q).join(';'))].join('\r\n');
  saveBlob(new Blob(['\ufeff' + csv], { type: 'text/csv' }), `expenses-${y}.csv`);
}

function planRecipe(r) {
  const t = today();
  openSheet(`
    <h2>Plan "${esc(r.title)}"</h2>
    <div class="grid2">
      <label class="field"><span>Day</span><input type="date" name="date" value="${iso(t)}" required></label>
      <label class="field"><span>Meal</span><select name="slot">${SLOTS.map((s) => `<option value="${s.id}" ${s.id === 'dinner' ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label>
    </div>
    ${whoField('cook', settings.me)}
    <label class="checkline"><input type="checkbox" name="toList" checked> Add ingredients to the grocery list</label>
    <div class="sheet-actions"><button class="btn primary" value="save">Plan</button><button class="btn ghost" value="cancel" formnovalidate>Cancel</button></div>`,
  (action, d) => {
    const existing = store.list('meal').find((x) => x.date === d.date && x.slot === d.slot);
    if (existing && !confirm(`Replace "${existing.title}"?`)) return false;
    const slot = SLOTS.find((s) => s.id === d.slot);
    store.put({ ...(existing || { kind: 'meal' }), date: d.date, slot: d.slot, time: existing?.time || slot.time, title: r.title, recipeId: r.id, cook: d.cook || '', done: false });
    if (d.toList) toast(addIngredients(r, r.title));
    else toast('Planned ✓');
  });
}

/* ---------------- actions ---------------- */
function splitIngredient(line) {
  const i = line.indexOf(',');
  return i === -1 ? { name: line.trim(), qty: '' } : { name: line.slice(0, i).trim(), qty: line.slice(i + 1).trim() };
}
function addIngredients(recipe, mealTitle) {
  const open = store.list('grocery').filter((g) => !g.checked);
  let added = 0;
  for (const line of recipe.ingredients || []) {
    const { name, qty } = splitIngredient(line);
    if (!name || open.some((g) => norm(g.name) === norm(name))) continue;
    const it = { kind: 'grocery', name, qty, category: guessCategory(name), checked: false, forMeal: mealTitle };
    store.put(it); open.push(it); added++;
  }
  return added ? `Added ${added} item${added === 1 ? '' : 's'} to groceries 🛒` : 'Everything is already on the list ✓';
}

function weekToList() {
  const keys = Array.from({ length: 7 }, (_, i) => iso(addDays(state.weekStart, i)));
  const meals = store.list('meal').filter((m) => keys.includes(m.date) && !m.done);
  let total = 0;
  for (const m of meals) {
    const r = (m.recipeId && store.get(m.recipeId)) || findRecipe(m.title);
    if (!r) continue;
    const before = store.list('grocery').length;
    addIngredients(r, m.title);
    total += store.list('grocery').length - before;
  }
  toast(total ? `Added ${total} item${total === 1 ? '' : 's'} for this week 🛒` : meals.length ? 'Nothing new to add (meals need a saved recipe with ingredients).' : 'No meals planned this week yet.');
}

function copyLastWeek() {
  const prev = Array.from({ length: 7 }, (_, i) => iso(addDays(state.weekStart, i - 7)));
  const meals = store.list('meal');
  const src = meals.filter((m) => prev.includes(m.date));
  if (!src.length) return toast('Nothing planned the week before.');
  let n = 0;
  for (const m of src) {
    const date = iso(addDays(parseDate(m.date), 7));
    if (meals.some((x) => x.date === date && x.slot === m.slot)) continue;
    const { id, updatedAt, createdBy, done, ...rest } = m;
    store.put({ ...rest, date, done: false }); n++;
  }
  toast(n ? `Copied ${n} meal${n === 1 ? '' : 's'} ✓` : 'This week already has those meals.');
}

function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }
function downloadIcs({ title, date, time, mins, notes }) {
  const [h, mi] = (time || '19:00').split(':').map(Number);
  const start = parseDate(date); start.setHours(h, mi);
  const end = new Date(start.getTime() + mins * 60000);
  const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const now = new Date();
  const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const body = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Our Kitchen//EN', 'BEGIN:VEVENT',
    `UID:${uid()}@our-kitchen`, `DTSTAMP:${utc}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${icsEscape(title)}`, notes ? `DESCRIPTION:${icsEscape(notes)}` : '',
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(title)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');
  saveBlob(new Blob([body], { type: 'text/calendar' }), 'our-kitchen-event.ics');
}

/* Save or open a file: through Android when running as the APK, as a download in browsers. */
async function saveBlob(blob, name) {
  if (window.AndroidBridge) {
    const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
    window.AndroidBridge.saveFile(name, blob.type || 'application/octet-stream', b64);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function parseConfig(text) {
  const t = text.trim();
  if (!t) return null;
  const body = t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  try { return JSON.parse(body); } catch { /* fall through */ }
  // accept the JS-object form copied from the Firebase console: { apiKey: "..." }
  const obj = {};
  for (const m of body.matchAll(/([A-Za-z]+)\s*:\s*["']([^"']*)["']/g)) obj[m[1]] = m[2];
  return obj.apiKey ? obj : null;
}

/* ---------------- event wiring ---------------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const { act, id, date, slot } = el.dataset;
  const actions = {
    tab: () => { state.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
    week: () => { state.weekStart = addDays(state.weekStart, +el.dataset.d); render(); },
    thisWeek: () => { e.preventDefault(); state.weekStart = startOfWeek(today(), settings.weekStart); render(); },
    editMeal: () => editMeal({ id, date, slot }),
    editTrip: () => editTrip({ id, date }),
    editGrocery: () => editGrocery(id),
    editRecipe: () => editRecipe(id),
    toggleGrocery: () => { const g = store.get(id); store.put({ ...g, checked: !g.checked }); },
    clearChecked: () => { for (const g of store.list('grocery').filter((x) => x.checked)) store.del(g.id); toast('Cleared'); },
    weekToList,
    copyWeek: copyLastWeek,
    createHousehold: () => {
      settings.household = newHouseholdCode(); settings.pendingUpload = true; saveSettings(); location.reload();
    },
    joinHousehold: () => {
      const code = (prompt('Enter the household code shown on the other phone:') || '').trim().toUpperCase().replace(/\s+/g, '');
      if (!code) return;
      if (code.replace(/-/g, '').length < 16) return alert('That code looks too short. It looks like ABCD-EFGH-JKLM-NPQR.');
      settings.household = code.includes('-') ? code : code.match(/.{1,4}/g).join('-');
      settings.pendingUpload = true; saveSettings(); location.reload();
    },
    copyCode: () => navigator.clipboard?.writeText(settings.household).then(() => toast('Code copied')),
    leaveHousehold: () => {
      if (!confirm('Stop syncing this phone? Your data stays on the other phone.')) return;
      settings.household = ''; saveSettings(); location.reload();
    },
    clearFirebase: () => { settings.firebase = null; saveSettings(); location.reload(); },
    exportData: async () => {
      const items = [...store.items.values()];
      const imgs = {};
      for (const it of items) if (it.imageId) imgs[it.imageId] = await images.get(it.imageId);
      saveBlob(new Blob([JSON.stringify({ items, images: imgs })], { type: 'application/json' }), `our-kitchen-backup-${iso(today())}.json`);
    },
    // Baby & drugstore
    drugStore: () => { state.drugStore = el.dataset.s; render(); },
    toggleDrug: () => { const g = store.get(id); store.put({ ...g, checked: !g.checked }); },
    editDrug: () => editDrug(id),
    clearDrug: () => { for (const g of store.list('drug').filter((x) => x.checked)) store.del(g.id); toast('Cleared'); },
    quickAdd: () => quickAdd(el.dataset.sec),
    // Expenses & receipts
    month: () => { const m = state.month; state.month = new Date(m.getFullYear(), m.getMonth() + +el.dataset.d, 1); render(); },
    thisMonth: () => { e.preventDefault(); state.month = new Date(today().getFullYear(), today().getMonth(), 1); render(); },
    moneyView: () => { state.moneyView = el.dataset.v; render(); },
    editExpense: () => editExpense(id),
    openImage: () => openImage(el.dataset.img),
    exportCsv,
    clearPrices: () => {
      const key = priceKey(el.dataset.name);
      for (const pr of store.list('price').filter((x) => x.item === key)) store.del(pr.id);
      toast('Prices forgotten');
      if (sheet.open) sheet.close();
    },
    resetShops: () => { settings.shops = null; saveSettings(); toast('Links reset'); render(); },
  };
  actions[act]?.();
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  if (form.dataset.form === 'addGrocery') {
    const name = d.name.trim();
    if (!name) return;
    const dup = store.list('grocery').find((g) => !g.checked && norm(g.name) === norm(name));
    if (dup) { toast(`"${dup.name}" is already on the list`); form.reset(); return; }
    form.reset();
    store.put({ kind: 'grocery', name, qty: d.qty.trim(), category: guessCategory(name), checked: false });
    $('#gName')?.focus();
  } else if (form.dataset.form === 'addDrug') {
    const name = d.name.trim();
    if (!name) return;
    const dup = store.list('drug').find((g) => !g.checked && norm(g.name) === norm(name));
    if (dup) { toast(`"${dup.name}" is already on the list`); form.reset(); return; }
    store.put({ kind: 'drug', name, qty: d.qty.trim(), size: '', section: d.section || guessDrugSection(name), store: d.store || 'any', checked: false });
    $('#dName').value = ''; $('#dQty').value = '';
    $('#dName')?.focus();
  } else if (form.dataset.form === 'names') {
    Object.assign(settings, { nameA: d.nameA.trim() || 'Me', nameB: d.nameB.trim() || 'Partner', me: d.me || 'A', weekStart: +d.weekStart });
    saveSettings();
    state.weekStart = startOfWeek(today(), settings.weekStart);
    toast('Saved'); render();
  } else if (form.dataset.form === 'shops') {
    const list = d.shops.split('\n').map((line) => {
      const [name, url = '', kind = 'grocery'] = line.split('|').map((x) => x.trim());
      return name ? { name, url, list: ['grocery', 'drug', 'both'].includes(kind) ? kind : 'grocery' } : null;
    }).filter(Boolean);
    if (!list.length) return alert('Add at least one shop, e.g. "Lidl | https://www.lidl.de/prospekte | grocery".');
    settings.shops = list; saveSettings(); toast('Saved'); render();
  } else if (form.dataset.form === 'firebase') {
    const cfg = parseConfig(d.cfg);
    if (!cfg) return alert('Could not read that config. Paste the whole firebaseConfig = { ... } block.');
    settings.firebase = cfg; saveSettings(); location.reload();
  }
});

document.addEventListener('input', (e) => {
  if (e.target.dataset.input === 'recipeQuery') { state.recipeQuery = e.target.value; render(); }
});

document.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (e.target.dataset.change === 'receipt') {
    e.target.value = '';
    toast('Reading receipt…');
    try { editExpense(null, await readReceiptFile(file)); } catch (err) { alert(err.message); }
    return;
  }
  if (e.target.dataset.change !== 'importData') return;
  try {
    const { items, images: imgs = {} } = JSON.parse(await file.text());
    if (!Array.isArray(items)) throw new Error('bad file');
    if (!confirm(`Import ${items.length} items? Items with the same id will be replaced.`)) return;
    for (const [imgId, data] of Object.entries(imgs)) if (data) await images.put(imgId, data);
    for (const it of items) if (it && it.id && it.kind) store.put(it);
    toast('Imported ✓');
  } catch { alert('That file is not an Our Kitchen backup.'); }
});

/* ---------------- start ---------------- */
await store.load();
render();
setSync('local');
startSync();
// Android back button (APK): close an open sheet, then return to the plan, then leave the app.
window.__onBack = () => {
  if (sheet.open) { sheet.close(); return true; }
  if (state.tab !== 'plan') { state.tab = 'plan'; render(); return true; }
  return false;
};
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !window.AndroidBridge) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

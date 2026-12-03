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

/* ---------------- settings ---------------- */
const LS_SETTINGS = 'ok.settings';
const LS_ITEMS = 'ok.items';
const settings = Object.assign(
  { nameA: 'Me', nameB: 'My wife', me: 'A', weekStart: 1, household: '', firebase: null, pendingUpload: false },
  JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}')
);
const saveSettings = () => localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
const personName = (who) => (who === 'A' ? settings.nameA : who === 'B' ? settings.nameB : who === 'both' ? 'Together' : '');
const whoChip = (who) => (who ? `<span class="chip ${who}">${who === 'both' ? '👫' : '👩‍🍳'} ${esc(personName(who))}</span>` : '');

/* ---------------- store ---------------- */
const store = {
  items: new Map(),
  remote: null,
  load() {
    try { for (const it of JSON.parse(localStorage.getItem(LS_ITEMS) || '[]')) this.items.set(it.id, it); } catch { /* ignore */ }
  },
  save() { localStorage.setItem(LS_ITEMS, JSON.stringify([...this.items.values()])); },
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
    if (settings.pendingUpload) {
      for (const it of store.items.values()) store.remote.put(it);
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
const state = { tab: 'plan', weekStart: startOfWeek(today(), settings.weekStart), recipeQuery: '' };

/* ---------------- views ---------------- */
function render() {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
  const toBuy = store.list('grocery').filter((g) => !g.checked).length;
  $('#shopBadge').textContent = toBuy ? String(toBuy) : '';
  const views = { plan: viewPlan, shop: viewShop, recipes: viewRecipes, settings: viewSettings };
  const titles = { plan: 'Meal plan', shop: 'Groceries', recipes: 'Recipes', settings: 'Settings' };
  $('#title').textContent = titles[state.tab];
  // keep the grocery input focused & its value across re-renders
  const active = document.activeElement;
  const keep = active && active.id ? { id: active.id, value: active.value } : null;
  $('#view').innerHTML = views[state.tab]();
  if (keep && keep.id && $('#' + keep.id)) { const el = $('#' + keep.id); el.value = keep.value; el.focus(); }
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

  html += `<h2>To buy</h2>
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
  return `<div class="gitem">
    <button class="check ${g.checked ? 'on' : ''}" data-act="toggleGrocery" data-id="${g.id}" aria-label="Toggle">${g.checked ? '✓' : ''}</button>
    <button class="gname ${g.checked ? 'done' : ''}" data-act="toggleGrocery" data-id="${g.id}">${esc(g.name)}${from ? `<span class="from">${esc(from)}</span>` : ''}</button>
    <span class="qty">${esc(g.qty || '')}</span>
    <button class="more" data-act="editGrocery" data-id="${g.id}" aria-label="Edit">⋯</button>
  </div>`;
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
    <label class="field"><span>Where</span><input name="store" value="${esc(t.store || '')}" placeholder="e.g. Supermarket, market, butcher"></label>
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
    <div class="sheet-actions">
      <button class="btn primary" value="save">Save</button>
      <button class="btn danger" value="delete" formnovalidate>Delete</button>
      <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
    </div>`,
  (action, d) => {
    if (action === 'delete') return store.del(id);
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
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/calendar' }));
  a.download = 'our-kitchen-event.ics';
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
    exportData: () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ items: [...store.items.values()] }, null, 1)], { type: 'application/json' }));
      a.download = `our-kitchen-backup-${iso(today())}.json`; a.click();
    },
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
  } else if (form.dataset.form === 'names') {
    Object.assign(settings, { nameA: d.nameA.trim() || 'Me', nameB: d.nameB.trim() || 'Partner', me: d.me || 'A', weekStart: +d.weekStart });
    saveSettings();
    state.weekStart = startOfWeek(today(), settings.weekStart);
    toast('Saved'); render();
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
  if (e.target.dataset.change !== 'importData') return;
  const file = e.target.files[0];
  if (!file) return;
  try {
    const { items } = JSON.parse(await file.text());
    if (!Array.isArray(items)) throw new Error('bad file');
    if (!confirm(`Import ${items.length} items? Items with the same id will be replaced.`)) return;
    for (const it of items) if (it && it.id && it.kind) store.put(it);
    toast('Imported ✓');
  } catch { alert('That file is not an Our Kitchen backup.'); }
});

/* ---------------- start ---------------- */
store.load();
render();
setSync('local');
startSync();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

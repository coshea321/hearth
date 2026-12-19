// ============================================================
// PANTRY (v538) — what food and household basics are in the house.
// A view inside Recipes (🥫 Pantry, beside 📅 Week plan), because its whole
// job is to connect the recipe book and the grocery list:
//   · the recipe review screen starts an ingredient you have UNTICKED
//     (without saving it as a "never buy" staple — it is only in stock now);
//   · "Add week to groceries" skips ingredients that are in stock;
//   · Low/Out items go onto the grocery list in one tap;
//   · ticking a grocery item off marks its Low/Out pantry match In stock
//     AT ONCE (pantryOnGroceryTick, called from toggleItem — Cathal changed
//     this from "ask first" on 19/12/2026, before v538 merged); unticking it
//     again in the same session puts the old status back, so a misclick is
//     harmless. The review banner stays as the fallback for ticks that
//     didn't come through toggleItem on this phone (an older app version).
// Status only — In stock / Low / Out — no quantities (confirmed 19/12/2026:
// counts go stale within a week).
//
// One shared household store, `fl4_pantry`: whole-record newest-wins by
// `updated`, `fl4_tomb_pantry` for deletions, both channels — the Energy /
// Golf contract. A cleared note stores "" — never a dropped key (v296).
// Read only through getPantry(), which normalises at the read boundary.
// ============================================================
var PANTRY_STATUSES = [
  { key:"in",  label:"In stock", color:"#2D6B35", bg:"#E6F2E6" },
  { key:"low", label:"Low",      color:"#9A5A00", bg:"#FBEFD8" },
  { key:"out", label:"Out",      color:"#A03A2A", bg:"#F8E2DE" }
];
var PANTRY_LOCATIONS = [
  { key:"fridge",     label:"Fridge",     ico:"&#x1F9CA;" },
  { key:"freezer",    label:"Freezer",    ico:"&#x2744;&#xFE0F;" },
  { key:"cupboard",   label:"Cupboard",   ico:"&#x1F96B;" },
  { key:"countertop", label:"Countertop", ico:"&#x1F9C2;" },
  { key:"utility",    label:"Utility",    ico:"&#x1F9F4;" }
];
function pantryStatusMeta(k) {
  for (var i = 0; i < PANTRY_STATUSES.length; i++) if (PANTRY_STATUSES[i].key === k) return PANTRY_STATUSES[i];
  return PANTRY_STATUSES[0];
}
function pantryLocMeta(k) {
  for (var i = 0; i < PANTRY_LOCATIONS.length; i++) if (PANTRY_LOCATIONS[i].key === k) return PANTRY_LOCATIONS[i];
  return PANTRY_LOCATIONS[2];
}

function pantryNormalise(r) {
  r = r || {};
  r.name = typeof r.name === "string" ? r.name : "";
  r.location = pantryLocMeta(r.location).key;
  r.status = pantryStatusMeta(r.status).key;
  r.note = typeof r.note === "string" ? r.note : "";
  // statusAt (v538): when the status last CHANGED — set only by a status
  // change, so editing a note or location never moves it. "" on records
  // saved before it existed; pantryStatusAt falls back to `updated` there.
  r.statusAt = typeof r.statusAt === "number" && isFinite(r.statusAt) ? r.statusAt : "";
  return r;
}
function pantryStatusAt(p) { return p && p.statusAt !== "" && p.statusAt != null ? p.statusAt : ((p && p.updated) || 0); }
function getPantry() {
  var p = storeGet("fl4_pantry");
  if (!Array.isArray(p)) return [];
  return p.filter(function(x){ return x && typeof x === "object" && x.id != null; }).map(pantryNormalise);
}
function savePantry(p) {
  storeSet("fl4_pantry", p);
  pushPersonal();
  if (typeof isHouseholdSet === "function" && isHouseholdSet()) pushHousehold();
}
// Ids: never Date.now() inside a loop (the v400 recipe-import collision) —
// one past the biggest id in use, or now, whichever is larger.
function pantryNextId(list) {
  var max = 0;
  (list || []).forEach(function(r){ if (r && +r.id > max) max = +r.id; });
  return Math.max(Date.now(), max + 1);
}

// Whole-record newest-wins + tombstones — the mergeEnergyData contract.
function mergePantryData(localP, incomingP, tombs) {
  tombs = tombs || {};
  var push = false;
  var incById = {};
  (incomingP || []).forEach(function(r){ if (r && r.id != null) incById[r.id] = r; });
  var localIds = {};
  var merged = (localP || []).filter(function(r){ return r && r.id != null; }).map(function(r){
    localIds[r.id] = true;
    var inc = incById[r.id];
    if (!inc) { push = true; return r; }
    var winner, loser;
    if ((inc.updated||0) > (r.updated||0)) { winner = inc; loser = r; }
    else {
      if ((r.updated||0) > (inc.updated||0)) push = true;
      winner = r; loser = inc;
    }
    Object.keys(loser).forEach(function(k){ if (winner[k] === undefined) winner[k] = loser[k]; });
    return winner;
  });
  var fresh = (incomingP || []).filter(function(r){ return r && r.id != null && !localIds[r.id]; });
  var full = fresh.concat(merged);
  var pre = full.length;
  full = full.filter(function(r){ return !(tombs[r.id] && tombs[r.id] >= (r.updated||0)); });
  if (full.length < pre) push = true;
  return { pantry: full, push: push };
}

// ── Matching a recipe ingredient / grocery item to a pantry item ──────────
// Pantry names are what is on the packet ("Kelkin Gluten-Free Lasagne
// Sheets"); recipe lines are generic ("lasagne sheets"). Both go through
// groceryNameKey (plurals, spellings), lose a few packet words that never
// decide what a thing IS, and then match when one name's words END the
// other's: "lasagne sheet" ends "kelkin lasagne sheet", "egg" ends "free
// range egg". Ending, not merely containing, on purpose — "tomato" is
// contained in "tomato puree" but does not end it, so fresh tomatoes are not
// read as in stock because there is a tube of puree. It still is not perfect
// ("chopped tomatoes" ends with "tomato"), which is why the review screen
// always names the pantry item it matched.
var PANTRY_SKIP_WORDS = { gluten:1, free:1, gf:1, organic:1, range:1, fresh:1, large:1, small:1, the:1, of:1, and:1, "&":1 };
function pantryWords(name) {
  return groceryNameKey(name).split(" ").filter(function(w){ return w && !PANTRY_SKIP_WORDS[w]; });
}
function pantryWordsMatch(a, b) {
  if (!a.length || !b.length) return false;
  var s = a.length <= b.length ? a : b, l = a.length <= b.length ? b : a;
  var off = l.length - s.length;
  for (var i = 0; i < s.length; i++) if (s[i] !== l[off + i]) return false;
  return true;
}
// The best pantry match for a name: an exact key beats an ending match ("Milk"
// is the Milk item, not the Plant milk), then In stock beats Low beats Out.
// null when nothing matches.
function pantryLookup(name, list) {
  var w = pantryWords(name);
  if (!w.length) return null;
  var key = w.join(" ");
  var rank = { "in":0, low:1, out:2 };
  var best = null, bestScore = 99;
  (list || getPantry()).forEach(function(p){
    var pw = pantryWords(p.name);
    if (!pantryWordsMatch(w, pw)) return;
    var score = (pw.join(" ") === key ? 0 : 3) + rank[p.status];
    if (score < bestScore) { best = p; bestScore = score; }
  });
  return best;
}
// What the recipe screens show for one ingredient: the matched item, or
// null. noBuy staples and section headers are not pantry questions.
function pantryForIngredient(ing, list) {
  if (!ing || !ing.name || isHeaderIng(ing) || ing.noBuy) return null;
  return pantryLookup(recipeGroceryName(rescueIngredientMeasure(ing)), list);
}
// Have / total for a recipe — "have" is In stock or Low.
function pantryRecipeCoverage(r, list) {
  var total = 0, have = 0, missing = [];
  (r && r.ingredients || []).forEach(function(ing){
    if (!ing || !ing.name || !String(ing.name).trim() || isHeaderIng(ing) || ing.noBuy) return;
    total++;
    var p = pantryForIngredient(ing, list);
    if (p && p.status !== "out") have++;
    else missing.push(recipeGroceryName(rescueIngredientMeasure(ing)));
  });
  return { total: total, have: have, missing: missing };
}

// Grocery aisle for a name — the same keyword table addRecipeToGroceries uses.
function pantryGroceryCat(name) {
  var low = String(name || "").toLowerCase();
  for (var i = 0; i < GROCERY_KW.length; i++) { if (low.indexOf(GROCERY_KW[i][0]) !== -1) return GROCERY_KW[i][1]; }
  return "other";
}
function pantrySaveGrocery(d) {
  storeSet(LIST_CONFIG.grocery.key, d);
  pushPersonal();
  if (isHouseholdSet() && isSynced("grocery")) pushHousehold();
  if (currentList === "grocery" && typeof renderList === "function") renderList();
}

// Low/Out → grocery list. An item already on the list (not ticked) is left
// alone; a ticked-off copy is revived; otherwise a new item is added.
function pantryAddNeedsToGroceries() {
  var need = getPantry().filter(function(p){ return p.status !== "in" && p.name.trim(); });
  if (!need.length) { toast("Nothing is Low or Out"); return; }
  var d = loadListData("grocery");
  var added = 0, already = 0, revived = 0;
  need.forEach(function(p){
    var k = groceryNameKey(p.name), hit = null, hitDone = null;
    d.items.forEach(function(it){
      if (!it || groceryNameKey(it.name) !== k) return;
      if (!it.done) hit = it; else if (!hitDone) hitDone = it;
    });
    if (hit) { already++; return; }
    if (hitDone) {
      hitDone.done = false; hitDone.added = Date.now(); hitDone.updated = Date.now();
      addToHistFor("grocery", hitDone.name, hitDone.catId);
      revived++;
      return;
    }
    var name = p.name.trim(), catId = pantryGroceryCat(name);
    d.items.unshift({ id: pantryNextId(d.items), name: name, catId: catId, done: false, addedBy: hearthUser,
                      updated: Date.now(), added: Date.now() });
    addToHistFor("grocery", name, catId);
    added++;
  });
  if (added || revived) pantrySaveGrocery(d);
  var msg = "&#x1F6D2; Added " + (added + revived) + " to Grocery";
  if (already) msg += ", " + already + " already on the list";
  toast(msg);
}

// Tick → restock. Only a Low/Out match is touched (an In-stock one is left
// alone), and only on the user's own tap — never from merge/render/sync.
// The undo record is in memory on purpose: an untick right after a tick is a
// misclick; days later it is a new decision and should not rewrite the pantry.
var _pantryTickUndo = {};   // grocery item id -> { pid, status, statusAt, at }
function pantryOnGroceryTick(item) {
  if (!item || !item.name) return;
  var list = getPantry();
  if (!list.length) return;
  if (item.done) {
    var p = pantryLookup(item.name, list);
    if (!p || p.status === "in") return;
    _pantryTickUndo[item.id] = { pid: p.id, status: p.status, statusAt: p.statusAt, at: Date.now() };
    p.status = "in"; p.updated = p.statusAt = _pantryTickUndo[item.id].at;
    savePantry(list);
    toast("&#x1F96B; " + p.name + " back in stock");
    return;
  }
  var u = _pantryTickUndo[item.id];
  delete _pantryTickUndo[item.id];
  if (!u) return;
  var q = list.filter(function(x){ return x.id === u.pid; })[0];
  // Changed since (by hand or by the other phone): leave it.
  if (!q || q.status !== "in" || q.statusAt !== u.at) return;
  q.status = u.status; q.statusAt = u.statusAt; q.updated = Date.now();
  savePantry(list);
}

// Grocery items ticked off AFTER their pantry item went Low/Out — the
// restock candidates the banner offers. One entry per pantry item.
function pantryRestockCandidates() {
  var pantry = getPantry();
  if (!pantry.some(function(p){ return p.status !== "in"; })) return [];
  var out = [], seen = {};
  loadListData("grocery").items.forEach(function(it){
    if (!it || !it.done || !it.name) return;
    // Match against the WHOLE pantry first, then keep it only if Low/Out —
    // matching against Low/Out alone let a weaker ending match ("Plant
    // milk") win over an exact In-stock one ("Milk"). Codex on #318.
    var p = pantryLookup(it.name, pantry);
    if (!p || p.status === "in" || seen[p.id]) return;
    // statusAt, not updated: a note/location edit must not hide the offer.
    if ((it.updated || 0) <= pantryStatusAt(p)) return;
    seen[p.id] = true;
    out.push({ pantry: p, grocery: it.name });
  });
  return out;
}

// The starter list — the household's own cupboards, from the Hearth Pantry
// handover photos (19/12/2026). Offered once, from the empty state only.
// Calpol is deliberately left out (it belongs to Baby › Medicine).
var PANTRY_STARTER = [
  ["freezer", "Crinkle cut fries"], ["freezer", "Frozen bread"],
  ["fridge", "Mascarpone"], ["fridge", "Little gem lettuce"], ["fridge", "Fage Greek yogurt"],
  ["fridge", "Greek yogurt"], ["fridge", "Dairygold"], ["fridge", "Kids' yogurts"],
  ["fridge", "Strawberries"], ["fridge", "Courgettes"], ["fridge", "Leeks"],
  ["fridge", "Free-range eggs"], ["fridge", "Foll\u00e1in relish"], ["fridge", "Mayonnaise"],
  ["fridge", "Plant milk", "Vegan"], ["fridge", "Berry cordial"], ["fridge", "Ketchup"],
  ["fridge", "Tomato puree"],
  ["cupboard", "Kelkin lasagne sheets", "Gluten-free"], ["cupboard", "Rummo stelline", "Gluten-free"],
  ["cupboard", "Felicia pasta", "Gluten-free"], ["cupboard", "Zucchette pasta"],
  ["cupboard", "Carnaroli rice"], ["cupboard", "Red lentils"], ["cupboard", "Mung beans"],
  ["cupboard", "Ben's Original rice"], ["cupboard", "Ben's Original rice pouches"],
  ["cupboard", "Corn kernels"], ["cupboard", "BFree wraps", "Gluten-free"], ["cupboard", "Baguette"],
  ["cupboard", "Sourdough"], ["cupboard", "Chickpeas"],
  ["cupboard", "Doves Farm baking powder", "Gluten-free"], ["cupboard", "Doves Farm xanthan gum"],
  ["cupboard", "Bicarbonate of soda"], ["cupboard", "Cornflour"], ["cupboard", "Arpis cornmeal"],
  ["cupboard", "Odlums flour"], ["cupboard", "Soda bread mix"], ["cupboard", "Coconut oil"],
  ["cupboard", "Foll\u00e1in jam"], ["cupboard", "Desiccated coconut"], ["cupboard", "Cereal"],
  ["cupboard", "Lindt dark chocolate"], ["cupboard", "Cacao"], ["cupboard", "Fulfil bar"],
  ["cupboard", "Tassimo pods"], ["cupboard", "Tassimo L'OR espresso pods"],
  ["cupboard", "Parchment paper"], ["cupboard", "Cling film"], ["cupboard", "Tin foil"],
  ["cupboard", "Prune juice"], ["cupboard", "Apple juice cartons"], ["cupboard", "Chopped tomatoes"],
  ["cupboard", "Cannellini beans"], ["cupboard", "Butter beans"], ["cupboard", "Tinned chickpeas"],
  ["cupboard", "Sweetcorn"],
  ["cupboard", "Fine sea salt"], ["cupboard", "Himalayan pink salt"], ["cupboard", "LoSalt"],
  ["cupboard", "Benesalt"], ["cupboard", "Vanilla essence"], ["cupboard", "Almond essence"],
  ["cupboard", "Drinking chocolate"], ["cupboard", "Nesquik"], ["cupboard", "Brown sugar sticks"],
  ["countertop", "Cherry tomatoes"], ["countertop", "Pumpkin seeds"], ["countertop", "Chia seeds"],
  ["countertop", "Flax seeds"], ["countertop", "Linwoods Fibre Boost"], ["countertop", "Pancake mix"],
  ["countertop", "Olive oil"], ["countertop", "Baden wine"], ["countertop", "Maple syrup"],
  ["countertop", "Agave syrup"], ["countertop", "Honey"], ["countertop", "Hazelnut spread"],
  ["countertop", "Cider vinegar"], ["countertop", "Cumin"], ["countertop", "Chilli powder"],
  ["countertop", "Garlic granules"], ["countertop", "Black pepper"], ["countertop", "Red pepper", "Spice"],
  ["countertop", "Paprika"], ["countertop", "Dill"], ["countertop", "Bay leaves"],
  ["utility", "Pampers size 3"], ["utility", "Fairy Miracle pods"], ["utility", "Stain removal pods"],
  ["utility", "Surface spray"]
];
// Adds only names not already in the pantry, so a second tap is harmless.
function pantryAddStarter() {
  var p = getPantry(), have = {};
  p.forEach(function(x){ have[groceryNameKey(x.name)] = true; });
  var id = pantryNextId(p), now = Date.now(), n = 0;
  PANTRY_STARTER.forEach(function(s){
    if (have[groceryNameKey(s[1])]) return;
    p.push({ id: id++, name: s[1], location: s[0], status: "in", note: s[2] || "", addedBy: hearthUser, added: now, updated: now, statusAt: now });
    n++;
  });
  savePantry(p);
  return n;
}

// ── The view ──────────────────────────────────────────────────────────────
var _pantryFilter = "all";    // "all" | "need" | a location key
var _pantryEdit = null;       // null | "new" | an item id — the inline editor
var _pantryRestock = null;    // null | { pick: {pantryId:true} } — the restock review

function pantryBtn(id, label, primary) {
  return "<button id='" + id + "' style='padding:8px 13px;border:" + (primary ? "none" : "1.5px solid #D8C0A0") +
    ";background:" + (primary ? "#B5651D" : "#fff") + ";color:" + (primary ? "#fff" : "#8A5A1A") +
    ";border-radius:10px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer'>" + label + "</button>";
}

function renderPantry() {
  var el = document.getElementById("recipesContent");
  var all = getPantry();
  _recipeEditing = _pantryEdit != null || _pantryRestock != null;
  var html = "<button id='pntBack' style='border:none;background:none;color:#B5651D;font-size:14px;font-weight:700;cursor:pointer;padding:0 0 12px'>&larr; Recipes</button>" +
    "<div style='font-family:Georgia,serif;font-size:22px;font-weight:600;color:#2A2010;margin-bottom:2px'>&#x1F96B; Pantry</div>";

  if (!all.length && _pantryEdit == null) {
    html += "<div style='text-align:center;color:#8A7A5A;padding:26px 14px'>" +
      "<div style='font-size:14px;line-height:1.5;margin-bottom:14px'>Keep track of what&rsquo;s in the house. Recipes then know what you have, and Low or Out items go on the grocery list in one tap.</div>" +
      pantryBtn("pntStarter", "Add the starter list (" + PANTRY_STARTER.length + " items)", true) +
      "<div style='height:8px'></div>" + pantryBtn("pntAdd", "+ Add an item", false) +
    "</div>";
    el.innerHTML = html;
    wirePantry(el);
    return;
  }

  var need = all.filter(function(p){ return p.status !== "in"; });
  html += "<div style='font-size:13px;color:#9A7A4A;font-weight:600;margin-bottom:12px'>" + all.length + " item" + (all.length !== 1 ? "s" : "") +
    (need.length ? " &middot; " + need.length + " low or out" : "") + "</div>";

  // Restock banner / review (asked first, never automatic).
  var cands = pantryRestockCandidates();
  if (_pantryRestock && cands.length) {
    html += "<div style='background:#EEF5EC;border:1px solid #C8DCC4;border-radius:12px;padding:11px 13px;margin-bottom:12px'>" +
      "<div style='font-size:13px;color:#2D5A2D;font-weight:700;margin-bottom:6px'>Mark these back in stock?</div>";
    cands.forEach(function(c){
      var on = !!_pantryRestock.pick[c.pantry.id];
      html += "<label class='pnt-rs' data-pid='" + esc(c.pantry.id) + "' style='display:flex;align-items:center;gap:10px;min-height:40px;cursor:pointer'>" +
        "<input type='checkbox'" + (on ? " checked" : "") + " style='width:20px;height:20px'>" +
        "<span style='font-size:14px;color:#2A2010'>" + esc(c.pantry.name) +
        (groceryNameKey(c.grocery) !== groceryNameKey(c.pantry.name) ? " <span style='font-size:12px;color:#7A8A6A'>(ticked as &ldquo;" + esc(c.grocery) + "&rdquo;)</span>" : "") +
        "</span></label>";
    });
    html += "<div style='display:flex;gap:8px;margin-top:8px'>" + pantryBtn("pntRsApply", "Mark in stock", true) + pantryBtn("pntRsCancel", "Not now", false) + "</div></div>";
  } else if (cands.length) {
    _pantryRestock = null;
    html += "<div style='display:flex;align-items:center;gap:10px;background:#EEF5EC;border:1px solid #C8DCC4;border-radius:12px;padding:11px 13px;margin-bottom:12px'>" +
      "<div style='flex:1;font-size:13px;color:#2D5A2D;line-height:1.45'><b>" + cands.length + " thing" + (cands.length !== 1 ? "s" : "") +
      "</b> ticked off the grocery list " + (cands.length !== 1 ? "match" : "matches") + " Low or Out items here.</div>" +
      pantryBtn("pntRsOpen", "Review", false) + "</div>";
  } else {
    _pantryRestock = null;
  }
  _recipeEditing = _pantryEdit != null || _pantryRestock != null;

  html += "<div style='display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px'>" + pantryBtn("pntAdd", "+ Add", true) +
    (need.length ? pantryBtn("pntNeedToList", "&#x1F6D2; Add low &amp; out to list (" + need.length + ")", false) : "") + "</div>";

  if (_pantryEdit != null) html += pantryEditorHTML(_pantryEdit === "new" ? null : all.filter(function(p){ return p.id === _pantryEdit; })[0]);

  // Filter chips: All · Low & out · each location in use.
  var used = {};
  all.forEach(function(p){ used[p.location] = true; });
  if (_pantryFilter !== "all" && _pantryFilter !== "need" && !used[_pantryFilter]) _pantryFilter = "all";
  if (_pantryFilter === "need" && !need.length) _pantryFilter = "all";
  function chip(key, label) {
    var on = _pantryFilter === key;
    return "<button class='pnt-filter' data-key='" + key + "' style='border:1.5px solid " + (on ? "#B5651D" : "#E0D0B8") + ";background:" + (on ? "#B5651D" : "#fff") +
      ";color:" + (on ? "#fff" : "#7A5A30") + ";border-radius:14px;padding:5px 12px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer'>" + label + "</button>";
  }
  html += "<div style='display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px'>" + chip("all", "All") +
    (need.length ? chip("need", "Low &amp; out") : "");
  PANTRY_LOCATIONS.forEach(function(L){ if (used[L.key]) html += chip(L.key, L.ico + " " + L.label); });
  html += "</div>";

  var shown = all.filter(function(p){
    if (_pantryFilter === "all") return true;
    if (_pantryFilter === "need") return p.status !== "in";
    return p.location === _pantryFilter;
  }).sort(function(a, b){ return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; });
  PANTRY_LOCATIONS.forEach(function(L){
    var rows = shown.filter(function(p){ return p.location === L.key; });
    if (!rows.length) return;
    html += "<div style='font-size:12px;font-weight:700;color:#9A7A4A;text-transform:uppercase;letter-spacing:.5px;margin:10px 2px 6px'>" + L.ico + " " + L.label + "</div>";
    rows.forEach(function(p){
      var s = pantryStatusMeta(p.status);
      html += "<div style='display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #ECE0CC;border-radius:10px;padding:6px 8px 6px 12px;margin-bottom:6px'>" +
        "<div class='pnt-open' data-pid='" + esc(p.id) + "' style='flex:1;min-width:0;cursor:pointer;padding:6px 0'>" +
          "<div style='font-size:15px;color:#2A2010;font-weight:600'>" + esc(p.name) + "</div>" +
          (p.note ? "<div style='font-size:12px;color:#9A8A6A'>" + esc(p.note) + "</div>" : "") +
        "</div>" +
        "<button class='pnt-status' data-pid='" + esc(p.id) + "' aria-label='Status: " + s.label + ". Tap to change.' style='flex:none;min-width:78px;min-height:36px;border:none;border-radius:18px;background:" + s.bg + ";color:" + s.color + ";font-family:inherit;font-size:13px;font-weight:700;cursor:pointer'>" + s.label + "</button>" +
      "</div>";
    });
  });

  // What can I cook — recipes mostly covered by what's in stock.
  var cook = getRecipeBook().map(function(r){ return { r: r, c: pantryRecipeCoverage(r, all) }; })
    .filter(function(x){ return x.c.total && x.c.have / x.c.total >= 0.6; })
    .sort(function(a, b){ return (b.c.have / b.c.total) - (a.c.have / a.c.total) || b.c.total - a.c.total; })
    .slice(0, 8);
  if (cook.length) {
    html += "<div style='font-size:12px;font-weight:700;color:#9A7A4A;text-transform:uppercase;letter-spacing:.5px;margin:18px 2px 6px'>What can I cook?</div>";
    cook.forEach(function(x){
      html += "<div class='pnt-cook' data-rid='" + esc(x.r.id) + "' style='background:#fff;border:1px solid #ECE0CC;border-radius:10px;padding:10px 12px;margin-bottom:6px;cursor:pointer'>" +
        "<div style='font-size:15px;color:#2A2010;font-weight:600'>" + esc(x.r.name) + "</div>" +
        "<div style='font-size:12px;color:#6A7A5A'>Have " + x.c.have + " of " + x.c.total +
        (x.c.missing.length ? " &middot; need " + esc(x.c.missing.slice(0, 4).join(", ")) + (x.c.missing.length > 4 ? "&hellip;" : "") : "") + "</div></div>";
    });
  }
  el.innerHTML = html;
  wirePantry(el);
}

function pantryEditorHTML(p) {
  var isNew = !p;
  p = p || { name:"", location: (_pantryFilter !== "all" && _pantryFilter !== "need") ? _pantryFilter : "cupboard", status:"in", note:"" };
  var sel = "border:1.5px solid #E0D0B8;border-radius:8px;padding:9px 10px;font-family:inherit;font-size:15px;background:#fff;color:#2A2010;box-sizing:border-box";
  var locOpts = PANTRY_LOCATIONS.map(function(L){ return "<option value='" + L.key + "'" + (L.key === p.location ? " selected" : "") + ">" + L.label + "</option>"; }).join("");
  var stOpts = PANTRY_STATUSES.map(function(S){ return "<option value='" + S.key + "'" + (S.key === p.status ? " selected" : "") + ">" + S.label + "</option>"; }).join("");
  return "<div style='background:#FBF5EC;border:1px solid #ECE0CC;border-radius:12px;padding:12px;margin-bottom:14px'>" +
    "<div style='font-size:14px;font-weight:700;color:#8A5A1A;margin-bottom:8px'>" + (isNew ? "Add to the pantry" : "Edit item") + "</div>" +
    "<input id='pntName' type='text' placeholder='Name, e.g. Red lentils' value='" + esc(p.name) + "' style='" + sel + ";width:100%;margin-bottom:8px'>" +
    "<div style='display:flex;gap:8px;margin-bottom:8px'>" +
      "<select id='pntLoc' aria-label='Where it lives' style='" + sel + ";flex:1'>" + locOpts + "</select>" +
      "<select id='pntSt' aria-label='Status' style='" + sel + ";flex:1'>" + stOpts + "</select>" +
    "</div>" +
    "<input id='pntNote' type='text' placeholder='Note (optional), e.g. Gluten-free' value='" + esc(p.note) + "' style='" + sel + ";width:100%;margin-bottom:10px'>" +
    "<div style='display:flex;gap:8px'>" + pantryBtn("pntSave", "Save", true) + pantryBtn("pntCancel", "Cancel", false) +
      (isNew ? "" : "<span style='flex:1'></span>" + pantryBtn("pntDel", "Delete", false)) + "</div>" +
  "</div>";
}

function pantrySaveEditor() {
  var name = (document.getElementById("pntName").value || "").trim();
  if (!name) { toast("Give it a name"); return; }
  var list = getPantry(), now = Date.now();
  var rec = {
    name: name,
    location: pantryLocMeta(document.getElementById("pntLoc").value).key,
    status: pantryStatusMeta(document.getElementById("pntSt").value).key,
    note: (document.getElementById("pntNote").value || "").trim()
  };
  if (_pantryEdit === "new") {
    rec.id = pantryNextId(list); rec.addedBy = hearthUser; rec.added = now; rec.updated = now; rec.statusAt = now;
    list.push(rec);
  } else {
    var cur = list.filter(function(p){ return p.id === _pantryEdit; })[0];
    if (!cur) { _pantryEdit = null; renderPantry(); return; }
    if (cur.status !== rec.status) cur.statusAt = now;
    Object.keys(rec).forEach(function(k){ cur[k] = rec[k]; });
    cur.updated = now;
  }
  savePantry(list);
  _pantryEdit = null;
  renderPantry();
}

function pantryCycleStatus(id) {
  var list = getPantry();
  var p = list.filter(function(x){ return x.id === id; })[0];
  if (!p) return;
  p.status = p.status === "in" ? "low" : p.status === "low" ? "out" : "in";
  p.updated = p.statusAt = Date.now();
  savePantry(list);
  renderPantry();
}

function pantryApplyRestock() {
  if (!_pantryRestock) return;
  var pick = _pantryRestock.pick, list = getPantry(), now = Date.now(), n = 0;
  list.forEach(function(p){ if (pick[p.id] && p.status !== "in") { p.status = "in"; p.updated = now; p.statusAt = now; n++; } });
  _pantryRestock = null;
  if (n) savePantry(list);
  toast(n ? "&#x1F96B; " + n + " back in stock" : "Nothing changed");
  renderPantry();
}

function wirePantry(el) {
  function on(id, fn) { var b = document.getElementById(id); if (b) b.addEventListener("click", fn); }
  on("pntBack", function(){ _pantryEdit = null; _pantryRestock = null; _recipeEditing = false; _recipeView = "list"; renderRecipes(); window.scrollTo(0, _recipeScrollPos || 0); });
  on("pntStarter", function(){ var n = pantryAddStarter(); toast("&#x1F96B; Added " + n + " items"); renderPantry(); });
  on("pntAdd", function(){ _pantryEdit = "new"; renderPantry(); var n = document.getElementById("pntName"); if (n) n.focus(); });
  on("pntNeedToList", pantryAddNeedsToGroceries);
  on("pntSave", pantrySaveEditor);
  on("pntCancel", function(){ _pantryEdit = null; renderPantry(); });
  on("pntDel", function(){
    var id = _pantryEdit;
    var p = getPantry().filter(function(x){ return x.id === id; })[0];
    if (!p) { _pantryEdit = null; renderPantry(); return; }
    confirmDialog("Delete &ldquo;" + esc(p.name) + "&rdquo; from the pantry?", function(){
      addTomb("pantry", id);
      savePantry(getPantry().filter(function(x){ return x.id !== id; }));
      _pantryEdit = null;
      renderPantry();
    }, function(){});
  });
  on("pntRsOpen", function(){
    var pick = {};
    pantryRestockCandidates().forEach(function(c){ pick[c.pantry.id] = true; });
    _pantryRestock = { pick: pick };
    renderPantry();
  });
  on("pntRsApply", pantryApplyRestock);
  on("pntRsCancel", function(){ _pantryRestock = null; renderPantry(); });
  el.querySelectorAll(".pnt-rs").forEach(function(l){
    var c = l.querySelector("input");
    if (c) c.addEventListener("change", function(){ if (_pantryRestock) _pantryRestock.pick[+l.getAttribute("data-pid")] = c.checked; });
  });
  el.querySelectorAll(".pnt-filter").forEach(function(b){
    b.addEventListener("click", function(){ _pantryFilter = b.getAttribute("data-key"); renderPantry(); });
  });
  el.querySelectorAll(".pnt-status").forEach(function(b){
    b.addEventListener("click", function(){ pantryCycleStatus(+b.getAttribute("data-pid")); });
  });
  el.querySelectorAll(".pnt-open").forEach(function(b){
    b.addEventListener("click", function(){ _pantryEdit = +b.getAttribute("data-pid"); renderPantry(); window.scrollTo(0, 0); });
  });
  el.querySelectorAll(".pnt-cook").forEach(function(b){
    b.addEventListener("click", function(){
      var id = +b.getAttribute("data-rid");
      var r = getRecipeBook().find(function(x){ return x && x.id === id; });
      if (!r) return;
      _recipeOpenId = id;
      _recipeServings = r.servings || 1;
      resetRecipeTicks(id);
      _recipeEditing = false;
      _recipeView = "detail";
      renderRecipeDetail();
      window.scrollTo(0, 0);
    });
  });
}

// ============================================================
// TRACK → ENERGY (v536) — weekly heat pump energy log.
// One shared household store, `fl4_energy`: one record per week, copied by
// hand from the Samsung controller (⚙ → Energy → weekly Consumption and
// Generation). Hearth works out kWh/day, COP (generated ÷ used) and cost.
// Sync contract is the Golf/Health one: whole-record newest-wins by
// `updated`, `fl4_tomb_energy` for deletions, both channels.
// The unit rate rides ON each record (a snapshot, like a golf round's pars)
// and the form pre-fills it from the newest record that has one, so a rate
// change never rewrites what past weeks cost.
// A cleared optional field stores "" — never a dropped key (the v296 rule).
// ============================================================
var _energyEditId = null;

function energyNum(v) {
  if (v === "" || v == null) return "";
  var n = parseFloat(String(v).replace(",", "."));
  return isFinite(n) ? n : "";
}
function energyNormalise(r) {
  r = r || {};
  r.week = typeof r.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.week) ? r.week : "";
  var d = parseInt(r.days, 10);
  r.days = d >= 1 && d <= 7 ? d : 7;
  r.usage = energyNum(r.usage);
  r.gen = energyNum(r.gen);
  r.outdoor = energyNum(r.outdoor);
  r.rate = energyNum(r.rate);
  r.note = typeof r.note === "string" ? r.note : "";
  return r;
}
function getEnergy() {
  var e = storeGet("fl4_energy");
  if (!Array.isArray(e)) return [];
  return e.filter(function(x){ return x && typeof x === "object" && x.id != null; }).map(energyNormalise);
}
function saveEnergy(e) {
  storeSet("fl4_energy", e);
  pushPersonal();
  if (typeof isHouseholdSet === "function" && isHouseholdSet()) pushHousehold();
}
// Newest week first.
function energyWeeks() {
  return getEnergy().sort(function(a, b){ return a.week < b.week ? 1 : a.week > b.week ? -1 : 0; });
}

// Whole-record newest-wins + tombstones — the mergeGolfData contract.
function mergeEnergyData(localE, incomingE, tombs) {
  tombs = tombs || {};
  var push = false;
  var incById = {};
  (incomingE || []).forEach(function(r){ if (r && r.id != null) incById[r.id] = r; });
  var localIds = {};
  var merged = (localE || []).filter(function(r){ return r && r.id != null; }).map(function(r){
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
  var fresh = (incomingE || []).filter(function(r){ return r && r.id != null && !localIds[r.id]; });
  var full = fresh.concat(merged);
  var pre = full.length;
  full = full.filter(function(r){ return !(tombs[r.id] && tombs[r.id] >= (r.updated||0)); });
  if (full.length < pre) push = true;
  return { energy: full, push: push };
}

// ── Derived figures ─────────────────────────────────────────────────────
function energyPerDay(r) { return r.usage === "" ? null : r.usage / (r.days || 7); }
function energyCop(r) { return (r.usage === "" || r.gen === "" || !(r.usage > 0)) ? null : r.gen / r.usage; }
function energyCost(r) { return (r.usage === "" || r.rate === "") ? null : r.usage * r.rate / 100; }
function energyLatestRate() {
  var w = energyWeeks();
  for (var i = 0; i < w.length; i++) if (w[i].rate !== "") return w[i].rate;
  return "";
}

// ── Dates ───────────────────────────────────────────────────────────────
function energyYmd(d) {
  return d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1) + "-" + (d.getDate() < 10 ? "0" : "") + d.getDate();
}
function energyMonday(d) {
  var m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}
// Default week: the last complete Monday–Sunday week; on a Sunday, this week.
function energyDefaultWeek() {
  var now = new Date(), m = energyMonday(now);
  if (now.getDay() !== 0) m.setDate(m.getDate() - 7);
  return energyYmd(m);
}
// Days of that week that have happened, today included (7 for a past week).
function energyDaysSoFar(week) {
  var p = String(week).split("-");
  if (p.length !== 3) return 7;
  var start = new Date(+p[0], +p[1] - 1, +p[2]), now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var n = Math.round((today - start) / 86400000) + 1;
  return n >= 1 && n <= 7 ? n : 7;
}
function energyWeekLabel(week) {
  var p = String(week).split("-");
  if (p.length !== 3) return "Undated week";
  var s = new Date(+p[0], +p[1] - 1, +p[2]), e = new Date(s); e.setDate(e.getDate() + 6);
  var fmt = function(d){ return d.toLocaleDateString("en-IE", { day:"numeric", month:"short" }); };
  return fmt(s) + " – " + fmt(e) + " " + e.getFullYear();
}
function energyFix(n, dp) { return (Math.round(n * Math.pow(10, dp)) / Math.pow(10, dp)).toFixed(dp); }

// ── Form ────────────────────────────────────────────────────────────────
function energyEl(id) { return document.getElementById(id); }
function energyDraftOpen() {
  if (_energyEditId != null) return true;
  return ["enUsage", "enGen", "enOutdoor", "enNote"].some(function(id){ var el = energyEl(id); return !!(el && el.value.trim()); });
}
function energyResetForm() {
  _energyEditId = null;
  var wk = energyDefaultWeek();
  energyEl("enWeek").value = wk;
  energyEl("enDays").value = energyDaysSoFar(wk);
  ["enUsage", "enGen", "enOutdoor", "enNote"].forEach(function(id){ energyEl(id).value = ""; });
  energyEl("enRate").value = energyLatestRate();
  energyEl("enSaveBtn").textContent = "Save week";
  energyEl("enCancelBtn").style.display = "none";
}
function energyLoadForm(r) {
  _energyEditId = r.id;
  energyEl("enWeek").value = r.week;
  energyEl("enDays").value = r.days;
  energyEl("enUsage").value = r.usage;
  energyEl("enGen").value = r.gen;
  energyEl("enOutdoor").value = r.outdoor;
  energyEl("enRate").value = r.rate;
  energyEl("enNote").value = r.note;
  energyEl("enSaveBtn").textContent = "Update week";
  energyEl("enCancelBtn").style.display = "";
  var card = energyEl("enFormCard");
  if (card && card.scrollIntoView) card.scrollIntoView({ behavior:"smooth", block:"start" });
}
function energySaveForm() {
  var week = energyEl("enWeek").value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) { toast("Pick the week's start date"); return; }
  var usage = energyNum(energyEl("enUsage").value);
  if (usage === "" || usage < 0) { toast("Enter the week's usage in kWh"); return; }
  var gen = energyNum(energyEl("enGen").value), rate = energyNum(energyEl("enRate").value);
  if ((gen !== "" && gen < 0) || (rate !== "" && rate < 0)) { toast("Numbers can't be negative"); return; }
  var days = parseInt(energyEl("enDays").value, 10);
  if (!(days >= 1 && days <= 7)) days = 7;
  var all = getEnergy(), now = Date.now();
  // One record per week: saving a week that's already logged updates it, so
  // re-entering a part-week later in the week never makes a duplicate.
  var idx = -1;
  for (var i = 0; i < all.length; i++) {
    if ((_energyEditId != null && all[i].id === _energyEditId) || (_energyEditId == null && all[i].week === week)) { idx = i; break; }
  }
  var rec = idx >= 0 ? all[idx] : { id: now, added: now };
  rec.week = week; rec.days = days; rec.usage = usage; rec.gen = gen;
  rec.outdoor = energyNum(energyEl("enOutdoor").value); rec.rate = rate;
  rec.note = energyEl("enNote").value.trim(); rec.updated = now;
  if (idx >= 0) all[idx] = rec; else all.push(rec);
  saveEnergy(all);
  toast(idx >= 0 ? "Week updated" : "Week saved");
  energyResetForm();
  renderEnergyView();
}
energyEl("enSaveBtn").addEventListener("click", energySaveForm);
energyEl("enCancelBtn").addEventListener("click", function(){ energyResetForm(); renderEnergyView(); });
energyEl("enWeek").addEventListener("change", function(){ energyEl("enDays").value = energyDaysSoFar(this.value); });

// ── View ────────────────────────────────────────────────────────────────
function energyChartSvg(weeks) {
  var pts = weeks.filter(function(r){ return energyPerDay(r) != null; }).slice(0, 12).reverse();
  if (pts.length < 2) return "";
  var W = 320, H = 150, L = 30, R = 8, T = 12, B = 26;
  var vals = pts.map(energyPerDay), max = Math.max.apply(null, vals);
  var top = Math.max(1, Math.ceil(max / 2) * 2);
  var bw = (W - L - R) / pts.length;
  var svg = "<svg viewBox='0 0 " + W + " " + H + "' style='width:100%;height:auto;display:block' role='img' aria-label='kWh per day by week'>";
  [0, 0.5, 1].forEach(function(f){
    var y = T + (H - T - B) * (1 - f);
    svg += "<line x1='" + L + "' x2='" + (W - R) + "' y1='" + y + "' y2='" + y + "' stroke='#EADBC4' stroke-width='1'/>" +
      "<text x='" + (L - 4) + "' y='" + (y + 3) + "' font-size='9' text-anchor='end' fill='#8A6A40'>" + energyFix(top * f, top * f % 1 ? 1 : 0) + "</text>";
  });
  pts.forEach(function(r, i){
    var v = energyPerDay(r), h = (H - T - B) * v / top;
    var x = L + i * bw + bw * 0.18, w = bw * 0.64, y = H - B - h;
    var p = r.week.split("-");
    svg += "<rect x='" + x.toFixed(1) + "' y='" + y.toFixed(1) + "' width='" + w.toFixed(1) + "' height='" + Math.max(h, 0.5).toFixed(1) + "' rx='2' fill='#A05A10'/>" +
      "<text x='" + (x + w / 2).toFixed(1) + "' y='" + (H - B + 12) + "' font-size='9' text-anchor='middle' fill='#8A6A40'>" + (+p[2]) + "/" + (+p[1]) + "</text>";
  });
  return svg + "</svg>";
}

function renderEnergyView() {
  var wkEl = energyEl("enWeek");
  if (wkEl && !wkEl._initialised) { wkEl._initialised = true; energyResetForm(); }
  var weeks = energyWeeks();
  var sum = energyEl("enSummary"), list = energyEl("enList");
  if (!weeks.length) {
    sum.innerHTML = "";
    list.innerHTML = "<div style='text-align:center;padding:30px 24px;color:#B87A40'>" +
      "<div style='font-size:36px;margin-bottom:8px'>&#x26A1;</div>" +
      "<div style='font-size:14px'>Log your first week above<br><span style='opacity:.6'>kWh per day, COP and cost appear here</span></div></div>";
    return;
  }
  var latest = weeks[0], pd = energyPerDay(latest), cop = energyCop(latest), cost = energyCost(latest);
  var stat = function(val, lbl){
    return "<div style='flex:1;text-align:center'><div style='font-size:20px;font-weight:800;color:#A05A10'>" + val + "</div>" +
      "<div style='font-size:11px;color:#8A6A40'>" + lbl + "</div></div>";
  };
  var chart = energyChartSvg(weeks);
  sum.innerHTML = "<div style='background:#fff;margin:0 12px 12px;border-radius:12px;padding:12px;box-shadow:0 1px 3px rgba(0,0,0,.07)'>" +
    "<div style='font-size:11px;font-weight:700;color:#8A6A40;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px'>Latest &middot; " + esc(energyWeekLabel(latest.week)) + "</div>" +
    "<div style='display:flex;gap:6px'>" +
      stat(pd == null ? "&ndash;" : energyFix(pd, 1), "kWh / day") +
      stat(cop == null ? "&ndash;" : energyFix(cop, 2), "COP") +
      stat(cost == null ? "&ndash;" : "&euro;" + energyFix(cost / (latest.days || 7), 2), "per day") +
    "</div>" +
    (chart ? "<div style='font-size:11px;font-weight:700;color:#8A6A40;text-transform:uppercase;letter-spacing:.5px;margin:14px 0 4px'>kWh per day, by week</div>" + chart : "") +
    "</div>";
  var html = "";
  weeks.forEach(function(r){
    var bits = [];
    if (r.usage !== "") bits.push(energyFix(r.usage, 1) + " kWh");
    var d = energyPerDay(r); if (d != null) bits.push(energyFix(d, 1) + "/day");
    var c = energyCop(r); if (c != null) bits.push("COP " + energyFix(c, 2));
    var k = energyCost(r); if (k != null) bits.push("&euro;" + energyFix(k, 2));
    var sub = [];
    if (r.days !== 7) sub.push(r.days + " day" + (r.days === 1 ? "" : "s") + " so far");
    if (r.gen !== "") sub.push(energyFix(r.gen, 1) + " kWh heat");
    if (r.outdoor !== "") sub.push(esc(String(r.outdoor)) + "&deg;C outside");
    if (r.rate !== "") sub.push(esc(String(r.rate)) + "c/kWh");
    html += "<div style='display:flex;align-items:flex-start;gap:10px;padding:10px 14px;background:#fff;margin:0 12px 6px;border-radius:10px;box-shadow:0 1px 3px rgba(0,0,0,.07)'>" +
      "<div class='en-edit' data-enid='" + esc(r.id) + "' style='flex:1;cursor:pointer;touch-action:manipulation'>" +
        "<div style='font-size:12px;font-weight:700;color:#B87A40'>" + esc(energyWeekLabel(r.week)) + "</div>" +
        "<div style='font-size:14px;color:#2A2010'>" + bits.join(" &middot; ") + "</div>" +
        (sub.length ? "<div style='font-size:12px;color:#8A6A40'>" + sub.join(" &middot; ") + "</div>" : "") +
        (r.note ? "<div style='font-size:12px;color:#7A5A30;font-style:italic'>" + esc(r.note) + "</div>" : "") +
      "</div>" +
      "<button data-enid='" + esc(r.id) + "' class='en-del' aria-label='Delete week' style='border:none;background:none;color:#C06060;font-size:13px;cursor:pointer;touch-action:manipulation;opacity:.45;padding:4px'>&#x2715;</button>" +
    "</div>";
  });
  list.innerHTML = "<div style='font-size:11px;font-weight:700;color:#8A6A40;text-transform:uppercase;letter-spacing:.5px;padding:6px 14px 4px'>Weeks &middot; tap to edit</div>" + html;
  list.querySelectorAll(".en-edit").forEach(function(el){
    el.addEventListener("click", function(){
      var id = +el.dataset.enid, r = getEnergy().filter(function(x){ return x.id === id; })[0];
      if (r) energyLoadForm(r);
    });
  });
  list.querySelectorAll(".en-del").forEach(function(btn){
    btn.addEventListener("click", function(){
      var id = +btn.dataset.enid, r = getEnergy().filter(function(x){ return x.id === id; })[0];
      if (!r) return;
      confirmDialog("Delete the week of " + esc(energyWeekLabel(r.week)) + "?", function(){
        addTomb("energy", id);
        saveEnergy(getEnergy().filter(function(x){ return x.id !== id; }));
        if (_energyEditId === id) energyResetForm();
        renderEnergyView();
      });
    });
  });
}

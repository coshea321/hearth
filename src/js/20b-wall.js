// ============================================================
// ALWAYS-ON WALL SCREEN (v528)
// ============================================================
// An optional, stripped-down screen for the kitchen phone that sits on all
// day: a big clock, the calendar card, and the Grocery + To-do lists.
// Confirmed with Cathal 21/11/2026:
//  - switched on per phone (Settings), saved on THIS phone only
//    (hearthWallMode, never synced, not in backups) — no other phone changes;
//  - the lists are TICK-OFF ONLY: adding/editing stays in the full app.
//    A ticked item stays on the wall struck through for WALL_RECENT_MS, so a
//    mis-tap at the fridge can be undone with a second tap;
//  - "Full app" leaves it; it comes back by itself after WALL_IDLE_MS with
//    no touch, but only when nothing could be lost (wallIdleBlocker).
// It is an overlay on top of Home, not a new section: Home keeps running
// underneath, so the Home clock tick keeps the calendar fetched (hcalPaint
// paints #wallCalendar too) and the v524 auto-update still sees "on Home".
// Ticks go through toggleItem itself (wallToggle) so repeat tasks, Track
// auto-log, history and sync all behave exactly as a tick in Lists — do NOT
// re-implement the tick here.
// v532 adds a TV layout (Fire TV / any television), confirmed with Cathal
// 28/11/2026: the SAME wall, laid out in three columns with bigger text, plus
// the weather and the watchlist (shown read-only), and driven by a remote —
// the arrow keys move between items (tvNav) and OK ticks exactly like a tap.
// The key holds "1" (phone layout, the v528 value — unchanged), "tv" (TV
// layout) or "0" (switched off inside the Hearth TV app, so it does not turn
// itself back on there). Absent = off, as before.
var WALL_KEY = "hearthWallMode";
var WALL_LISTS = ["grocery", "todo"];
var WALL_IDLE_MS = 3 * 60 * 1000;
var WALL_RECENT_MS = 10 * 60 * 1000;
var _wallShowing = false;
var _wallBootShown = false;
var _wallTimer = null;
// Repeating To-dos ticked on the wall, id -> tick time (Codex on #305).
// toggleItem reschedules a repeat in place (done back to false, due date
// moved on), so the wall would show it unchanged and a second tap would skip
// ANOTHER occurrence. Instead it shows as done with its next due date and
// is locked for WALL_RECENT_MS. There is no wall undo for a repeat: undoing
// would mean re-implementing the reschedule backwards here (see the header).
var _wallRepeatTicked = {};
function wallRepeatLocked(it, now) {
  var t = it && _wallRepeatTicked[String(it.id)];
  return !!(t && it.repeat && !it.done && now - t < WALL_RECENT_MS);
}

function wallMode() {
  var v = null;
  try { v = localStorage.getItem(WALL_KEY); } catch (e) {}
  return v === "1" ? "phone" : v === "tv" ? "tv" : "off";
}
function wallEnabled() { return wallMode() !== "off"; }
function wallIsTv() { return wallMode() === "tv"; }
// The Hearth TV app (tv-app/, a WebView wrapper for Fire TV) adds this to its
// user agent. Nothing else about the app is different: same URL, same login.
function hearthIsTvApp() { return /\bHearthTV\//.test(navigator.userAgent || ""); }
function wallIsShowing() { return _wallShowing; }

// Why it must NOT come back on its own right now ("" = safe). The same
// checks the v524 auto-reload uses (overlay, focused field, typed text,
// quick-add, session) plus every section's own "editor open" flag, because
// returning to Home from an open editor would hide it.
function wallIdleBlocker(now) {
  if (now - _lastUserInput < WALL_IDLE_MS) return "recent input";
  var lo = document.getElementById("loginOverlay");
  if (lo && getComputedStyle(lo).display !== "none") return "signed out";
  var flags = ["_recipeEditing", "_tripEditing", "_plantEditing", "_plantImporting", "_watchEditing",
               "_applEditing", "_healthEditing", "_projEditing", "_golfEditing"];
  for (var i = 0; i < flags.length; i++) {
    if (typeof window[flags[i]] !== "undefined" && window[flags[i]]) return "editor open";
  }
  try { if (medDraftOpen() || tempDraftOpen()) return "editor open"; } catch (e) {}
  return uiBusyReason();
}

function wallShow() {
  if (!wallEnabled()) return;
  if (currentSection !== "home") switchSection("home");
  var el = document.getElementById("wallScreen");
  if (!el) return;
  _wallShowing = true;
  _wallBootShown = true;
  el.classList.toggle("wall-tv", wallIsTv());
  el.style.display = wallIsTv() ? "grid" : "block";
  el.setAttribute("aria-hidden", "false");
  document.body.classList.add("wall-on");
  tvNavSync();
  wallRender();
  try { renderHomeCalendar(); } catch (e) {}
  // A remote has no pointer: start with something focused so the first
  // press of an arrow or OK does something.
  if (wallIsTv()) tvFocusFirst(el);
}
function wallHide() {
  var el = document.getElementById("wallScreen");
  _wallShowing = false;
  if (el) { el.style.display = "none"; el.setAttribute("aria-hidden", "true"); }
  document.body.classList.remove("wall-on");
  _lastUserInput = Date.now(); // the idle wait starts from leaving it
  tvNavSync();
}
function wallSetMode(mode) {
  try {
    if (mode === "phone") localStorage.setItem(WALL_KEY, "1");
    else if (mode === "tv") localStorage.setItem(WALL_KEY, "tv");
    else if (hearthIsTvApp()) localStorage.setItem(WALL_KEY, "0");
    else localStorage.removeItem(WALL_KEY);
  } catch (e) {}
  if (wallEnabled()) {
    document.getElementById("settingsOverlay").classList.remove("open");
    if (_wallShowing) wallHide();  // re-show so the layout switches
    wallShow();
  } else {
    wallHide();
  }
}
// v528's on/off, kept for its callers and tests: on = the phone layout.
function wallSetEnabled(on) {
  try { if (on) localStorage.setItem(WALL_KEY, "1"); else localStorage.removeItem(WALL_KEY); } catch (e) {}
  tvNavSync();
  if (on) {
    document.getElementById("settingsOverlay").classList.remove("open");
    wallShow();
  } else {
    wallHide();
  }
}

function wallRenderClock() {
  var t = document.getElementById("wallTime"), d = document.getElementById("wallDate");
  if (!t || !d) return;
  var now = new Date();
  t.textContent = ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2);
  d.textContent = now.toLocaleDateString("en-IE", { weekday: "long", day: "numeric", month: "long" });
}

// Items still to do, plus ones ticked in the last few minutes (shown struck
// through, so a second tap undoes a mis-tap). Grocery is grouped in the same
// category order as the list itself.
function wallListItems(lt, now) {
  var items = (loadListData(lt).items || []).filter(function(it){
    return it && it.name && (!it.done || (it.updated && now - it.updated < WALL_RECENT_MS));
  });
  function shownDone(it) { return !!it.done || wallRepeatLocked(it, now); }
  var order = {};
  getAllCats(lt).forEach(function(c, i){ order[c.id] = i; });
  return items.map(function(it, i){ return { it: it, i: i }; }).sort(function(a, b){
    if (shownDone(a.it) !== shownDone(b.it)) return shownDone(a.it) ? 1 : -1;
    var ca = (a.it.catId in order) ? order[a.it.catId] : 999, cb = (b.it.catId in order) ? order[b.it.catId] : 999;
    return ca !== cb ? ca - cb : a.i - b.i;
  }).map(function(x){ return x.it; });
}

function wallRenderLists() {
  var box = document.getElementById("wallLists");
  if (!box) return;
  // The redraw replaces every button. On a remote the focused one is the
  // only "cursor", so remember it and put the focus back afterwards — on
  // the 15-second tick too, not only after a tick (Codex on #309).
  var fa = document.activeElement, hadFocus = !!(fa && box.contains(fa) && fa.classList.contains("wall-item"));
  var fLt = hadFocus ? fa.dataset.lt : "", fId = hadFocus ? fa.dataset.id : "";
  var now = Date.now(), html = "";
  WALL_LISTS.forEach(function(lt){
    var items = wallListItems(lt, now);
    var left = items.filter(function(it){ return !it.done && !wallRepeatLocked(it, now); }).length;
    var cats = {};
    getAllCats(lt).forEach(function(c){ cats[c.id] = c; });
    html += "<div class='wall-card wall-card-" + lt + "'><div class='wall-card-head'><span>" + LIST_TYPES[lt].name + "</span>" +
      "<span class='wall-count'>" + (left ? left + " to do" : "") + "</span></div>";
    if (!items.length) html += "<div class='wall-none'>Nothing on the list</div>";
    items.forEach(function(it){
      var c = cats[it.catId], locked = wallRepeatLocked(it, now), done = it.done || locked;
      var next = "";
      if (locked && /^\d{4}-\d{2}-\d{2}$/.test(String(it.dueDate || ""))) {
        next = "<span class='wall-next'>Done &#x2713; next due " +
          esc(new Date(it.dueDate + "T12:00:00").toLocaleDateString("en-IE", { weekday: "short", day: "numeric", month: "short" })) + "</span>";
      }
      html += "<button class='wall-item" + (done ? " wall-done" : "") + "' data-lt='" + lt + "' data-id='" + esc(String(it.id)) + "'" + (locked ? " disabled" : "") + ">" +
        "<span class='wall-box'>" + (done ? "&#x2713;" : "") + "</span>" +
        (c ? "<span class='wall-emo'>" + catEmojiSafe(c.emoji) + "</span>" : "") +
        "<span class='wall-name'>" + esc(it.name) + next + "</span></button>";
    });
    html += "</div>";
  });
  box.innerHTML = html;
  if (hadFocus) {
    var again = null, all = box.querySelectorAll(".wall-item");
    for (var j = 0; j < all.length; j++) if (all[j].dataset.lt === fLt && all[j].dataset.id === fId) { again = all[j]; break; }
    if (again && !again.disabled) again.focus({ preventScroll: true });
    else if (wallIsTv()) tvFocusFirst(document.getElementById("wallScreen"));
  }
}

// TV only: the Home weather card's numbers, from the same device-local cache
// (hearthWeather). Hidden until there is a reading; faded when it is old.
function wallRenderWeather() {
  var box = document.getElementById("wallWeather");
  if (!box) return;
  var d = null;
  try { d = hwLoadCache(); } catch (e) {}
  if (!d || d.temp == null) { box.innerHTML = ""; box.style.display = "none"; return; }
  var pop = (d.pop != null) ? d.pop : (d.days && d.days[0] ? d.days[0].pop : null);
  var bits = ["H " + d.high + "\u00B0", "L " + d.low + "\u00B0"];
  if (pop != null) bits.push("\u2614 " + pop + "%");
  if (d.wind != null) bits.push("\uD83D\uDCA8 " + d.wind + "\u00A0km/h");
  box.innerHTML = "<span class='wall-wx-icon'>" + hwCodeToIcon(d.code) + "</span>" +
    "<span class='wall-wx-temp'>" + Math.round(d.temp) + "\u00B0</span>" +
    "<span class='wall-wx-text'><b>" + esc(hwCodeToText(d.code)) + "</b> \u00B7 " + esc(d.loc || "Carrigaline") +
    "<span class='wall-wx-meta'>" + esc(bits.join("  \u00B7  ")) + "</span></span>";
  box.style.display = "";
  box.classList.toggle("hw-stale", (Date.now() - (d.at || 0)) > HW_MAX_AGE);
}

// TV only, read-only: what is being watched, then what is still to watch
// (newest added first). Changing it stays in the Watch section.
var WALL_WATCH_MAX = 12;
function wallWatchItems() {
  return getWatchlist().filter(function(w){
    return w && String(w.title || "").trim() && watchStatusOf(w) !== "watched";
  }).sort(function(a, b){
    var wa = watchStatusOf(a) === "watching", wb = watchStatusOf(b) === "watching";
    if (wa !== wb) return wa ? -1 : 1;
    return (+b.added || 0) - (+a.added || 0);
  });
}
function wallRenderWatch() {
  var box = document.getElementById("wallWatch");
  if (!box) return;
  var items = wallWatchItems(), html = "<div class='wall-card-head'><span>&#x1F37F; Watchlist</span>" +
    "<span class='wall-count'>" + (items.length ? items.length + " to watch" : "") + "</span></div>";
  if (!items.length) html += "<div class='wall-none'>Nothing on the watchlist</div>";
  items.slice(0, WALL_WATCH_MAX).forEach(function(w){
    var k = watchKindMeta(w.kind), s = watchSeasonOf(w), watching = watchStatusOf(w) === "watching";
    html += "<div class='wall-watch'><span class='wall-emo'>" + k.ico + "</span>" +
      "<span class='wall-name'>" + esc(String(w.title).trim()) +
      ((k.key === "tv" && s) ? " <span class='wall-watch-sub'>S" + s + "</span>" : "") + "</span>" +
      (watching ? "<span class='wall-watch-now'>Watching</span>" : "") + "</div>";
  });
  if (items.length > WALL_WATCH_MAX) html += "<div class='wall-none'>+ " + (items.length - WALL_WATCH_MAX) + " more in Watch</div>";
  box.innerHTML = html;
}

function wallRender() {
  wallRenderClock();
  wallRenderLists();
  if (wallIsTv()) {
    // fetchWeather paints from cache and only goes to the network once the
    // cache is 30 min old, so calling it every tick is cheap.
    try { fetchWeather(); } catch (e) {}
    wallRenderWeather();
    wallRenderWatch();
  }
}

// Tick through the real list code with the wall's list swapped in for the
// moment, then put the user's own list back.
function wallToggle(lt, idStr) {
  if (WALL_LISTS.indexOf(lt) === -1) return;
  var items = loadListData(lt).items || [], target = null;
  for (var i = 0; i < items.length; i++) { if (items[i] && String(items[i].id) === idStr) { target = items[i]; break; } }
  if (!target || wallRepeatLocked(target, Date.now())) return;
  var ticking = !target.done, prev = currentList;
  currentList = lt;
  try { toggleItem(target.id); } finally { currentList = prev; }
  // A tick that toggleItem turned straight into a reschedule.
  if (ticking && target.repeat && !target.done) _wallRepeatTicked[String(target.id)] = Date.now();
  // toggleItem redrew the hidden Lists view for `lt`; redraw the user's own
  // list so it is right if they open Lists without switching section.
  try { if (prev !== "notes") renderList(); } catch (e) {}
  wallRenderLists(); // keeps the focus on the ticked item, so OK again undoes it
}

// ── Remote-control navigation (v532) ─────────────────────────────────────
// A TV remote sends arrow keys and Enter, and has no pointer. While the TV
// wall is up, or anywhere in the Hearth TV app, the arrows move the focus to
// the nearest control in that direction, and OK on a control that is not a
// real button clicks it. Phones, and the phone layout, never see this
// (tvNavOn). Up/Down still leave a text box; Left/Right move the cursor
// and leave it once the cursor is at that end (v533). It is a best effort in the full app: rows built as plain
// <div>s with a delegated handler are not reachable by remote.
var TV_FOCUSABLE = "button:not([disabled]),a[href],input:not([type=hidden]):not([disabled]),select,textarea,summary,[onclick],[role=button],[tabindex]:not([tabindex='-1'])";
function tvNavOn() { return hearthIsTvApp() || (wallIsTv() && _wallShowing); }
function tvNavSync() { document.documentElement.classList.toggle("tv-nav", tvNavOn()); }
function tvVisible(el) {
  if (!el.getClientRects().length) return false;
  var r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  var cs = getComputedStyle(el);
  // pointer-events:none = switched off (e.g. the login's locked account step, v533)
  return cs.visibility !== "hidden" && cs.opacity !== "0" && cs.pointerEvents !== "none";
}
// Where the focus may go: the wall, else the top open sheet, else the page.
// v533: the login screen and the sheets/dialogs that are shown with
// style.display (not the .open class) count too — the login sits over
// everything, so it is checked first, before the wall.
var TV_SHEET_IDS = ["itemSheet", "importSheet", "recipeImportSheet", "setSheet"];
function tvScope() {
  var lo = document.getElementById("loginOverlay");
  if (lo && getComputedStyle(lo).display !== "none") return lo;
  if (_wallShowing) return document.getElementById("wallScreen");
  var dyn = document.querySelectorAll('body > div[role="dialog"], body > div[role="alertdialog"]');
  for (var d = dyn.length - 1; d >= 0; d--) if (getComputedStyle(dyn[d]).display !== "none") return dyn[d];
  for (var k = 0; k < TV_SHEET_IDS.length; k++) {
    var sh = document.getElementById(TV_SHEET_IDS[k]);
    if (sh && sh.style.display === "block") return sh;
  }
  var open = document.querySelectorAll(".overlay.open, .open[role=dialog]"), top = null;
  for (var i = 0; i < open.length; i++) if (tvVisible(open[i])) top = open[i];
  return top || document.body;
}
// v535 safety net: the bottom bars (update / backup / meal plan) sit outside
// every scope, over the wall. The TV app no longer shows them, but if one is
// ever visible the remote can still reach its buttons.
var TV_BAR_IDS = ["updateBanner", "backupNudge", "mealPlanBanner"];
function tvBarButtons() {
  var out = [];
  TV_BAR_IDS.forEach(function(id){
    var b = document.getElementById(id);
    if (b && b.style.display !== "none" && tvVisible(b))
      Array.prototype.forEach.call(b.querySelectorAll("button"), function(x){ if (tvVisible(x)) out.push(x); });
  });
  return out;
}
function tvCandidates(scope) {
  var lo = document.getElementById("loginOverlay");
  var bars = (lo && scope === lo) ? [] : tvBarButtons();
  return bars.concat(Array.prototype.filter.call(scope.querySelectorAll(TV_FOCUSABLE), function(el){
    // A styled checkbox hides its input: aim at the visible label instead.
    if (el.tagName === "INPUT" && (el.type === "checkbox" || el.type === "radio") && !tvVisible(el)) return false;
    return tvVisible(el);
  }).concat(Array.prototype.filter.call(scope.querySelectorAll("label.toggle-switch"), tvVisible)));
}
function tvFocusFirst(scope) {
  if (!scope) return;
  var c = tvCandidates(scope), pick = null;
  for (var i = 0; i < c.length && !pick; i++) if (c[i].classList.contains("wall-item") && !c[i].disabled) pick = c[i];
  pick = pick || c[0];
  if (pick) { tvMakeFocusable(pick); pick.focus({ preventScroll: true }); }
}
function tvMakeFocusable(el) { if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1"); }
// Pure geometry, separated for the tests: the best rect from `from` in
// direction dir ("up"/"down"/"left"/"right"), or -1. Up/Down only go to
// something in the same column (overlapping sideways), so the bottom of a
// list stays put instead of jumping to the next column; Left/Right prefer
// the same row and otherwise take the nearest. Nearer along the direction
// wins; being off to the side costs double.
function tvPickIndex(from, rects, dir) {
  var vertical = dir === "up" || dir === "down";
  var i = tvPickIn(from, rects, dir, true);
  return (i !== -1 || vertical) ? i : tvPickIn(from, rects, dir, false);
}
function tvPickIn(from, rects, dir, sameLine) {
  var fx = from.left + from.width / 2, fy = from.top + from.height / 2, best = -1, bestScore = Infinity;
  for (var i = 0; i < rects.length; i++) {
    var r = rects[i], cx = r.left + r.width / 2, cy = r.top + r.height / 2, main, side;
    if (sameLine) {
      if (dir === "up" || dir === "down") { if (r.right <= from.left + 1 || r.left >= from.right - 1) continue; }
      else if (r.bottom <= from.top + 1 || r.top >= from.bottom - 1) continue;
    }
    if (dir === "down")       { if (r.top < from.bottom - 2 && cy <= fy + 1) continue; main = cy - fy; side = Math.abs(cx - fx); }
    else if (dir === "up")    { if (r.bottom > from.top + 2 && cy >= fy - 1) continue; main = fy - cy; side = Math.abs(cx - fx); }
    else if (dir === "right") { if (r.left < from.right - 2 && cx <= fx + 1) continue; main = cx - fx; side = Math.abs(cy - fy); }
    else                      { if (r.right > from.left + 2 && cx >= fx - 1) continue; main = fx - cx; side = Math.abs(cy - fy); }
    if (main <= 0) continue;
    var score = main + side * 2;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}
function tvMove(dir) {
  var scope = tvScope(), cur = document.activeElement;
  var c = tvCandidates(scope);
  if (!c.length) return false;
  if (!cur || cur === document.body || c.indexOf(cur) === -1) {
    tvFocusFirst(scope);
    return true;
  }
  var others = c.filter(function(el){ return el !== cur && !el.contains(cur) && !cur.contains(el); });
  var i = tvPickIndex(cur.getBoundingClientRect(), others.map(function(el){ return el.getBoundingClientRect(); }), dir);
  if (i === -1) return true; // at the edge: stay put rather than scroll the page away
  var next = others[i];
  tvMakeFocusable(next);
  next.focus({ preventScroll: true });
  try { next.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) { next.scrollIntoView(false); }
  return true;
}
var TV_DIRS = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
function tvKeydown(e) {
  if (!tvNavOn() || e.altKey || e.ctrlKey || e.metaKey) return;
  var a = document.activeElement, tag = a ? a.tagName : "";
  var typing = tag === "TEXTAREA" || (tag === "INPUT" && !/^(checkbox|radio|button|submit|range|color|file)$/.test(a.type));
  var dir = TV_DIRS[e.key];
  if (dir) {
    // In a text box Left/Right move the cursor — until it reaches that end
    // of the text, then they leave the box like any other arrow (v533: the
    // login's Set button sits to the right of its box and was unreachable).
    if (typing && (dir === "left" || dir === "right") && !tvCaretAtEdge(a, dir)) return;
    if (tvMove(dir)) e.preventDefault();
    return;
  }
  if (e.key === "Enter" && a && a !== document.body && !typing && !/^(BUTTON|A|SELECT|SUMMARY|TEXTAREA)$/.test(tag)) {
    e.preventDefault();
    a.click();
  }
}
// True when the text cursor sits at the end Left/Right is heading for (no
// selection). An input type that has no cursor position reads as at the edge.
function tvCaretAtEdge(el, dir) {
  var st, en;
  try { st = el.selectionStart; en = el.selectionEnd; } catch (e) { return true; }
  if (st == null) return true;
  if (st !== en) return false;
  return dir === "left" ? st === 0 : en === String(el.value || "").length;
}
// The TV app's Back button asks this first (tv-app MainActivity): true means
// Hearth used it. Like a phone's back button, it closes the popup on top
// first, one per press (closeTopOverlay, the same code the PWA's back uses —
// Codex on #309: showing the wall under an open Settings left it on top and
// out of the remote's reach). With nothing open it returns to the TV wall;
// from the wall the app goes to the background. An open editor is left
// alone (Back does nothing) so unsaved typing is never hidden.
function hearthTvBack() {
  if (_wallShowing) return false;
  try { if (closeTopOverlay()) return true; } catch (e) {}
  if (!wallEnabled()) return false;
  if (wallIdleBlocker(Date.now() + WALL_IDLE_MS) === "editor open") return true;
  wallShow();
  return true;
}

function wallTick() {
  if (!wallEnabled()) { if (_wallShowing) wallHide(); return; }
  if (_wallShowing) { wallRender(); return; }
  // First show after the app opens: as soon as it is signed in and on Home.
  if (!_wallBootShown) {
    var lo = document.getElementById("loginOverlay");
    if (typeof currentSection !== "undefined" && currentSection === "home" && !(lo && getComputedStyle(lo).display !== "none")) {
      _wallBootShown = true;
      wallShow();
    }
    return;
  }
  if (!wallIdleBlocker(Date.now())) wallShow();
}

(function wallInit() {
  // First open in the Hearth TV app: the TV wall is the point of the app, so
  // it starts on. Only when this device has never chosen — "0" (turned off
  // here) and "1" are left alone.
  try { if (hearthIsTvApp() && localStorage.getItem(WALL_KEY) === null) localStorage.setItem(WALL_KEY, "tv"); } catch (e) {}
  tvNavSync();
  document.addEventListener("keydown", tvKeydown);
  var sel = document.getElementById("wallModeSel");
  if (sel) sel.addEventListener("change", function(){ wallSetMode(sel.value); });
  document.getElementById("settingsBtn").addEventListener("click", function(){
    if (sel) sel.value = wallMode();
  });
  var exit = document.getElementById("wallExit");
  if (exit) exit.addEventListener("click", wallHide);
  var lists = document.getElementById("wallLists");
  if (lists) lists.addEventListener("click", function(e){
    var b = e.target.closest(".wall-item");
    if (b) wallToggle(b.dataset.lt, b.dataset.id);
  });
  _wallTimer = setInterval(wallTick, 15000);
  setTimeout(wallTick, 500);
})();

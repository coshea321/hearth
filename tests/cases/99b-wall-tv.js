'use strict';

// v532: the TV layout of the wall screen (20b-wall.js). Pins: the three
// stored modes and that the v528 phone value is unchanged; the TV layout
// adds the weather and a read-only watchlist (watched titles left out,
// "watching" first) and the phone layout hides both; the remote's geometry
// (Up/Down stay in their column, Left/Right cross); arrow keys move the
// focus only in TV mode; the TV app's Back returns to the wall; and turning
// it off inside the TV app is remembered as "0" so it does not come back.

module.exports = {
  name: '99b-wall-tv',
  async run(page) {
    const res = await page.evaluate(`(function(){
      var pass = [], fail = [];
      function ok(name, cond, detail){ if (cond) pass.push(name); else fail.push({name:name, detail:detail || 'assertion failed'}); }
      var el = document.getElementById('wallScreen');
      var savedWatch = storeGet('fl4_watchlist'), savedWx = localStorage.getItem('hearthWeather');
      var savedSection = currentSection, added = null, added2 = null;
      try {
        ok('off by default', wallMode() === 'off');
        localStorage.setItem('hearthWeather', JSON.stringify({ temp: 9.4, code: 61, high: 11, low: 5, pop: 70, wind: 22, loc: 'Testtown', at: Date.now() }));
        storeSet('fl4_watchlist', [
          { id: 991, title: 'Old <b>film</b>', kind: 'film', added: 3 },
          { id: 992, title: 'Seen it', kind: 'film', watched: true, added: 5 },
          { id: 993, title: 'Now showing', kind: 'tv', season: 2, watching: true, added: 1 }
        ]);
        var g = loadListData('grocery');
        added = { id: 990000101, name: 'TV test bread', catId: 'other', done: false, updated: Date.now() - 3600000 };
        added2 = { id: 990000102, name: 'TV test milk', catId: 'other', done: false, updated: Date.now() - 3600000 };
        g.items.push(added, added2);

        wallSetMode('phone');
        ok('phone mode stores the v528 value', localStorage.getItem('hearthWallMode') === '1');
        ok('phone layout: no TV class', wallIsShowing() && !el.classList.contains('wall-tv'));
        ok('phone layout hides weather + watchlist',
          getComputedStyle(document.getElementById('wallWeather')).display === 'none' &&
          getComputedStyle(document.getElementById('wallWatch')).display === 'none');
        ok('phone layout: no remote navigation', !document.documentElement.classList.contains('tv-nav'));

        wallSetMode('tv');
        ok('tv mode stored', localStorage.getItem('hearthWallMode') === 'tv' && wallIsTv());
        ok('tv layout shown', wallIsShowing() && el.classList.contains('wall-tv') && el.style.display === 'grid');
        ok('remote navigation on', document.documentElement.classList.contains('tv-nav'));
        var wx = document.getElementById('wallWeather');
        ok('weather painted from the cache', /9\\u00B0/.test(wx.textContent) && /Testtown/.test(wx.textContent), wx.textContent);
        var rows = document.querySelectorAll('#wallWatch .wall-watch');
        ok('watched title left out', rows.length === 2, String(rows.length));
        ok('watching first, with its season', rows[0] && /Now showing/.test(rows[0].textContent) && /S2/.test(rows[0].textContent) && /Watching/.test(rows[0].textContent), rows[0] && rows[0].textContent);
        ok('title escaped', document.querySelector('#wallWatch .wall-name b') === null && /&lt;b&gt;film/.test(document.getElementById('wallWatch').innerHTML), document.getElementById('wallWatch').innerHTML);
        ok('watchlist is read-only (no buttons)', document.querySelectorAll('#wallWatch button').length === 0);
        ok('still two list cards', el.querySelectorAll('.wall-card').length === 2);
        ok('something focused for the remote', el.contains(document.activeElement) && document.activeElement !== el);

        // Geometry: two columns of two.
        function R(l, t){ return { left: l, top: t, right: l + 100, bottom: t + 40, width: 100, height: 40 }; }
        var from = R(0, 0), rects = [R(0, 50), R(200, 0), R(200, 300)];
        ok('down stays in the column', tvPickIndex(from, rects, 'down') === 0);
        ok('right takes the same row', tvPickIndex(from, rects, 'right') === 1);
        ok('down at the bottom of a column stays put', tvPickIndex(R(0, 50), [R(200, 300)], 'down') === -1);
        ok('right with nothing level takes the nearest', tvPickIndex(R(0, 50), [R(200, 300)], 'right') === 0);
        ok('nothing to the left', tvPickIndex(from, rects, 'left') === -1);

        // A real arrow key moves the focus between wall items.
        var first = el.querySelector(".wall-item[data-id='990000101']");
        first.focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        ok('arrow key moves the focus', document.activeElement !== first && el.contains(document.activeElement), document.activeElement && document.activeElement.outerHTML);

        // Ticking from the remote keeps the focus on the ticked item.
        var b = el.querySelector(".wall-item[data-id='990000101']");
        b.focus(); b.click();
        ok('tick works in TV mode', added.done === true);
        ok('focus stays on the ticked item', document.activeElement && document.activeElement.dataset.id === '990000101');
        el.querySelector(".wall-item[data-id='990000101']").click();
        ok('second tick undoes it', added.done === false);

        // Codex on #309: the 15-second redraw must not lose the remote's place.
        el.querySelector(".wall-item[data-id='990000102']").focus();
        wallRender();
        ok('focus survives the periodic redraw', document.activeElement && document.activeElement.dataset.id === '990000102', document.activeElement && document.activeElement.outerHTML);

        document.getElementById('wallExit').click();
        // Codex on #309: Back closes an open popup first, and only then returns to the wall.
        var so = document.getElementById('settingsOverlay');
        so.classList.add('open');
        ok('Back closes an open popup first', hearthTvBack() === true && !so.classList.contains('open') && !wallIsShowing());
        ok('Back from the full app returns to the wall', hearthTvBack() === true && wallIsShowing());
        ok('Back on the wall is left to the app', hearthTvBack() === false);

        // v533: a text box lets the arrows out once the cursor is at that end,
        // and the login screen (and its locked step) is the remote's world.
        var inp = document.createElement('input'); inp.value = 'abc'; document.body.appendChild(inp);
        inp.focus(); inp.setSelectionRange(1, 1);
        ok('mid-text: Left/Right stay in the box', !tvCaretAtEdge(inp, 'left') && !tvCaretAtEdge(inp, 'right'));
        inp.setSelectionRange(3, 3);
        ok('cursor at the end: Right leaves', tvCaretAtEdge(inp, 'right') && !tvCaretAtEdge(inp, 'left'));
        inp.setSelectionRange(0, 0);
        ok('cursor at the start: Left leaves', tvCaretAtEdge(inp, 'left'));
        inp.setSelectionRange(0, 3);
        ok('text selected: arrows stay', !tvCaretAtEdge(inp, 'right'));
        inp.remove();
        var lo = document.getElementById('loginOverlay'), loWas = lo.style.display;
        lo.style.display = 'flex';
        ok('login screen is the remote scope, even over the wall', tvScope() === lo);
        var c = tvCandidates(lo);
        ok('Set beside the address box is reachable', c.indexOf(document.getElementById('loginFbSaveBtn')) !== -1);
        var acct = document.getElementById('loginStepAccount'), peWas = acct.style.pointerEvents;
        acct.style.pointerEvents = 'none';
        ok('locked account step is skipped', tvCandidates(lo).indexOf(document.getElementById('loginUsernameInput')) === -1);
        acct.style.pointerEvents = peWas;
        lo.style.display = loWas;

        // v534: the backup reminder never shows in the TV app.
        var nudge = document.getElementById('backupNudge'), nWas = nudge.style.display;
        var lb = storeGet('fl4_last_backup'), sn = storeGet('fl4_backup_snooze');
        storeSet('fl4_last_backup', 0); storeSet('fl4_backup_snooze', 0);
        nudge.style.display = 'none';
        maybeShowBackupNudge();
        ok('backup reminder still shows in a normal browser', nudge.style.display === 'flex');
        nudge.style.display = 'none';
        var uaDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent');
        Object.defineProperty(navigator, 'userAgent', { get: function(){ return 'Test HearthTV/1'; }, configurable: true });
        try { maybeShowBackupNudge(); } finally { delete navigator.userAgent; }
        ok('backup reminder never shows in the TV app', nudge.style.display === 'none');
        ok('user agent restored', !hearthIsTvApp());
        nudge.style.display = nWas;
        storeSet('fl4_last_backup', lb || 0); storeSet('fl4_backup_snooze', sn || 0);

        // v535: no update bar or meal-plan bar in the TV app; and if a bar is
        // ever showing over the wall, the remote can reach its buttons.
        var ub = document.getElementById('updateBanner'), mb = document.getElementById('mealPlanBanner');
        var ubWas = ub.style.display, mbWas = mb.style.display, mp = storeGet('fl4_mealplan_prompted');
        var armed = autoUpdateArm; var armedWith = null; autoUpdateArm = function(v){ armedWith = v; };
        Object.defineProperty(navigator, 'userAgent', { get: function(){ return 'Test HearthTV/1'; }, configurable: true });
        try {
          ub.style.display = 'none'; showUpdateBanner('v999');
          ok('TV app: no update bar', ub.style.display === 'none');
          ok('TV app: the update still applies itself (auto-update armed)', armedWith === 'v999');
          storeSet('fl4_mealplan_prompted', ''); mb.style.display = 'none'; maybeShowMealPlanBanner();
          ok('TV app: no meal-plan bar', mb.style.display === 'none');
        } finally { delete navigator.userAgent; autoUpdateArm = armed; }
        storeSet('fl4_mealplan_prompted', ''); mb.style.display = 'none'; maybeShowMealPlanBanner();
        ok('normal browser: meal-plan bar still shows', mb.style.display === 'flex');
        mb.style.display = 'none';
        wallSetMode('tv');
        ub.style.display = 'flex';
        var bx = ub.querySelector('button');
        ok('a bar over the TV wall is reachable by remote', tvCandidates(tvScope()).indexOf(bx) !== -1);
        ub.style.display = ubWas; mb.style.display = mbWas;
        storeSet('fl4_mealplan_prompted', mp || '');

        wallSetMode('off');
        ok('off (normal browser) forgets it', localStorage.getItem('hearthWallMode') === null && !wallIsShowing());
        ok('no remote navigation once off', !document.documentElement.classList.contains('tv-nav'));
        ok('Back with the wall off is left to the app', hearthTvBack() === false);
      } finally {
        try { localStorage.removeItem('hearthWallMode'); } catch (e) {}
        if (wallIsShowing()) wallHide();
        storeSet('fl4_watchlist', savedWatch || []);
        if (savedWx === null) localStorage.removeItem('hearthWeather'); else localStorage.setItem('hearthWeather', savedWx);
        [added, added2].forEach(function(a){ if (a) { var gi = loadListData('grocery').items, k = gi.indexOf(a); if (k !== -1) gi.splice(k, 1); } });
        storeSet(LIST_CONFIG.grocery.key, loadListData('grocery'));
        switchSection(savedSection || 'home');
      }
      return { pass: pass, fail: fail };
    })()`);
    return res;
  }
};

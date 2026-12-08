'use strict';

// Track → Energy (v536). The whole-record merge and its tombstones, the
// read boundary, one-record-per-week saving, the derived figures, the rate
// pre-fill, the backup round trip, escaping, and the tab being reachable.
// Cleans up after itself so later cases see an empty store.
module.exports = {
  name: '99c-energy',
  async run(page) {
    const result = await page.evaluate(`(function(){
      var pass = [], fail = [];
      function ok(name, cond, detail){ if (cond) pass.push(name); else fail.push({name:name, detail:detail || 'assertion failed'}); }
      var saved = storeGet('fl4_energy'), savedT = storeGet('fl4_tomb_energy');
      function wk(id, week, extra){
        var o = { id:id, week:week, days:7, usage:50, gen:160, outdoor:'', rate:'', note:'', updated:1000 };
        Object.keys(extra || {}).forEach(function(k){ o[k] = extra[k]; }); return o;
      }

      // ── Read boundary ────────────────────────────────────────────────────
      storeSet('fl4_energy', [ wk(1, '2026-11-30', { usage:'52,5', days:'9' }), null, { x:1 } ]);
      var e = getEnergy();
      ok('junk records are dropped at read', e.length === 1);
      ok('a comma decimal reads as a number, a bad day count as 7', e[0].usage === 52.5 && e[0].days === 7,
        JSON.stringify(e[0]));

      // ── Merge ────────────────────────────────────────────────────────────
      var m = mergeEnergyData([wk(1, '2026-11-30', { usage:40, updated:2000 })], [wk(1, '2026-11-30', { usage:45, updated:1000, extra:'kept' }), wk(2, '2026-12-07')], {});
      var one = m.energy.filter(function(r){ return r.id === 1; })[0];
      ok('newest copy wins and the older copy fills a missing field', one.usage === 40 && one.extra === 'kept');
      ok('an incoming new week is added, and the newer local copy asks for a push', m.energy.length === 2 && m.push === true);
      var m2 = mergeEnergyData([wk(1, '2026-11-30')], [], { 1: 5000 });
      ok('a tombstone newer than the record removes it', m2.energy.length === 0 && m2.push === true);

      // ── Saving through the form ──────────────────────────────────────────
      storeSet('fl4_energy', []);
      switchSection('track'); currentTrackView = 'energy'; renderTrackView();
      ok('the Energy tab is shown', document.getElementById('energyView').style.display === '');
      energyResetForm();
      document.getElementById('enWeek').value = '2026-11-30';
      document.getElementById('enDays').value = '7';
      document.getElementById('enUsage').value = '49.4';
      document.getElementById('enGen').value = '162';
      document.getElementById('enRate').value = '35.5';
      document.getElementById('enNote').value = '<b>x</b>';
      energySaveForm();
      ok('a week saves', getEnergy().length === 1 && getEnergy()[0].usage === 49.4);
      ok('cleared optional fields store "", never a dropped key', getEnergy()[0].outdoor === '' && 'outdoor' in storeGet('fl4_energy')[0]);
      ok('COP, cost and kWh/day derive', energyFix(energyCop(getEnergy()[0]), 2) === '3.28' &&
        energyFix(energyCost(getEnergy()[0]), 2) === '17.54' && energyFix(energyPerDay(getEnergy()[0]), 1) === '7.1');
      ok('the rate pre-fills from the newest week', document.getElementById('enRate').value === '35.5');
      ok('a note is escaped in the list', document.getElementById('enList').innerHTML.indexOf('<b>x</b>') === -1 &&
        document.getElementById('enList').innerHTML.indexOf('&lt;b&gt;x&lt;/b&gt;') !== -1);
      document.getElementById('enWeek').value = '2026-11-30';
      document.getElementById('enUsage').value = '50';
      energySaveForm();
      ok('saving the same week again updates it, no duplicate', getEnergy().length === 1 && getEnergy()[0].usage === 50);
      document.getElementById('enWeek').value = '2026-12-07';
      document.getElementById('enUsage').value = '55';
      energySaveForm();
      ok('a second week shows the chart', getEnergy().length === 2 && document.getElementById('enSummary').innerHTML.indexOf('<svg') !== -1);
      ok('weeks list newest first', energyWeeks()[0].week === '2026-12-07');

      // ── Backup round trip ────────────────────────────────────────────────
      ok('the export payload carries energy', Array.isArray(buildExportPayload().energy) && buildExportPayload().energy.length === 2);
      var copy = JSON.parse(JSON.stringify(buildExportPayload().energy));
      var id0 = copy[0].id;
      addTomb('energy', id0);
      storeSet('fl4_energy', getEnergy().filter(function(r){ return r.id !== id0; }));
      var n = importBackupData({ energy: copy });
      ok('a restore brings the deleted week back and counts it', n.energy === 1 && getEnergy().length === 2);
      ok('a restore clears its tombstone', !getTombs('energy')[id0]);

      // ── Clean up ─────────────────────────────────────────────────────────
      storeSet('fl4_energy', saved || []); if (saved == null) localStorage.removeItem('fl4_energy');
      storeSet('fl4_tomb_energy', savedT || {}); if (savedT == null) localStorage.removeItem('fl4_tomb_energy');
      energyResetForm();
      currentTrackView = 'log';
      switchSection('home');
      return {pass:pass, fail:fail};
    })()`);
    return result;
  },
};

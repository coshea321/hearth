'use strict';

// v531: a pasted Grocery list (⋯ → Import list) keeps each line's amount in
// the item's Amount chip instead of throwing it away. Drives the real import
// button. Pins: "Name - amount" and "Name: amount" both split; a measure the
// splitter can't scale still lands verbatim; an amount Cathal typed on an
// existing item is never overwritten, even one edited after an earlier paste;
// amounts land word for word (no recipe rounding); Clear all empties an
// amount the import filled; the task lists are untouched.

module.exports = {
  name: '99-list-import-amounts',
  async run(page) {
    const result = await page.evaluate(`(function(){
      var pass = [], fail = [];
      function ok(name, cond, detail){ if (cond) pass.push(name); else fail.push({name:name, detail:detail || 'assertion failed'}); }
      function doImport(text, tag){
        document.getElementById('importText').value = text;
        document.getElementById('importTag').value = tag || '';
        document.getElementById('importDoBtn').click();
      }
      function got(n){ return listData[currentList].items.filter(function(x){ return x && x.name === n; })[0]; }

      currentList = 'grocery';
      listData.grocery = { items: [ { id: 1, name: 'Walnuts', catId: 'other', done: false, amount: '1 bag', updated: 1, added: 1 } ], hist: [] };
      doImport([
        'Ground almonds: 140 g',
        'Celery - 6 stalks',
        'Fresh coriander - 2 small handful + 1/2 cup',
        'Zucchini: 1 + 580 g',
        'Eggs - 6',
        'Walnuts - 50 g',
        'Note: buy early',
        'Pumpkin seeds'
      ].join('\\n'), 'Vitalflow');

      var a = got('Ground almonds'), c = got('Celery'), co = got('Fresh coriander'), z = got('Zucchini'), e = got('Eggs'), w = got('Walnuts'), p = got('Pumpkin seeds');
      ok('colon line: name cleaned, amount in chip', a && a.amount === '140 g', 'got: ' + JSON.stringify(a));
      ok('dash line: name cleaned, amount in chip', c && c.amount === '6 stalks', 'got: ' + JSON.stringify(c));
      ok('unscalable measure lands verbatim', co && co.amount === '2 small handful + 1/2 cup', 'got: ' + JSON.stringify(co));
      ok('compound colon line lands verbatim', z && z.amount === '1 + 580 g', 'got: ' + JSON.stringify(z));
      ok('bare count lands', e && e.amount === '6', 'got: ' + JSON.stringify(e));
      ok('typed amount on an existing item is kept', w && w.amount === '1 bag', 'got: ' + JSON.stringify(w));
      ok('colon followed by words is not split', !!got('Note: buy early') || !!got('Note: Buy early') || listData.grocery.items.some(function(x){ return /^Note/i.test(x.name) && !x.amount; }),
        'got: ' + JSON.stringify(listData.grocery.items.map(function(x){ return x.name; })));
      ok('line with no amount has no chip', p && !p.amount, 'got: ' + JSON.stringify(p));

      // Re-paste with a new amount refreshes an import-owned chip.
      doImport('Celery - 3 stalks', 'Vitalflow');
      ok('re-paste refreshes an amount the import put there', got('Celery').amount === '3 stalks', 'got: ' + got('Celery').amount);

      // Codex #308: a hand edit after an import is never overwritten by a re-paste.
      got('Celery').amount = '2 bags';
      doImport('Celery - 9 stalks', 'Vitalflow');
      ok('re-paste keeps an amount edited by hand', got('Celery').amount === '2 bags', 'got: ' + got('Celery').amount);

      // Codex #308: amounts land word for word, no recipe rounding.
      doImport('Flour - 0.05 kg\\nBasil - 2 small handful + ½ cup\\n200g mushrooms', 'Vitalflow');
      ok('small decimal kept, not rounded away', got('Flour') && got('Flour').amount === '0.05 kg', 'got: ' + JSON.stringify(got('Flour')));
      ok('unicode fraction kept as pasted', got('Basil') && got('Basil').amount === '2 small handful + ½ cup', 'got: ' + JSON.stringify(got('Basil')));
      ok('glued number+unit kept', got('Mushrooms') && got('Mushrooms').amount === '200g', 'got: ' + JSON.stringify(got('Mushrooms')));

      // Clear all, keep items: Walnuts goes back to its own amount.
      var wPrevAmt = got('Walnuts')._recipePrev && got('Walnuts')._recipePrev.amount;
      ok('existing item snapshot holds its own amount', wPrevAmt === '1 bag', 'got: ' + wPrevAmt);

      // An existing item with an EMPTY amount gets the pasted one, and the
      // snapshot keeps it empty so Clear can empty it again.
      listData.grocery = { items: [ { id: 2, name: 'Tempeh', catId: 'other', done: false, updated: 1, added: 1 } ], hist: [] };
      doImport('Tempeh - 200 g', 'Vitalflow');
      var t = got('Tempeh');
      ok('empty existing amount is filled', t && t.amount === '200 g', 'got: ' + JSON.stringify(t));
      ok('snapshot records the empty amount', t && t._recipePrev && t._recipePrev.amount === '', 'got: ' + JSON.stringify(t && t._recipePrev));

      // Task lists keep the old behaviour: no amount chip, colon text kept.
      currentList = 'todo';
      if (!listData.todo) listData.todo = { items: [], hist: [] };
      listData.todo.items = [];
      doImport('Call bank: 2 things to ask', '');
      var tk = listData.todo.items[0];
      ok('task list: no amount, text kept', tk && !tk.amount && /2 things/.test(tk.name), 'got: ' + JSON.stringify(tk));
      currentList = 'grocery';

      return {pass:pass, fail:fail};
    })()`);
    return result;
  },
};

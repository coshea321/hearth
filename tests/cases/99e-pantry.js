'use strict';

// Recipes › Pantry (v538). The read boundary, the merge and its tombstones,
// name matching, the recipe review screen starting in-stock lines unticked
// WITHOUT saving them as noBuy, the week add skipping in-stock lines, Low/Out
// → grocery list, the asked-first restock, the starter list, the backup
// round trip and escaping. Cleans up after itself.
module.exports = {
  name: '99e-pantry',
  async run(page) {
    const result = await page.evaluate(`(function(){
      var pass = [], fail = [];
      function ok(name, cond, detail){ if (cond) pass.push(name); else fail.push({name:name, detail:detail || 'assertion failed'}); }
      var keys = ['fl4_pantry','fl4_tomb_pantry','fl4_recipebook','fl4_grocery','fl4_mealplan','fl4_recipes'];
      var saved = {}; keys.forEach(function(k){ saved[k] = storeGet(k); localStorage.removeItem(k); });
      var savedList = listData.grocery; listData.grocery = null;
      function item(id, name, status, extra){
        var o = { id:id, name:name, location:'cupboard', status:status, note:'', updated:1000 };
        Object.keys(extra || {}).forEach(function(k){ o[k] = extra[k]; }); return o;
      }

      // ── Read boundary ────────────────────────────────────────────────────
      storeSet('fl4_pantry', [ item(1, 'Rice', 'junk', { location:'attic' }), null, { x:1 } ]);
      var p = getPantry();
      ok('junk records are dropped, bad status/location fall back', p.length === 1 && p[0].status === 'in' && p[0].location === 'cupboard',
        JSON.stringify(p));

      // ── Merge ────────────────────────────────────────────────────────────
      var m = mergePantryData([item(1, 'Rice', 'low', { updated:2000 })], [item(1, 'Rice', 'in', { extra:'kept' }), item(2, 'Oats', 'in')], {});
      var one = m.pantry.filter(function(r){ return r.id === 1; })[0];
      ok('newest copy wins and fills a missing field from the older', one.status === 'low' && one.extra === 'kept');
      ok('an incoming item is added and the newer local copy asks for a push', m.pantry.length === 2 && m.push === true);
      ok('a tombstone newer than the record removes it', mergePantryData([item(1, 'Rice', 'in')], [], { 1: 5000 }).pantry.length === 0);

      // ── Matching ─────────────────────────────────────────────────────────
      var list = [ item(1, 'Kelkin Gluten-Free Lasagne Sheets', 'in'), item(2, 'Tomato puree', 'in'),
                   item(3, 'Free-range eggs', 'low'), item(4, 'Eggs', 'out') ];
      ok('a branded packet name matches the generic ingredient', (pantryLookup('lasagne sheets', list) || {}).id === 1);
      ok('"tomatoes" does not match tomato puree', pantryLookup('tomatoes', list) === null);
      ok('In stock/Low beats Out when two items match', (pantryLookup('eggs', list) || {}).id === 3);
      ok('an exact name beats an in-stock ending match', (pantryLookup('milk', [item(5, 'Plant milk', 'in'), item(6, 'Milk', 'low')]) || {}).id === 6);

      // ── Recipe review screen + week add ─────────────────────────────────
      storeSet('fl4_pantry', [ item(10, 'Porridge oats', 'in'), item(11, 'Milk', 'out'), item(12, 'Honey', 'low') ]);
      var R = { id: 777, name: 'T Porridge', servings: 2, updated: 5,
                ingredients: parseIngredients('100 g porridge oats\\n500 ml milk\\n1 banana\\n1 tbsp honey') };
      storeSet('fl4_recipebook', [R]);
      ok('coverage counts In stock and Low as have', (function(){ var c = pantryRecipeCoverage(R); return c.have === 2 && c.total === 4; })());
      switchSection('recipes');
      openGroceryPicker(777, 1);
      var oatsRow = _grocPickState.rows.filter(function(r){ return !r.header && /oat/i.test(r.def); })[0];
      ok('the in-stock line starts unticked and says so', oatsRow && _grocPickState.take[oatsRow.i] === false &&
        document.getElementById('recipesContent').innerHTML.indexOf('In stock in the pantry') !== -1);
      var honeyRow = _grocPickState.rows.filter(function(r){ return !r.header && /honey/i.test(r.def); })[0];
      ok('a Low line stays ticked', honeyRow && _grocPickState.take[honeyRow.i] === true);
      applyGroceryPick();
      var g = loadListData('grocery').items.map(function(it){ return groceryNameKey(it.name); });
      ok('the add skips the in-stock line and keeps the rest', g.indexOf('porridge oat') === -1 && g.indexOf('milk') !== -1 && g.length === 3,
        JSON.stringify(g));
      ok('skipping an in-stock line does NOT save it as noBuy', !getRecipeBook()[0].ingredients.some(function(i){ return i.noBuy; }));
      ok('the saved chip still holds the whole recipe', ((storeGet('fl4_recipes') || [])[0] || {}).lines.length === 4);

      listData.grocery = null; storeSet('fl4_grocery', { items:[], hist:[] });
      var today = new Date(); var ds = today.getFullYear() + '-' + t2(today.getMonth()+1) + '-' + t2(today.getDate());
      storeSet('fl4_mealplan', [{ day: ds, recipeId: 777, servings: 2, updated: 1 }]);
      addWeekToGroceries();
      g = loadListData('grocery').items.map(function(it){ return groceryNameKey(it.name); });
      ok('the week add skips what is In stock', g.indexOf('porridge oat') === -1 && g.length === 3, JSON.stringify(g));

      // ── Low/Out → list, and the asked-first restock ─────────────────────
      listData.grocery = null; storeSet('fl4_grocery', { items:[], hist:[] });
      pantryAddNeedsToGroceries();
      g = loadListData('grocery').items;
      ok('Low and Out items go on the list', g.length === 2);
      pantryAddNeedsToGroceries();
      ok('a second tap adds no duplicates', loadListData('grocery').items.length === 2);
      ok('nothing is offered back before anything is ticked', pantryRestockCandidates().length === 0);
      g.forEach(function(it){ if (/milk/i.test(it.name)) { it.done = true; it.updated = Date.now() + 10; } });
      ok('a ticked grocery item is offered back', pantryRestockCandidates().length === 1 && pantryRestockCandidates()[0].pantry.id === 11);
      ok('…but nothing changes until asked', getPantry().filter(function(x){ return x.id === 11; })[0].status === 'out');
      _recipeView = 'pantry'; renderRecipes();
      ok('the Pantry view shows the restock banner', !!document.getElementById('pntRsOpen'));
      document.getElementById('pntRsOpen').click();
      document.getElementById('pntRsApply').click();
      ok('applying marks it back in stock', getPantry().filter(function(x){ return x.id === 11; })[0].status === 'in');

      // Tick → restock at once; untick → back as it was.
      listData.grocery = null;
      storeSet('fl4_grocery', { items:[{ id:31, name:'Butter', catId:'other', done:false, updated:1 },
                                       { id:32, name:'Rice', catId:'other', done:false, updated:1 }], hist:[] });
      storeSet('fl4_pantry', [ item(40, 'Butter', 'out', { statusAt:1000 }), item(41, 'Rice', 'in', { statusAt:1000 }) ]);
      switchSection('lists'); currentList = 'grocery'; renderList();
      toggleItem(31);
      ok('ticking a grocery item marks its Out pantry match In stock', getPantry().filter(function(x){ return x.id === 40; })[0].status === 'in');
      toggleItem(32);
      ok('an already In-stock match is left untouched', getPantry().filter(function(x){ return x.id === 41; })[0].statusAt === 1000);
      toggleItem(31);
      var bt = getPantry().filter(function(x){ return x.id === 40; })[0];
      ok('unticking straight after puts the old status back', bt.status === 'out' && bt.statusAt === 1000);
      switchSection('recipes');

      // Codex on #318: an exact In-stock match must win over a Low ending match,
      // and a note edit must not hide an offer.
      listData.grocery = null;
      storeSet('fl4_grocery', { items:[{ id:1, name:'Milk', catId:'other', done:true, updated:5000 }], hist:[] });
      storeSet('fl4_pantry', [ item(20, 'Milk', 'in', { statusAt:1000 }), item(21, 'Plant milk', 'low', { statusAt:1000 }) ]);
      ok('an exact In-stock match is not offered as the Low lookalike', pantryRestockCandidates().length === 0);
      storeSet('fl4_pantry', [ item(22, 'Milk', 'low', { statusAt:1000, updated:9000, note:'edited later' }) ]);
      ok('a later note edit does not hide the offer', pantryRestockCandidates().length === 1);
      _pantryEdit = 22; renderPantry();
      document.getElementById('pntNote').value = 'again';
      pantrySaveEditor();
      ok('saving an edit without a status change keeps statusAt', getPantry()[0].statusAt === 1000 && pantryRestockCandidates().length === 1);

      // ── Starter list, editor, escaping ───────────────────────────────────
      storeSet('fl4_pantry', []);
      var n = pantryAddStarter();
      ok('the starter list lands, without Calpol', n === PANTRY_STARTER.length && !getPantry().some(function(x){ return /calpol/i.test(x.name); }));
      ok('a second starter tap adds nothing', pantryAddStarter() === 0);
      _pantryEdit = 'new'; renderPantry();
      document.getElementById('pntName').value = '<b>x</b>';
      document.getElementById('pntSt').value = 'low';
      pantrySaveEditor();
      var x = getPantry().filter(function(r){ return r.name === '<b>x</b>'; })[0];
      ok('the editor saves, and a cleared note stores ""', x && x.status === 'low' && x.note === '' && 'note' in x);
      ok('a name is escaped in the list', document.getElementById('recipesContent').innerHTML.indexOf('<b>x</b>') === -1);

      // ── Backup round trip ────────────────────────────────────────────────
      var copy = JSON.parse(JSON.stringify(buildExportPayload().pantry));
      ok('the export payload carries the pantry', copy.length === getPantry().length);
      addTomb('pantry', x.id);
      storeSet('fl4_pantry', getPantry().filter(function(r){ return r.id !== x.id; }));
      var res = importBackupData({ pantry: copy });
      ok('a restore brings the deleted item back and counts it', res.pantry === 1 && !getTombs('pantry')[x.id]);

      // ── Clean up ─────────────────────────────────────────────────────────
      keys.forEach(function(k){ if (saved[k] == null) localStorage.removeItem(k); else storeSet(k, saved[k]); });
      listData.grocery = savedList;
      _pantryEdit = null; _pantryRestock = null; _recipeEditing = false; _recipeView = 'list';
      switchSection('home');
      return {pass:pass, fail:fail};
    })()`);
    return result;
  },
};

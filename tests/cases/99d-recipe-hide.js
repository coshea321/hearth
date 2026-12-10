'use strict';

// v537: hide a recipe's items on the Grocery list without deleting them.
// Pins: per-recipe Hide/Show on each banner; a Hide-all row only at 2+
// recipes; hidden items leave the cards and the header count but the banner
// still names them; search ignores hiding; the state is device-local
// (fl4_recipeHide_<list>) and a tag no longer on the list is pruned, so the
// same recipe added again later starts visible; nothing is deleted.

module.exports = {
  name: '99d-recipe-hide',
  async run(page) {
    const result = await page.evaluate(`(function(){
      var pass = [], fail = [];
      function ok(name, cond, detail){ if (cond) pass.push(name); else fail.push({name:name, detail:detail || 'assertion failed'}); }
      function cardNames(){ return Array.prototype.map.call(document.querySelectorAll('#listContent .cat-items .item-name, #listContent .cat-items .iname'), function(n){ return n.textContent; }).join('|') || document.getElementById('listContent').textContent; }
      function hideBtn(tag){ return Array.prototype.filter.call(document.querySelectorAll('#listContent .recipe-hide-btn'), function(b){ return b.dataset.recipe === tag; })[0]; }
      function banner(tag){ return Array.prototype.filter.call(document.querySelectorAll('#listContent .recipe-banner'), function(b){ return b.dataset.recipe === tag; })[0]; }

      var savedSearch = _listSearchQuery;
      _listSearchQuery = '';
      currentList = 'grocery';
      localStorage.removeItem('fl4_recipeHide_grocery');
      listData.grocery = { items: [
        { id: 1, name: 'Raspberries', catId: 'other', done: false, recipe: 'Cups', updated: 1, added: 1 },
        { id: 2, name: 'Coconut oil', catId: 'other', done: false, recipe: 'Cups', updated: 1, added: 1 },
        { id: 3, name: 'Dates', catId: 'other', done: false, updated: 1, added: 1 }
      ], hist: [] };
      renderList();

      ok('one recipe: no hide-all row', !document.querySelector('#listContent .recipe-hideall-btn'));
      ok('banner has a Hide button', hideBtn('Cups') && hideBtn('Cups').textContent === 'Hide');
      ok('list count 3 before hiding', elListBadge.textContent === '3', elListBadge.textContent);

      hideBtn('Cups').click();
      var txt = document.getElementById('listContent').textContent;
      ok('hidden items leave the list', txt.indexOf('Raspberries') === -1 && txt.indexOf('Coconut oil') === -1 && txt.indexOf('Dates') !== -1, txt);
      ok('banner says 2 hidden, button says Show', /2 hidden/.test(banner('Cups').textContent) && hideBtn('Cups').textContent === 'Show', banner('Cups').textContent);
      ok('list count only visible items', elListBadge.textContent === '1', elListBadge.textContent);
      ok('nothing deleted', listData.grocery.items.length === 3);
      ok('stored device-locally', JSON.stringify(storeGet('fl4_recipeHide_grocery')) === '["Cups"]', localStorage.getItem('fl4_recipeHide_grocery'));

      _listSearchQuery = 'rasp'; renderList();
      ok('search finds a hidden item', document.getElementById('listContent').textContent.indexOf('Raspberries') !== -1);
      _listSearchQuery = ''; renderList();

      hideBtn('Cups').click();
      ok('Show brings them back', document.getElementById('listContent').textContent.indexOf('Raspberries') !== -1 && elListBadge.textContent === '3', elListBadge.textContent);

      // Two recipes: the hide-all row appears and toggles both.
      listData.grocery.items.push({ id: 4, name: 'Flour', catId: 'other', done: false, recipe: 'Bread', updated: 1, added: 1 });
      renderList();
      var all = document.querySelector('#listContent .recipe-hideall-btn');
      ok('2+ recipes: hide-all row shown', all && all.textContent === 'Hide all recipe items');
      all.click();
      ok('hide all hides every recipe item', elListBadge.textContent === '1' && /3 recipe items hidden/.test(document.getElementById('listContent').textContent), elListBadge.textContent);
      all = document.querySelector('#listContent .recipe-hideall-btn');
      ok('hide-all turns into show-all', all && all.textContent === 'Show all recipe items');
      all.click();
      ok('show all restores every item', elListBadge.textContent === '4', elListBadge.textContent);

      // A tag no longer on the list is pruned, so a later re-add starts visible.
      hideBtn('Bread').click();
      listData.grocery.items = listData.grocery.items.filter(function(x){ return x.recipe !== 'Bread'; });
      renderList();
      ok('stale tag pruned from storage', JSON.stringify(storeGet('fl4_recipeHide_grocery')) === '[]', localStorage.getItem('fl4_recipeHide_grocery'));

      // Codex on #316: a hidden recipe whose items were all ticked while the
      // list was off-screen (so never pruned) shows again when re-added.
      listData.grocery.items.forEach(function(x){ if (x.recipe === 'Cups') x.done = true; });
      storeSet('fl4_recipeHide_grocery', ['Cups']);
      addRecipeToGroceries({ name: 'Cups', ingredients: [{ name: 'Raspberries' }, { name: 'Coconut oil' }] }, 1, true);
      ok('re-adding a recipe un-hides it', JSON.stringify(storeGet('fl4_recipeHide_grocery')) === '[]', localStorage.getItem('fl4_recipeHide_grocery'));

      localStorage.removeItem('fl4_recipeHide_grocery');
      _listSearchQuery = savedSearch;
      return {pass:pass, fail:fail};
    })()`);
    return result;
  },
};

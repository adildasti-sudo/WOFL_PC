/* Builds what "Publish to all users" sends: the list already published, plus one user's
   team and categories. Nothing is dropped unless the admin unticks it. */
(function () {
  const key = (s) => String(s || '').trim().toLowerCase();

  // Published members keep their uid, so account links and float limits stay attached.
  function team(published, source, added) {
    const out = [], seen = new Set(), ids = new Set();
    [...(published || []).map((m) => [m, false]), ...(source || []).map((m) => [m, true]), ...(added || []).map((m) => [m, true])]
      .forEach(([m, isNew]) => {
        // Published members are all kept, even two with one name; a new one must be a new name.
        if (!m || !key(m.name) || ids.has(m.uid) || (isNew && seen.has(key(m.name)))) return;
        seen.add(key(m.name)); ids.add(m.uid);
        out.push({ member: { ...m, role: m.role || '' }, isNew });
      });
    return out;
  }

  function categories(published, source) {
    const out = new Map();
    (published || []).forEach((c) => {
      if (c && key(c.name)) out.set(key(c.name), { name: c.name, subcategories: [...(c.subcategories || [])], inactive: !!c.inactive, isNew: false });
    });
    (source || []).forEach((c) => {
      if (!c || !key(c.name)) return;
      const have = out.get(key(c.name));
      if (!have) return out.set(key(c.name), { name: c.name, subcategories: [...(c.subcategories || [])], inactive: !!c.inactive, isNew: true });
      const names = new Set(have.subcategories.map(key));
      (c.subcategories || []).forEach((s) => { if (!names.has(key(s))) { names.add(key(s)); have.subcategories.push(s); } });
    });
    return [...out.values()];
  }

  // ticks: name -> true/false for the boxes the admin changed. An unticked published category
  // becomes inactive (past entries keep it); an unticked new one is simply not published.
  function chosenCategories(list, ticks) {
    return list.flatMap((c) => {
      const on = ticks.has(c.name) ? ticks.get(c.name) : !c.inactive;
      if (!on && c.isNew) return [];
      return [{ name: c.name, subcategories: c.subcategories, ...(!on && { inactive: true }) }];
    });
  }

  const api = { team, categories, chosenCategories };
  if (typeof window !== 'undefined') window.woflPublish = api;
  if (typeof module !== 'undefined') module.exports = api;
})();

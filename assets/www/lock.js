/* PIN lock: asked on opening, and after a minute in the background. */
(() => {
  const KEY = 'wofl-pin';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (_) { return null; } };
  const hash = async (pin, salt) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + pin)))].join('.');
  const box = document.createElement('dialog');
  box.id = 'pinLock'; box.className = 'pin-lock';
  box.innerHTML = '<form class="field" novalidate><label for="pinEntry">Enter your PIN</label><input id="pinEntry" type="password" inputmode="numeric" maxlength="6" autocomplete="off"><p class="field-hint" role="status"></p><button class="btn btn-primary btn-block">Unlock</button><p class="field-hint">Forgot it? Clear this app’s data in phone or browser settings, then sign in again. Entries not yet synced will be lost.</p></form>';
  document.body.append(box);
  const [input, msg] = [box.querySelector('input'), box.querySelector('[role=status]')];
  let locked = false, tries = 0, waitUntil = 0, hiddenAt = 0;
  const lock = () => { if (!read()) return; locked = true; input.value = msg.textContent = ''; if (!box.open) box.showModal(); };
  box.addEventListener('close', () => { if (locked) box.showModal(); });
  box.addEventListener('cancel', (e) => e.preventDefault());
  box.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (Date.now() < waitUntil) { msg.textContent = 'Too many tries. Wait 30 seconds.'; return; }
    const saved = read();
    if (!saved || await hash(input.value, saved.salt) === saved.hash) { locked = false; tries = 0; box.close(); return; }
    if (++tries % 5 === 0) waitUntil = Date.now() + 30000;
    msg.textContent = 'Wrong PIN.'; input.value = '';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > 60000) lock();
  });
  window.woflPin = {
    isSet: () => !!read(),
    async set(pin) { const salt = crypto.randomUUID(); localStorage.setItem(KEY, JSON.stringify({ salt, hash: await hash(pin, salt) })); },
    async remove(pin) { const s = read(); if (!s || await hash(pin, s.salt) !== s.hash) return false; localStorage.removeItem(KEY); return true; }
  };
  lock();
})();

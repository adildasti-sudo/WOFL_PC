/* Admin: Cash Desk tab. It runs in its own frame, with its own database and sign-in. */
(function () {
  const frame = document.getElementById('cashDeskFrame');
  document.querySelectorAll('[data-adm-view="cashdesk"]').forEach(b => b.addEventListener('click', () => {
    if (!frame.getAttribute('src')) frame.src = './cashdesk/index.html';
  }));
  // Signing out of Admin also closes Cash Desk on this device.
  document.getElementById('admSignOut').addEventListener('click', () => {
    try { localStorage.removeItem('wofl-cashdesk-auth'); } catch (_) {}
    frame.removeAttribute('src');
  });
})();

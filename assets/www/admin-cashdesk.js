/* Admin: Cash Desk opens as its own full page, with its own database and sign-in. */
(function () {
  document.querySelectorAll('[data-cashdesk]').forEach(b => b.addEventListener('click', () => { location.href = './cashdesk/index.html'; }));
  // Signing out of Admin also closes Cash Desk on this device.
  document.getElementById('admSignOut').addEventListener('click', () => {
    try { localStorage.removeItem('wofl-cashdesk-auth'); } catch (_) {}
  });
})();

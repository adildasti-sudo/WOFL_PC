/* ==========================================================================
   Cloud backup settings — fill in the two values from your Supabase project:
   Dashboard -> Project Settings -> API  (Project URL, and the "anon" public key).

   The anon key is meant to sit inside the app. What protects your data is the
   login plus the access rules from supabase/schema.sql — never paste the
   "service_role" key here.

   Leave url/anonKey empty to keep using the app as a local-only tracker.
   ========================================================================== */
window.WOFL_CLOUD = {
  url: 'https://lnlfvkoqgtpqlbsdspwr.supabase.co',          // e.g. 'https://abcdxyzcompany.supabase.co'
  anonKey: 'sb_publishable_NZ-hrbGPQT04UQP9DxtrzA_RqY9TKkd',      // e.g. 'eyJhbGciOi...'

  allowSignUp: true,        // staff can create their own account with the company sign-up code
  webAppUrl: 'https://adildasti-sudo.github.io/WOFL_PC/',  // public address of the web app; password-reset emails sent from the Android app link here
  loginDomain: '',          // optional: e.g. 'wofl.ae' lets staff type just "adil" instead of an email
  receiptTargetKB: 140,     // balance storage use with small-print receipt readability
  receiptMaxSide: 2000      // longest side in pixels
};

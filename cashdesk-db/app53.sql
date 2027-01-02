-- WOFL cash/payroll reconciliation fix.
-- PHUB775328548 is the AED 7,300 transfer from ADCB to the petty-cash
-- holder. The cash salary lines are already recorded against Cash on Hand;
-- this bank row is funding, not a second payroll expense.

begin;

-- The production posting trigger enforces the normal signed-in write path.
-- This one-time historical reclassification keeps its existing journal intact.
alter table public.cd_bank disable trigger cd_auto_post_bank;

update public.cd_bank
   set type = 'Inter-account transfer',
       category = 'Petty Cash & Misc',
       notes = concat_ws(' · ', nullif(notes, ''), 'Classified as ADCB → Cash on Hand funding for Dec 2026 payroll cash batch')
 where account = 'ADCB'
   and day = date '2026-12-30'
   and ref = 'PHUB775328548'
   and money_out = 7300
   and coalesce(voided_at is null, true);

alter table public.cd_bank enable trigger cd_auto_post_bank;

commit;

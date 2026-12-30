-- WPS salary file: ADCB needs the company IBAN on the SCR line.
-- PETTY CASH project, after phase22.sql. Safe to re-run.
alter table public.pay_employers add column if not exists iban text;

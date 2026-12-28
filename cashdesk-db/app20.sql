-- Variance lines kept with each aggregator statement. Run in the CASH DESK project. Safe to re-run.
alter table public.cd_statements add column if not exists variances jsonb not null default '[]';

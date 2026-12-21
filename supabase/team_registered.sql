-- Run once in Supabase SQL Editor after audit_followup.sql. Safe to re-run.
-- Marks each published team member as "registered" when they are linked to an
-- approved app account, so the Team tab can show only registered people.
create or replace function public.published_company_settings()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'team', coalesce((
      select jsonb_agg(
        m || jsonb_build_object('registered', exists(
          select 1
          from public.employee_account_links l
          join public.profiles p on p.user_id = l.linked_user_id and p.approved
          where l.employee_uid::text = m->>'uid'
        ))
      )
      from jsonb_array_elements(c.team) m
    ), '[]'::jsonb),
    'categories', c.categories,
    'policies', coalesce(c.policies, '{}'::jsonb) - 'float_limits',
    'updated_at', c.updated_at
  )
  from public.company c
  where c.id = 1 and public.is_approved()
$$;
revoke all on function public.published_company_settings() from public, anon;
grant execute on function public.published_company_settings() to authenticated;

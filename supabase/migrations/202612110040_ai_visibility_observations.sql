-- Prepared only. Apply after review; this migration has not been run on production.
create table if not exists public.ai_visibility_observations (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('chatgpt','perplexity','gemini','copilot')),
  question_number integer not null check (question_number between 1 and 52),
  question text not null check (char_length(btrim(question)) between 5 and 500),
  searched_at date not null check (searched_at <= current_date),
  search_mode text not null check (char_length(btrim(search_mode)) between 2 and 120),
  hilltop_mentioned boolean not null default false,
  hilltop_cited boolean not null default false,
  cited_url text check (char_length(cited_url) <= 500),
  pam_golding_mentioned boolean not null default false,
  homes_platinum_mentioned boolean not null default false,
  broadleaf_homes_mentioned boolean not null default false,
  evidence text not null check (char_length(btrim(evidence)) between 5 and 2000),
  recorded_by uuid not null references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint citation_requires_evidence check (
    not hilltop_cited or (hilltop_mentioned and cited_url ~* '^https://(www\.)?hilltopproperties\.co\.zm(/|$)')
  )
);
create index if not exists ai_visibility_observations_searched_at_idx
  on public.ai_visibility_observations (searched_at desc);
alter table public.ai_visibility_observations enable row level security;
revoke all on public.ai_visibility_observations from public, anon, authenticated;
grant select, insert on public.ai_visibility_observations to authenticated;
create policy ai_visibility_admin_read on public.ai_visibility_observations
  for select to authenticated using (public.is_admin());
create policy ai_visibility_admin_insert on public.ai_visibility_observations
  for insert to authenticated with check (public.is_admin() and recorded_by = auth.uid());

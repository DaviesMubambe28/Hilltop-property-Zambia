-- Prepared only. Requires editorial workflow review before application.
alter table public.articles
  add column if not exists review_status text not null default 'draft'
    check (review_status in ('draft','in_review','approved','changes_requested')),
  add column if not exists reviewed_by uuid references public.profiles(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists source_references jsonb not null default '[]'::jsonb
    check (jsonb_typeof(source_references) = 'array'),
  add column if not exists related_property_slugs text[] not null default '{}';

-- Existing published records are retained. New or edited publication requires
-- an explicit reviewer and review date; no article is published by this migration.
create or replace function public.require_reviewed_article_publication()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_published then
    if tg_op = 'INSERT' then
      if new.review_status <> 'approved' or new.reviewed_by is null or new.reviewed_at is null then
        raise exception 'article requires editorial approval before publication' using errcode = '23514';
      end if;
    elsif old.is_published is distinct from new.is_published
       or old.body is distinct from new.body or old.title is distinct from new.title then
      if new.review_status <> 'approved' or new.reviewed_by is null or new.reviewed_at is null
         or (old.body is distinct from new.body or old.title is distinct from new.title)
            and new.reviewed_at is not distinct from old.reviewed_at then
        raise exception 'article requires editorial approval before publication' using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists require_reviewed_article_publication on public.articles;
create trigger require_reviewed_article_publication before insert or update on public.articles
for each row execute function public.require_reviewed_article_publication();

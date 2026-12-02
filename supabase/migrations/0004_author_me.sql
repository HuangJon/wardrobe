-- Who wrote a reply or a finding: 'me' instead of a personal name, so no name is in the code.
alter table public.handoffs drop constraint if exists handoffs_author_check;
alter table public.observations drop constraint if exists observations_author_check;
update public.handoffs set author = 'me' where author not in ('chatgpt', 'claude', 'me');
update public.observations set author = 'me' where author not in ('chatgpt', 'claude', 'me');
alter table public.handoffs add constraint handoffs_author_check check (author in ('chatgpt', 'claude', 'me'));
alter table public.observations add constraint observations_author_check check (author in ('chatgpt', 'claude', 'me'));

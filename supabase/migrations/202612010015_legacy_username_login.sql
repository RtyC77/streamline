-- Resolve account identifiers only from the sign-in Edge Function.
revoke execute on function public.username_login_email(text) from public,anon,authenticated;

create or replace function public.username_login_email(p_username text) returns text
language sql stable security definer set search_path='' as $$
  select u.email from public.profiles p join auth.users u using(id)
  where lower(p.username)=lower(btrim(p_username)) and not u.is_anonymous;
$$;
grant execute on function public.username_login_email(text) to service_role;

notify pgrst,'reload schema';

create function public.username_login_email(p_username text) returns text
language sql stable security definer set search_path='' as $$
  select u.email from public.profiles p join auth.users u using(id)
  where lower(p.username)=lower(btrim(p_username))
    and u.raw_app_meta_data->>'streamlite_login'='username'
    and u.email ~ '^u[0-9a-f]{32}@accounts\.streamlite\.invalid$';
$$;
revoke execute on function public.username_login_email(text) from public,anon,authenticated,service_role;
grant execute on function public.username_login_email(text) to anon,authenticated;

create function public.registration_username_taken(p_username text) returns boolean
language sql stable security definer set search_path='' as $$
  select lower(btrim(p_username))='rod' or exists (
    select 1 from public.profiles p where lower(p.username)=lower(btrim(p_username))
  );
$$;
revoke execute on function public.registration_username_taken(text) from public,anon,authenticated,service_role;
grant execute on function public.registration_username_taken(text) to service_role;

create function public.set_room_capacity(p_room uuid,p_client uuid,p_max_members integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare room public.rooms;
begin
  -- touch validates the session and locks the same room row used by admission.
  perform private.touch(p_room,p_client);
  select * into strict room from public.rooms where id=p_room;
  if room.created_by is distinct from auth.uid() then
    raise exception 'Somente o criador pode alterar o limite de pessoas.' using errcode='42501';
  end if;
  if p_max_members is null or p_max_members not between 2 and 8 then
    raise exception 'Escolha um limite de 2 a 8 pessoas.';
  end if;
  if p_max_members=room.max_members then return private.snapshot(p_room); end if;
  if (select count(*) from public.room_members where room_id=p_room and last_seen>now()-interval '60 seconds')>p_max_members then
    raise exception 'O limite precisa comportar as pessoas que já estão na sala.';
  end if;
  update public.rooms set max_members=p_max_members where id=p_room;
  perform realtime.send('{}'::jsonb,'state-changed',
    'room:'||p_room::text||':'||room.channel_epoch::text||':user:'||room.created_by::text,true);
  return private.snapshot(p_room);
end; $$;
revoke execute on function public.set_room_capacity(uuid,uuid,integer) from public,anon;
grant execute on function public.set_room_capacity(uuid,uuid,integer) to authenticated;

notify pgrst,'reload schema';

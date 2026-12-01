create function public.staff_delete_user(p_id uuid, p_email text, p_version bigint) returns void
language plpgsql security definer set search_path='' as $$
declare actor public.profiles; target public.profiles; affected record;
begin
  perform pg_advisory_xact_lock(1837106112,11);
  perform private.staff_role();
  select * into actor from public.profiles where id=auth.uid();
  select * into target from public.profiles where id=p_id for update;
  if not found or target.role<>'user' or p_id=actor.id then
    raise exception 'Só é possível remover contas de usuários comuns.' using errcode='42501';
  end if;
  if target.version is distinct from p_version then
    raise exception 'A conta foi alterada. Atualize a lista e tente novamente.';
  end if;

  perform 1 from auth.users where id=p_id and email=p_email and not is_anonymous for update;
  if not found then
    raise exception 'A conta foi alterada. Atualize a lista e tente novamente.';
  end if;

  for affected in
    select r.id,r.channel_epoch from public.rooms r join public.room_members m on m.room_id=r.id
    where m.user_id=p_id and r.created_by<>p_id order by r.id for update of r
  loop
    delete from public.room_members where room_id=affected.id and user_id=p_id;
    update public.rooms set channel_epoch=gen_random_uuid() where id=affected.id;
    perform realtime.send('{}'::jsonb,'state-changed',
      'room:'||affected.id::text||':'||affected.channel_epoch::text||':user:'||p_id::text,true);
  end loop;

  -- Auth and StreamLite foreign keys remove the sessions, profile and owned rooms.
  delete from auth.users where id=p_id;
  insert into public.admin_audit_logs(actor_id,target_id,actor_name,target_name,action,previous_state,new_state)
  values(actor.id,p_id,actor.username,target.username,'delete_user',
    jsonb_build_object('status',target.status,'can_create_rooms',target.can_create_rooms),
    '{"deleted":true}'::jsonb);
end; $$;

revoke execute on function public.staff_delete_user(uuid,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.staff_delete_user(uuid,text,bigint) to authenticated;

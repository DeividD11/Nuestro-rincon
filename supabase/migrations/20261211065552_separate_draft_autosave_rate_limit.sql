begin;

alter table public.app_api_rate_limit_buckets
  drop constraint if exists app_api_rate_limit_buckets_action_group_check;

alter table public.app_api_rate_limit_buckets
  add constraint app_api_rate_limit_buckets_action_group_check
  check (action_group in ('letter_list', 'read', 'write', 'security', 'draft'));

create or replace function public.consume_app_api_rate_limit(
  p_user_id uuid,
  p_session_id uuid,
  p_action_group text,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $function$
declare
  v_limit integer;
  v_count integer;
  v_bucket timestamptz;
  v_retry integer;
begin
  if p_user_id is null or p_session_id is null or p_now is null
     or p_action_group not in ('letter_list', 'read', 'write', 'security', 'draft') then
    return jsonb_build_object('allowed', false, 'reason', 'invalid');
  end if;

  case p_action_group
    when 'letter_list' then v_limit := 45;
    when 'read' then v_limit := 120;
    when 'write' then v_limit := 30;
    when 'security' then v_limit := 8;
    when 'draft' then v_limit := 90;
    else return jsonb_build_object('allowed', false, 'reason', 'invalid');
  end case;

  perform 1
  from public.app_users u
  where u.id = p_user_id and u.status = 'active';
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'user_invalid');
  end if;

  perform 1
  from public.user_sessions s
  where s.id = p_session_id and s.user_id = p_user_id
    and s.revoked_at is null
    and s.idle_expires_at > p_now
    and s.absolute_expires_at > p_now
    and s.access_expires_at > p_now
  for update;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'session_invalid');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'app-api-rate-limit:' || p_user_id::text || ':' || p_action_group, 0
  ));

  v_bucket := date_trunc('minute', p_now);
  insert into public.app_api_rate_limit_buckets(user_id, action_group, bucket_start, request_count, updated_at)
  values (p_user_id, p_action_group, v_bucket, 1, p_now)
  on conflict (user_id, action_group, bucket_start)
  do update set request_count = public.app_api_rate_limit_buckets.request_count + 1,
                updated_at = excluded.updated_at
  returning request_count into v_count;

  delete from public.app_api_rate_limit_buckets
  where user_id = p_user_id and bucket_start < p_now - interval '48 hours';

  v_retry := greatest(1, ceil(extract(epoch from (v_bucket + interval '1 minute' - p_now)))::integer);
  return jsonb_build_object(
    'allowed', v_count <= v_limit,
    'limit', v_limit,
    'remaining', greatest(0, v_limit - v_count),
    'retry_after_seconds', case when v_count > v_limit then v_retry else 0 end
  );
end;
$function$;

revoke all on function public.consume_app_api_rate_limit(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.consume_app_api_rate_limit(uuid, uuid, text, timestamptz) to service_role;

comment on column public.app_api_rate_limit_buckets.action_group is
  'Rate-limit group; draft is isolated from general writes and allows a bounded 90 requests per user per minute for autosave synchronization.';

commit;

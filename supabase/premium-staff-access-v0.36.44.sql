CREATE OR REPLACE FUNCTION public.premium_request_check(p_bill_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_check_id uuid;
  v_processing_status text;
  v_customer_status text;
  v_screening_status text;
  v_reasons jsonb;
  v_analysis_timestamp timestamptz;
  v_subscription_status text;
  v_plan_code text;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_trial_check_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'premium_auth_required' using errcode = '42501';
  end if;

  if not public.premium_has_service_access() then
    raise exception 'premium_service_access_required' using errcode = '42501';
  end if;

  if p_bill_id is null then
    raise exception 'premium_bill_not_found' using errcode = 'P0002';
  end if;

  -- Serializza anche richieste concorrenti su bollette diverse dello stesso trial.
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 1));
  perform pg_advisory_xact_lock(hashtextextended(p_bill_id::text, 0));

  select
    subscription.status,
    subscription.plan_code,
    coalesce(subscription.current_period_start, subscription.created_at),
    subscription.current_period_end
  into v_subscription_status, v_plan_code, v_period_start, v_period_end
  from public.premium_subscriptions subscription
  where subscription.user_id = v_user_id
    and subscription.status in ('trialing', 'active')
    and (subscription.current_period_end is null or subscription.current_period_end > now())
  order by subscription.created_at desc
  limit 1;

  if not found then
    raise exception 'premium_service_access_required' using errcode = '42501';
  end if;

  select bill.processing_status, bill.customer_status, bill.automatic_screening_status, bill.automatic_screening_reasons, coalesce(bill.updated_at, bill.automatic_screened_at, bill.created_at)
  into v_processing_status, v_customer_status, v_screening_status, v_reasons, v_analysis_timestamp
  from public.premium_bills bill
  where bill.id = p_bill_id
    and bill.user_id = v_user_id
    and bill.deleted_at is null
  for update;

  if not found then
    raise exception 'premium_bill_not_found' using errcode = 'P0002';
  end if;

  select check_record.id
  into v_check_id
  from public.premium_checks check_record
  where check_record.bill_id = p_bill_id
    and check_record.user_id = v_user_id
    and check_record.status <> 'canceled'
  order by check_record.created_at desc
  limit 1;

  if v_check_id is not null then
    return v_check_id;
  end if;

  if not coalesce((
    (v_processing_status = 'completed' and (
      (v_screening_status = 'review_recommended' and v_customer_status = 'anomaly_found')
      or (v_screening_status = 'inconclusive' and v_customer_status = 'more_info_required' and exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(v_reasons) = 'array' then v_reasons else '[]'::jsonb end) r
        where (lower(btrim(coalesce(r->>'trafficLight',''))) = 'red' or lower(btrim(coalesce(r->>'severity',''))) = 'high')
        and not starts_with(lower(btrim(coalesce(r->>'code',''))), 'storico_consumi_')
        and lower(btrim(coalesce(r->>'code',''))) <> 'offerta_letta_non_verificata_catalogo'
        and not starts_with(lower(btrim(coalesce(r->>'code',''))), 'comparison_precision_limited_')
        and not starts_with(lower(btrim(coalesce(r->>'code',''))), 'coerenza_comparison_precision_limited_')
      ))
    ))
    or v_screening_status = 'failed' or v_processing_status = 'failed'
    or (v_analysis_timestamp <= now() - interval '90 seconds' and (
      v_screening_status = 'running' or v_processing_status in ('queued','analyzing')
      or (v_screening_status in ('pending','not_run') and v_processing_status in ('uploaded','ready_for_review'))
    ))
  ), false) then
    raise exception 'premium_bill_not_requestable' using errcode = 'P0001';
  end if;

  if v_subscription_status = 'trialing' and v_plan_code = 'premium-beta' then
    select count(*)
    into v_trial_check_count
    from public.premium_checks check_record
    where check_record.user_id = v_user_id
      and check_record.created_at >= v_period_start
      and (v_period_end is null or check_record.created_at < v_period_end);

    if v_trial_check_count >= 1 then
      raise exception 'premium_trial_staff_limit_reached' using errcode = 'P0001';
    end if;
  end if;

  insert into public.premium_checks (
    bill_id,
    user_id,
    status,
    outcome,
    summary,
    customer_message
  )
  values (
    p_bill_id,
    v_user_id,
    'pending',
    'pending',
    '',
    ''
  )
  returning id into v_check_id;

  insert into public.premium_consents (
    user_id,
    consent_type,
    version,
    granted,
    source,
    proof
  )
  values (
    v_user_id,
    'remote_review',
    'premium-trial-limits-v0.36.5',
    true,
    'premium_app',
    jsonb_build_object(
      'bill_id', p_bill_id,
      'check_id', v_check_id,
      'automatic_screening_status', v_screening_status,
      'traffic_light', case when v_screening_status in ('review_recommended','inconclusive') then 'red' else 'yellow' end,
      'subscription_status', v_subscription_status,
      'plan_code', v_plan_code
    )
  );

  update public.premium_bills
  set
    processing_status = 'queued',
    customer_status = 'awaiting_review',
    updated_at = now()
  where id = p_bill_id
    and user_id = v_user_id;

  return v_check_id;
end;
$function$

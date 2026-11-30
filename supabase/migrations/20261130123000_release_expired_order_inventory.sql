-- ============================================================
-- Libera el cupo de las órdenes que vencen por tiempo
-- ============================================================
-- Causa del problema: auto_reject_expired_orders() pasaba las
-- órdenes de 'pending' a 'rejected' sin restar ticket_types.sold.
-- El job de 6 horas hacía lo mismo con 'cancelled'. Por eso el
-- contador de disponibles quedaba bloqueado.
--
-- Esta migración:
--   1. Hace que el rechazo automático libere el cupo.
--   2. Hace idempotente la cancelación del cliente (sin doble resta).
--   3. Hace que el job de 6 horas también libere el cupo.
--   4. Evita que admin_reject_order reste dos veces.
--   5. Reemplaza el job de 6 horas y quita el job duplicado de 5 min.
-- ============================================================

-- 1) Rechazo automático de pendientes vencidas, liberando cupo
create or replace function public.auto_reject_expired_orders()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  with expired as (
    update public.orders
    set status = 'rejected',
        rejection_reason = 'Tiempo de compra expirado (10 minutos)'
    where status = 'pending'
      and created_at < now() - interval '10 minutes'
    returning ticket_type_id, quantity
  ),
  released as (
    select ticket_type_id, sum(quantity)::int as quantity
    from expired
    group by ticket_type_id
  )
  update public.ticket_types tt
  set sold = greatest(tt.sold - released.quantity, 0)
  from released
  where tt.id = released.ticket_type_id;
end;
$$;

-- 2) Cancelación del cliente idempotente.
--    Si otro proceso ya la procesó, no vuelve a restar sold.
create or replace function public.cancel_order_by_customer(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_cancelled_id uuid;
  v_current_status public.order_status;
begin
  select * into v_order
  from public.orders
  where access_token = p_token;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_order.status in ('verified', 'checked_in', 'completed', 'rejected') then
    return jsonb_build_object(
      'status', 'already_processed',
      'current_status', v_order.status
    );
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('status', 'already_cancelled');
  end if;

  -- El filtro de estado evita una doble resta si otro proceso
  -- (por ejemplo el cron de expiración) cambió la orden a la vez.
  update public.orders
  set status = 'cancelled'
  where id = v_order.id
    and status in ('pending', 'payment_uploaded')
  returning id into v_cancelled_id;

  if v_cancelled_id is null then
    select status into v_current_status
    from public.orders
    where id = v_order.id;

    return jsonb_build_object(
      'status', 'already_processed',
      'current_status', v_current_status
    );
  end if;

  update public.ticket_types
  set sold = greatest(sold - v_order.quantity, 0)
  where id = v_order.ticket_type_id;

  return jsonb_build_object(
    'status', 'cancelled',
    'code', v_order.code
  );
end;
$$;

-- 3) Cancelación de órdenes viejas (job de 6 horas) liberando cupo
create or replace function public.cancel_stale_orders()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  with stale as (
    update public.orders
    set status = 'cancelled'
    where status in ('pending', 'payment_uploaded')
      and created_at < now() - interval '6 hours'
    returning ticket_type_id, quantity
  ),
  released as (
    select ticket_type_id, sum(quantity)::int as quantity
    from stale
    group by ticket_type_id
  )
  update public.ticket_types tt
  set sold = greatest(tt.sold - released.quantity, 0)
  from released
  where tt.id = released.ticket_type_id;
end;
$$;

-- 4) admin_reject_order sin doble resta y sin reprocesar
create or replace function public.admin_reject_order(p_order_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_rejected_id uuid;
begin
  if not public.is_staff() then raise exception 'NOT_STAFF'; end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  if v_order.status in ('checked_in', 'cancelled', 'rejected') then
    raise exception 'ORDER_ALREADY_PROCESSED';
  end if;

  update public.orders
  set status = 'rejected',
      rejection_reason = btrim(p_reason)
  where id = p_order_id
    and status in ('pending', 'payment_uploaded', 'verified')
  returning id into v_rejected_id;

  if v_rejected_id is null then
    raise exception 'ORDER_ALREADY_PROCESSED';
  end if;

  update public.ticket_types
  set sold = greatest(sold - v_order.quantity, 0)
  where id = v_order.ticket_type_id;

  return jsonb_build_object('id', p_order_id, 'status', 'rejected');
end;
$$;

-- 5) Reemplazar el job de 6 horas para que use la función nueva
select cron.unschedule('stuffa-cancel-stale-orders')
where exists (
  select 1 from cron.job where jobname = 'stuffa-cancel-stale-orders'
);

select cron.schedule(
  'stuffa-cancel-stale-orders',
  '0 */6 * * *',
  'select public.cancel_stale_orders();'
);

-- 6) Quitar el job duplicado: el de 1 minuto ya hace el trabajo
select cron.unschedule('auto-reject-orders-every-5-minutes')
where exists (
  select 1 from cron.job where jobname = 'auto-reject-orders-every-5-minutes'
);

-- 7) Limpieza de la migración anterior (no llegó a aplicarse)
drop function if exists public.expire_stale_pending_orders(integer);

select cron.unschedule('expire-stale-pending-orders')
where exists (
  select 1 from cron.job where jobname = 'expire-stale-pending-orders'
);

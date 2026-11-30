-- ============================================================
-- Expira órdenes pendientes y libera las entradas reservadas
-- ============================================================
-- Requisito: habilitar la extensión `pg_cron` en
-- Dashboard → Database → Extensions → pg_cron.
--
-- Las órdenes con pago subido (`payment_uploaded`) NO se tocan:
-- solo se cancelan las que siguen en `pending` pasado el límite.
-- ============================================================

-- 1) Función de limpieza
create or replace function public.expire_stale_pending_orders(
  p_minutes integer default 10
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_count integer := 0;
begin
  for v_order in
    select access_token
    from public.orders
    where status = 'pending'
      and created_at < now() - make_interval(mins => p_minutes)
  loop
    begin
      -- Misma ruta que usa el botón "Cancelar compra":
      -- cancela la orden y libera la entrada en el contador.
      perform public.cancel_order_by_customer(v_order.access_token);
      v_count := v_count + 1;
    exception
      when others then
        raise warning 'expire_stale_pending_orders: %', sqlerrm;
    end;
  end loop;

  return v_count;
end;
$$;

-- Solo el cron (postgres/service_role) puede ejecutarla
revoke all on function public.expire_stale_pending_orders(integer) from public;
grant execute on function public.expire_stale_pending_orders(integer) to service_role;

-- 2) Índice para que la búsqueda de pendientes vencidas sea barata
create index if not exists orders_pending_created_at_idx
  on public.orders (created_at)
  where status = 'pending';

-- 3) Programación cada minuto (idempotente)
select cron.unschedule('expire-stale-pending-orders')
where exists (
  select 1 from cron.job where jobname = 'expire-stale-pending-orders'
);

select cron.schedule(
  'expire-stale-pending-orders',
  '* * * * *',
  'select public.expire_stale_pending_orders(10);'
);

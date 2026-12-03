do $$ declare d text; begin
  d := pg_get_functiondef('public.tg_orders_loyalty()'::regprocedure);
  d := replace(d, $x$if new.status <> 'completed' or old.status = 'completed' then return new; end if;$x$,
                  $x$if new.status <> 'completed' or (tg_op = 'UPDATE' and old.status = 'completed') then return new; end if;$x$);
  execute d;
end $$;
-- POS sales are created already completed; the order lines are added after the order row, so count them once the total is set
create trigger orders_loyalty_pos after update of total on public.orders for each row
  when (new.status = 'completed' and new.order_type = 'counter' and old.total = 0 and new.total > 0)
  execute function public.tg_orders_loyalty();

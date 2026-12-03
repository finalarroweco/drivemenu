do $$ declare d text; begin
  d := pg_get_functiondef('public.tg_orders_loyalty()'::regprocedure);
  d := replace(d, $x$(tg_op = 'UPDATE' and old.status = 'completed')$x$, $x$(tg_op = 'UPDATE' and old.status = 'completed' and tg_name <> 'orders_loyalty_pos')$x$);
  execute d;
end $$;

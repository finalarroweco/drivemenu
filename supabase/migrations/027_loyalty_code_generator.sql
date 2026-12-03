do $$ declare d text; begin
  d := pg_get_functiondef('public.tg_orders_loyalty()'::regprocedure);
  d := replace(d, $x$upper(substr(translate(encode(gen_random_bytes(8), 'base64'), '+/=0O1Il', ''), 1, 6))$x$,
                  $x$substr(translate(upper(replace(gen_random_uuid()::text, '-', '')), '01', ''), 1, 6)$x$);
  execute d;
end $$;

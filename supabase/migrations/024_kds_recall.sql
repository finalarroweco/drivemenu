-- Kitchen screen: "recall" puts a ticket that was marked ready by mistake back to preparing.
do $$
declare d text; anchor text := 'elsif p_action = ''complete'' and o.check_open';
begin
  d := pg_get_functiondef('public.staff_update_order(uuid,text,integer,text)'::regprocedure);
  if position('p_action = ''recall''' in d) > 0 then return; end if;
  if position(anchor in d) = 0 then raise exception 'anchor missing'; end if;
  d := replace(d, anchor, 'elsif p_action = ''recall'' and o.status = ''ready'' then' || chr(10) ||
    '    update public.orders set status = ''preparing'', ready_at = null where id = o.id;' || chr(10) || '  ' || anchor);
  execute d;
end $$;

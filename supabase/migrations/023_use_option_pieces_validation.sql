do $$
declare f regprocedure; d text; k int;
begin
  foreach f in array array['public.place_order(text,jsonb,jsonb)'::regprocedure, 'public.pos_create_order'::regproc::regprocedure, 'public.check_insert_items(uuid,uuid,jsonb,boolean,integer)'::regprocedure] loop
    d := pg_get_functiondef(f);
    continue when position('check_option_pieces' in d) > 0;
    k := (length(d) - length(replace(d, 'v_extra := 0; v_snap := ''[]''::jsonb;', ''))) / length('v_extra := 0; v_snap := ''[]''::jsonb;');
    if k <> 1 then raise exception 'anchor count % in %', k, f; end if;
    d := replace(d, 'v_extra := 0; v_snap := ''[]''::jsonb;', 'perform public.check_option_pieces(m.options, coalesce(v_item->''options'', ''{}''::jsonb));' || chr(10) || '    v_extra := 0; v_snap := ''[]''::jsonb;');
    execute d;
  end loop;
end $$;

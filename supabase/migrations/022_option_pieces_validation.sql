-- Server-side check for "pieces" option groups: the number of picked pieces must equal the pieces of the chosen size,
-- and a choice may carry per-size caps in choice.limits = {"<size choice id>": max}.
create or replace function public.check_option_pieces(p_groups jsonb, p_sel jsonb)
returns void language plpgsql immutable set search_path to 'public' as $$
declare g jsonb; sg jsonb; size_id text; size_ch jsonb; need int; got int; ch jsonb; lim int; cnt int;
begin
  for g in select * from jsonb_array_elements(coalesce(p_groups, '[]'::jsonb)) loop
    continue when coalesce(g->>'type', '') <> 'pieces';
    need := coalesce((g->>'pieces')::int, 0); size_id := null;
    if g ? 'count_from' then
      select x into sg from jsonb_array_elements(p_groups) x where x->>'id' = g->>'count_from';
      size_id := coalesce(p_sel->(g->>'count_from'), '[]'::jsonb)->>0;
      if sg is not null and size_id is not null then
        select c into size_ch from jsonb_array_elements(sg->'choices') c where c->>'id' = size_id;
        need := coalesce((size_ch->>'pieces')::int, need);
      end if;
    end if;
    got := jsonb_array_length(coalesce(p_sel->(g->>'id'), '[]'::jsonb));
    if got <> need then raise exception 'PIECES_COUNT:%', g->>'name_en'; end if;
    for ch in select * from jsonb_array_elements(coalesce(g->'choices', '[]'::jsonb)) loop
      continue when size_id is null or ch->'limits' is null or ch->'limits'->>size_id is null;
      lim := (ch->'limits'->>size_id)::int;
      select count(*) into cnt from jsonb_array_elements_text(coalesce(p_sel->(g->>'id'), '[]'::jsonb)) v where v = ch->>'id';
      if cnt > lim then raise exception 'PIECES_LIMIT:%', ch->>'name_en'; end if;
    end loop;
  end loop;
end $$;
grant execute on function public.check_option_pieces(jsonb, jsonb) to anon, authenticated;

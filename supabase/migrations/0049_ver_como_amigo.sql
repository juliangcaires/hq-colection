-- ---------------------------------------------------------------------------------------------
-- "Ver como amigo" (repaginação 2): o dono vê a própria vitrine como os amigos veem.
--
-- Funções novas e só de leitura, sem parâmetro de pessoa: valem sempre para `auth.uid()`, com o MESMO escopo dos
-- amigos (`perfis.escopo_amigos`) e o mesmo formato das `amigo_*`. Nenhuma função existente muda.
--
-- Atenção ao segredo do presente: as reservas ("Vou dar esse") nunca saem para o dono. `previa_itens` zera
-- `reservado` e `reservado_por_mim` em toda linha.
-- ---------------------------------------------------------------------------------------------

create or replace function previa_resumo()
returns jsonb
language sql
stable
security definer
set search_path = public, privado
as $$
  select privado.v_resumo(p.user_id, p.escopo_amigos) from perfis p where p.user_id = auth.uid()
$$;

create or replace function previa_itens(p_secao text, p_serie uuid default null, p_limite int default 60, p_offset int default 0)
returns setof vitrine_item
language plpgsql
stable
security definer
set search_path = public, privado
as $$
declare
  v_escopo text[];
  r vitrine_item;
begin
  select p.escopo_amigos into v_escopo from perfis p where p.user_id = auth.uid();
  if v_escopo is null or p_secao not in ('colecao', 'lidos', 'desejos', 'ranking', 'serie') then
    return;
  end if;
  -- `p_viewer` preenchido para o selo do melhor volume e a ordem do ranking saírem como para o amigo.
  for r in select * from privado.v_itens(auth.uid(), v_escopo, p_secao, p_serie, auth.uid(), p_limite, p_offset) loop
    r.reservado := false;
    r.reservado_por_mim := false;
    return next r;
  end loop;
end;
$$;

create or replace function previa_series(p_serie uuid default null)
returns setof vitrine_serie
language plpgsql
stable
security definer
set search_path = public, privado
as $$
declare
  v_escopo text[];
begin
  select p.escopo_amigos into v_escopo from perfis p where p.user_id = auth.uid();
  if v_escopo is null then
    return;
  end if;
  return query select * from privado.v_series(auth.uid(), v_escopo, p_serie);
end;
$$;

-- Mesmas regras de `amigo_favoritos` (0036).
create or replace function previa_favoritos()
returns table (origem text, id uuid, nome text, tipo tipo_obra, capa text, posicao int)
language plpgsql
stable
security definer
set search_path = public, privado
as $$
declare
  v_escopo text[];
begin
  select p.escopo_amigos into v_escopo from perfis p where p.user_id = auth.uid();
  if v_escopo is null then
    return;
  end if;
  return query
  select 'serie'::text, s.id, s.nome, s.tipo, s.capa, f.posicao::int
    from favoritos f
    join privado.v_series(auth.uid(), v_escopo, null) s on s.id = f.serie_id
   where f.user_id = auth.uid()
  union all
  select 'avulso'::text, i.id, i.titulo, i.tipo,
         case when i.capa_url like 'pub/%' then i.capa_url else regexp_replace(i.capa_url, '^.*/', '') end,
         f.posicao::int
    from favoritos f
    join itens i on i.id = f.item_id and i.user_id = f.user_id
   where f.user_id = auth.uid()
     and 'colecao' = any (v_escopo)
     and i.serie_id is null and i.variante_de is null and i.estado in ('comprado', 'lido')
   order by 6;
end;
$$;

revoke all on function previa_resumo() from public, anon;
revoke all on function previa_itens(text, uuid, int, int) from public, anon;
revoke all on function previa_series(uuid) from public, anon;
revoke all on function previa_favoritos() from public, anon;

grant execute on function previa_resumo() to authenticated;
grant execute on function previa_itens(text, uuid, int, int) to authenticated;
grant execute on function previa_series(uuid) to authenticated;
grant execute on function previa_favoritos() to authenticated;

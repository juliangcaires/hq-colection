-- 0038 — "a caminho": comprei (pedido em loja ou pré-venda), mas ainda não chegou
--
-- Pré-requisito: 0037 aplicada.
--
-- Desenho (decidido em 27/11/2026): o item CONTINUA `estado = 'desejo'`; o enum não muda. O que marca "a caminho" é
-- `pedido_em` preenchido. Assim nada que conta `comprado` (coleção, progresso da série, estatísticas, favoritos,
-- feed) precisa mudar: o volume só entra quando chegar ("Chegou" no app vira `comprado`).
--
--  * `pedido_em date` — data do pedido. Preenchida = a caminho (enquanto o item for desejo). Depois que chega, pode
--    continuar gravada como histórico do pedido: só vale como "a caminho" junto com `estado = 'desejo'`.
--  * `previsao_chegada date` — opcional (pré-venda é o mesmo caso, só com previsão mais longa).
--  * loja, preço pago e data de chegada já existem (`loja`, `preco`, `data_aquisicao`): reaproveitados.
--  * presentes (0014): item a caminho não pode ser reservado (`presente_marcar` recusa como se o item não existisse) e,
--    se já tinha reserva quando virou a caminho, a reserva some, sem avisar ninguém (o mesmo que `itens_limpar_presente`
--    faz quando o item deixa de ser desejo);
--  * amigos e link público: item a caminho some dos desejos (seção "desejos", desejos dentro da página da série,
--    contagem de desejos do resumo e a rota da capa). As colunas novas nunca saem para terceiros: `vitrine_item` não
--    muda de formato.
--
-- Compatibilidade: só acrescenta. Colunas novas nulas por padrão; `item_salvar` só mexe nelas quando a chave vem no
-- `p_dados` (o app antigo, que não manda a chave, não apaga a marcação). App antigo + banco novo ok.

begin;

alter table itens add column pedido_em date;
alter table itens add column previsao_chegada date;

comment on column itens.pedido_em is 'Data do pedido. Com estado = desejo, o item está "a caminho" (comprado, ainda não chegou).';
comment on column itens.previsao_chegada is 'Previsão de chegada de um item a caminho (opcional).';

-- ---------------------------------------------------------------------------------------------
-- Gravação: item_salvar (corpo da 0024) aceita pedido_em e previsao_chegada.
-- ---------------------------------------------------------------------------------------------
create or replace function item_salvar(p_id uuid, p_dados jsonb, p_tag_ids uuid[])
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_id is null then
    insert into itens (user_id, serie_id, titulo, numero_volume, tipo, isbn, estado, prioridade,
                       preco, loja, data_aquisicao, nota, critica, lido_em, edicao_id, critica_privada, variante_de, obra_chave, critica_spoiler,
                       pedido_em, previsao_chegada)
    values (
      auth.uid(),
      nullif(p_dados->>'serie_id', '')::uuid,
      p_dados->>'titulo',
      (p_dados->>'numero_volume')::numeric,
      (p_dados->>'tipo')::tipo_obra,
      nullif(p_dados->>'isbn', ''),
      (p_dados->>'estado')::estado_item,
      coalesce((p_dados->>'prioridade')::int, 0),
      (p_dados->>'preco')::numeric,
      nullif(p_dados->>'loja', ''),
      nullif(p_dados->>'data_aquisicao', '')::date,
      (p_dados->>'nota')::numeric,
      nullif(p_dados->>'critica', ''),
      nullif(p_dados->>'lido_em', '')::date,
      nullif(p_dados->>'edicao_id', '')::uuid,
      coalesce((p_dados->>'critica_privada')::boolean, false),
      nullif(p_dados->>'variante_de', '')::uuid,
      nullif(p_dados->>'obra_chave', ''),
      coalesce((p_dados->>'critica_spoiler')::boolean, false),
      nullif(p_dados->>'pedido_em', '')::date,
      nullif(p_dados->>'previsao_chegada', '')::date
    )
    returning id into v_id;
  else
    update itens set
      serie_id = nullif(p_dados->>'serie_id', '')::uuid,
      titulo = p_dados->>'titulo',
      numero_volume = (p_dados->>'numero_volume')::numeric,
      tipo = (p_dados->>'tipo')::tipo_obra,
      isbn = nullif(p_dados->>'isbn', ''),
      estado = (p_dados->>'estado')::estado_item,
      prioridade = coalesce((p_dados->>'prioridade')::int, 0),
      preco = (p_dados->>'preco')::numeric,
      loja = nullif(p_dados->>'loja', ''),
      data_aquisicao = nullif(p_dados->>'data_aquisicao', '')::date,
      nota = (p_dados->>'nota')::numeric,
      critica = nullif(p_dados->>'critica', ''),
      lido_em = nullif(p_dados->>'lido_em', '')::date,
      edicao_id = case when p_dados ? 'edicao_id' then nullif(p_dados->>'edicao_id', '')::uuid else edicao_id end,
      critica_privada = case when p_dados ? 'critica_privada' then coalesce((p_dados->>'critica_privada')::boolean, false) else critica_privada end,
      variante_de = case when p_dados ? 'variante_de' then nullif(p_dados->>'variante_de', '')::uuid else variante_de end,
      obra_chave = case when p_dados ? 'obra_chave' then nullif(p_dados->>'obra_chave', '') else obra_chave end,
      critica_spoiler = case when p_dados ? 'critica_spoiler' then coalesce((p_dados->>'critica_spoiler')::boolean, false) else critica_spoiler end,
      pedido_em = case when p_dados ? 'pedido_em' then nullif(p_dados->>'pedido_em', '')::date else pedido_em end,
      previsao_chegada = case when p_dados ? 'previsao_chegada' then nullif(p_dados->>'previsao_chegada', '')::date else previsao_chegada end
    where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception 'item_nao_encontrado';
    end if;
    delete from item_tags where item_id = v_id;
  end if;

  insert into item_tags (item_id, tag_id)
  select v_id, t from unnest(coalesce(p_tag_ids, '{}')) as t
  on conflict do nothing;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Presentes: item a caminho não se reserva (mesmo erro de item invisível: o amigo nem o vê na lista).
-- Corpo da 0014 + `pedido_em is not null`.
-- ---------------------------------------------------------------------------------------------
create or replace function presente_marcar(p_item uuid)
returns void
language plpgsql
security definer
set search_path = public, privado
as $$
declare
  v_item itens%rowtype;
  v_atual presentes%rowtype;
begin
  if auth.uid() is null then
    raise exception 'nao_autenticado';
  end if;
  select * into v_item from itens where id = p_item;
  if not found or v_item.estado <> 'desejo' or v_item.pedido_em is not null or v_item.user_id = auth.uid()
     or not privado.sao_amigos(auth.uid(), v_item.user_id)
     or not coalesce((select 'desejos' = any (p.escopo_amigos) from perfis p where p.user_id = v_item.user_id), false) then
    raise exception 'item_nao_encontrado';
  end if;
  select * into v_atual from presentes where item_id = p_item;
  if found then
    if v_atual.amigo = auth.uid() then
      return;
    end if;
    raise exception 'presente_ja_reservado';
  end if;
  insert into presentes (item_id, dono, amigo) values (p_item, v_item.user_id, auth.uid());
end;
$$;

-- Virou "a caminho" com reserva feita: a reserva some, sem avisar ninguém (a função da 0014 só apaga a reserva do item).
create trigger trg_itens_limpar_presente_a_caminho after update of pedido_em on itens
  for each row when (new.pedido_em is not null) execute function itens_limpar_presente();

-- ---------------------------------------------------------------------------------------------
-- Vitrine (amigo e link): item a caminho some dos desejos. Corpo de `privado.v_itens` da 0030.
-- ---------------------------------------------------------------------------------------------
create or replace function privado.v_itens(
  p_dono uuid, p_escopo text[], p_secao text, p_serie uuid, p_viewer uuid, p_limite int, p_offset int
)
returns setof vitrine_item
language sql
stable
security definer
set search_path = public, privado
as $$
  with base as (
    select i.*, s.nome as serie_nome
      from itens i
      left join series s on s.id = i.serie_id
     where i.user_id = p_dono
       and (
         (p_secao = 'colecao' and 'colecao' = any (p_escopo) and i.estado in ('comprado', 'lido'))
         or (p_secao = 'lidos' and 'lidos' = any (p_escopo) and i.estado = 'lido' and i.variante_de is null)
         or (p_secao = 'desejos' and 'desejos' = any (p_escopo) and i.estado = 'desejo' and i.pedido_em is null)
         or (p_secao = 'ranking' and 'ranking' = any (p_escopo) and i.estado = 'lido' and i.nota is not null and i.variante_de is null)
         or (p_secao = 'serie' and 'series' = any (p_escopo) and i.serie_id = p_serie
             and (i.estado in ('comprado', 'lido') or ('desejos' = any (p_escopo) and i.estado = 'desejo' and i.pedido_em is null)))
       )
  )
  select
    b.id,
    b.titulo,
    b.serie_id,
    b.serie_nome,
    b.numero_volume,
    b.tipo,
    case
      when p_secao in ('lidos', 'ranking') then 'lido'
      when b.estado = 'lido' and not ('lidos' = any (p_escopo)) then 'comprado'
      else b.estado::text
    end as estado,
    case when b.capa_url like 'pub/%' then b.capa_url else regexp_replace(b.capa_url, '^.*/', '') end as capa,
    case when b.estado = 'lido' and ('notas_criticas' = any (p_escopo) or p_secao = 'ranking') then b.nota end as nota,
    case when b.estado = 'lido' and 'notas_criticas' = any (p_escopo) and not b.critica_privada then b.critica end as critica,
    case when b.estado = 'lido' and 'lidos' = any (p_escopo) then b.lido_em end as lido_em,
    e.isbn13,
    (p_viewer is not null and b.estado = 'desejo' and pr.item_id is not null) as reservado,
    (p_viewer is not null and b.estado = 'desejo' and pr.amigo = p_viewer) as reservado_por_mim,
    count(*) over () as total,
    (b.estado = 'lido' and 'notas_criticas' = any (p_escopo) and not b.critica_privada and b.critica is not null and b.critica_spoiler) as critica_spoiler,
    -- Marca de melhor da série: só para amigo (nunca no link público) com `notas_criticas` + `lidos` no escopo.
    (p_viewer is not null and b.estado = 'lido' and b.variante_de is null
       and 'notas_criticas' = any (p_escopo) and 'lidos' = any (p_escopo) and b.melhor_da_serie) as melhor_da_serie
  from base b
  left join edicoes e on e.id = b.edicao_id
  left join presentes pr on pr.item_id = b.id
  order by
    case when p_secao = 'ranking' then b.nota end desc nulls last,
    case when p_secao = 'ranking' then
      (p_viewer is not null and b.estado = 'lido' and b.variante_de is null
         and 'notas_criticas' = any (p_escopo) and 'lidos' = any (p_escopo) and b.melhor_da_serie)
    end desc nulls last,
    case when p_secao = 'lidos' then b.lido_em end desc nulls last,
    case when p_secao = 'serie' then b.numero_volume end asc nulls last,
    b.created_at desc,
    b.id
  limit least(greatest(coalesce(p_limite, 60), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Contagem de desejos do resumo (amigo e link) sem os a caminho. Corpo da 0017.
create or replace function privado.v_resumo(p_dono uuid, p_escopo text[])
returns jsonb
language sql
stable
security definer
set search_path = public, privado
as $$
  select jsonb_build_object(
    'nome', coalesce(p.nome_exibicao, p.apelido, 'Colecionador'),
    'apelido', p.apelido,
    'avatar_url', p.avatar_url,
    'escopo', to_jsonb(p_escopo),
    'colecao', case when 'colecao' = any (p_escopo) then (select count(*) from itens i where i.user_id = p_dono and i.estado <> 'desejo') end,
    'lidos', case when 'lidos' = any (p_escopo) then (select count(*) from itens i where i.user_id = p_dono and i.estado = 'lido' and i.variante_de is null) end,
    'desejos', case when 'desejos' = any (p_escopo) then (select count(*) from itens i where i.user_id = p_dono and i.estado = 'desejo' and i.pedido_em is null) end,
    'series', case when 'series' = any (p_escopo) then (select count(*) from series s where s.user_id = p_dono
                 and exists (select 1 from itens i where i.serie_id = s.id and i.estado <> 'desejo')) end
  )
  from (select 1) _
  left join perfis p on p.user_id = p_dono
$$;

-- Capa privada servida ao amigo/link: a de um item a caminho não sai (ele não aparece em nenhuma seção). Corpo da 0013.
create or replace function privado.v_capa(p_dono uuid, p_escopo text[], p_arquivo text)
returns text
language sql
stable
security definer
set search_path = public, privado
as $$
  select i.capa_url
    from itens i
   where p_arquivo ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-[0-9]{10,16})?\.(jpg|png|webp)$'
     and i.user_id = p_dono
     and i.capa_url = p_dono::text || '/' || p_arquivo
     and (
       ('colecao' = any (p_escopo) and i.estado in ('comprado', 'lido'))
       or ('lidos' = any (p_escopo) and i.estado = 'lido')
       or ('ranking' = any (p_escopo) and i.estado = 'lido' and i.nota is not null)
       or ('desejos' = any (p_escopo) and i.estado = 'desejo' and i.pedido_em is null)
       or ('series' = any (p_escopo) and i.serie_id is not null and i.estado <> 'desejo')
     )
   limit 1
$$;

-- As funções `privado.*` recriadas continuam sem acesso direto para ninguém (como na 0013/0014).
revoke all on function privado.v_itens(uuid, text[], text, uuid, uuid, int, int) from public, anon, authenticated;
revoke all on function privado.v_resumo(uuid, text[]) from public, anon, authenticated;
revoke all on function privado.v_capa(uuid, text[], text) from public, anon, authenticated;

commit;

-- 0047 — leitura antiga: registrar sem publicar no feed
--
-- Pré-requisito: 0046 aplicada. APLICAR ANTES DO DEPLOY DO APP: o app antigo funciona com este banco (os parâmetros
-- novos têm padrão), mas o app novo, sem ela, dá erro ao marcar a opção (e o formulário do item a ignoraria).
--
-- Pedido do Julian (18/12/2026): quem chega com a coleção já lida registra nota e crítica antigas sem encher o feed
-- dos amigos.
--
-- Não existe tabela de post: o feed sai de `itens.lido_marcado_em` (primeira leitura) e das linhas de `leituras`
-- com `releitura`. A leitura antiga nasce SEM POST, sem mexer em nenhuma consulta do feed, do aviso "amigo leu",
-- das curtidas/reações ou do resumo da semana:
--  * primeira leitura: `itens.feed_sem_post` faz o gatilho deixar `lido_marcado_em` nulo (o mesmo estado das
--    leituras de antes do feed existir). Sair de `lido` limpa a marca: marcar de novo, sem a opção, publica.
--  * releitura: `leituras.sem_post` faz a linha nascer com `releitura = false`.
--  * `feed_oculto` ("Tirar do feed") NÃO é usado: ele é do item inteiro, e esconderia também o post que o volume já
--    tem e o de uma releitura futura.
-- Editar nota, crítica ou data depois não cria post. Nada do que já existe é alterado.

begin;

alter table itens add column feed_sem_post boolean not null default false;
alter table leituras add column sem_post boolean not null default false;

-- ---------------------------------------------------------------------------------------------
-- Gatilho do `lido_em`/`lido_marcado_em` (0018), com a marca.
-- ---------------------------------------------------------------------------------------------
create or replace function itens_definir_lido_em()
returns trigger
language plpgsql
as $$
begin
  if new.estado = 'lido' then
    if tg_op = 'INSERT' or old.estado is distinct from 'lido' then
      new.lido_em := coalesce(new.lido_em, (now() at time zone 'America/Sao_Paulo')::date);
      new.lido_marcado_em := case when new.feed_sem_post then null else now() end;
    end if;
  else
    new.lido_em := null;
    new.lido_marcado_em := null;
    new.feed_sem_post := false;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Releitura (0029), com a marca.
-- ---------------------------------------------------------------------------------------------
create or replace function leituras_validar()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  i itens%rowtype;
begin
  select * into i from itens where id = new.item_id;
  if not found or i.user_id is distinct from new.user_id then
    raise exception 'item_nao_encontrado';
  end if;
  if i.estado <> 'lido' then
    raise exception 'item_nao_lido';
  end if;
  if i.variante_de is not null
     and exists (select 1 from itens p where p.id = i.variante_de and p.estado <> 'desejo') then
    raise exception 'leitura_em_variante';
  end if;
  -- `releitura` = "esta linha vira post". Leitura antiga (`sem_post`) nunca vira.
  new.releitura := not coalesce(new.sem_post, false) and exists (select 1 from leituras l where l.item_id = new.item_id);
  new.criado_em := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Exemplares (0024): a marca viaja junto com o "lido", senão o outro exemplar ganharia carimbo de post e publicaria
-- ao ser desvinculado.
-- ---------------------------------------------------------------------------------------------
create or replace function itens_sincronizar_variantes()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_grupo uuid;
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  -- Desejo não é leitura (nada a espalhar); item que acabou de sair de desejo herda no BEFORE, não impõe.
  if new.estado = 'desejo' or old.estado = 'desejo' then
    return null;
  end if;

  v_grupo := coalesce(new.variante_de, new.id);
  update itens i set
    estado = new.estado,
    nota = new.nota,
    critica = new.critica,
    lido_em = new.lido_em,
    critica_privada = new.critica_privada,
    critica_spoiler = new.critica_spoiler,
    feed_sem_post = new.feed_sem_post
  where i.id <> new.id
    and i.estado <> 'desejo'
    and (i.id = v_grupo or i.variante_de = v_grupo)
    and (i.estado, i.nota, i.critica, i.lido_em, i.critica_privada, i.critica_spoiler)
        is distinct from (new.estado, new.nota, new.critica, new.lido_em, new.critica_privada, new.critica_spoiler);
  return null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Formulário do item (0041): grava `feed_sem_post` (chave ausente mantém).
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
                       pedido_em, previsao_chegada, compra_id, capa_variante, capa_variante_nome, feed_sem_post)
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
      nullif(p_dados->>'previsao_chegada', '')::date,
      nullif(p_dados->>'compra_id', '')::uuid,
      coalesce((p_dados->>'capa_variante')::boolean, false),
      case when coalesce((p_dados->>'capa_variante')::boolean, false)
           then nullif(btrim(p_dados->>'capa_variante_nome'), '') end,
      coalesce((p_dados->>'feed_sem_post')::boolean, false)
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
      feed_sem_post = case when p_dados ? 'feed_sem_post' then coalesce((p_dados->>'feed_sem_post')::boolean, false) else feed_sem_post end,
      variante_de = case when p_dados ? 'variante_de' then nullif(p_dados->>'variante_de', '')::uuid else variante_de end,
      obra_chave = case when p_dados ? 'obra_chave' then nullif(p_dados->>'obra_chave', '') else obra_chave end,
      critica_spoiler = case when p_dados ? 'critica_spoiler' then coalesce((p_dados->>'critica_spoiler')::boolean, false) else critica_spoiler end,
      pedido_em = case when p_dados ? 'pedido_em' then nullif(p_dados->>'pedido_em', '')::date else pedido_em end,
      previsao_chegada = case when p_dados ? 'previsao_chegada' then nullif(p_dados->>'previsao_chegada', '')::date else previsao_chegada end,
      compra_id = case when p_dados ? 'compra_id' then nullif(p_dados->>'compra_id', '')::uuid else compra_id end,
      capa_variante = case when p_dados ? 'capa_variante' then coalesce((p_dados->>'capa_variante')::boolean, false) else capa_variante end,
      -- O nome acompanha a marca: tirar a marca limpa o nome; nome ausente mantém o gravado.
      capa_variante_nome = case
        when p_dados ? 'capa_variante' and not coalesce((p_dados->>'capa_variante')::boolean, false) then null
        when p_dados ? 'capa_variante_nome' then nullif(btrim(p_dados->>'capa_variante_nome'), '')
        else capa_variante_nome
      end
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
-- Série inteira (0013) e "Li hoje" (0035): parâmetro novo no fim, com padrão. Assinatura nova: recria.
-- ---------------------------------------------------------------------------------------------
drop function serie_marcar_lida(uuid, numeric, text, text, boolean);
create function serie_marcar_lida(
  p_serie uuid,
  p_nota numeric,
  p_critica text,
  p_modo text,
  p_marcar_lidos boolean default true,
  p_sem_post boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_serie series%rowtype;
  v_critica text := nullif(btrim(coalesce(p_critica, '')), '');
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_snapshot jsonb;
  v_marcados int;
  v_avaliados int;
  v_criticas int;
  v_desejos int;
  v_comprados int;
begin
  if p_modo not in ('serie', 'serie_e_sem_nota', 'serie_e_todos') then
    raise exception 'modo_invalido';
  end if;
  if char_length(coalesce(p_critica, '')) > 2000 then
    raise exception 'critica_longa';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_serie::text, 1));

  select * into v_serie from series where id = p_serie;
  if not found then
    raise exception 'serie_nao_encontrada';
  end if;

  select count(*) filter (where estado = 'desejo'), count(*) filter (where estado = 'comprado')
    into v_desejos, v_comprados
    from itens where serie_id = p_serie;

  if p_marcar_lidos and v_comprados = 0 and p_nota is null and p_critica is null then
    raise exception 'nada_a_marcar';
  end if;

  with antes as (
    select i.id, i.estado, i.nota, i.critica, i.lido_em, i.critica_privada,
           (p_marcar_lidos and i.estado = 'comprado') as vira_lido,
           (p_nota is not null and (p_marcar_lidos or i.estado = 'lido') and (
              p_modo = 'serie_e_todos' or (p_modo = 'serie_e_sem_nota' and i.nota is null)
            )) as grava_nota,
           (v_critica is not null and (p_marcar_lidos or i.estado = 'lido') and i.critica is null) as grava_critica
      from itens i
     where i.serie_id = p_serie and i.estado in ('comprado', 'lido')
  ),
  afetados as (
    select * from antes where vira_lido or grava_nota or grava_critica
  ),
  atualizados as (
    update itens i set
      estado = case when a.vira_lido then 'lido'::estado_item else i.estado end,
      lido_em = case when a.vira_lido then v_hoje else i.lido_em end,
      feed_sem_post = case when a.vira_lido then coalesce(p_sem_post, false) else i.feed_sem_post end,
      nota = case when a.grava_nota then p_nota else i.nota end,
      critica = case when a.grava_critica then v_critica else i.critica end,
      -- crítica que veio de uma série privada não pode virar pública ao ser copiada para os volumes
      critica_privada = case when a.grava_critica and v_serie.critica_privada then true else i.critica_privada end
    from afetados a
    where i.id = a.id
    returning a.*
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'estado', estado, 'nota', nota, 'critica', critica, 'lido_em', lido_em, 'critica_privada', critica_privada
    )), '[]'::jsonb),
    count(*) filter (where vira_lido),
    count(*) filter (where grava_nota),
    count(*) filter (where grava_critica)
  into v_snapshot, v_marcados, v_avaliados, v_criticas
  from atualizados;

  update series set
    nota = coalesce(p_nota, nota),
    critica = case
      when p_critica is null then critica
      else v_critica
    end
  where id = p_serie;

  return jsonb_build_object(
    'marcados', v_marcados,
    'avaliados', v_avaliados,
    'criticas', v_criticas,
    'desejos_ignorados', v_desejos,
    'snapshot', jsonb_build_object(
      'serie', jsonb_build_object('id', p_serie, 'nota', v_serie.nota, 'critica', v_serie.critica),
      'itens', v_snapshot
    )
  );
end;
$$;

drop function itens_marcar_lidos_lote(date, jsonb);
create function itens_marcar_lidos_lote(p_data date, p_itens jsonb, p_sem_post boolean default false)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_data date;
  v_n int;
  v_ids uuid[];
  v_notas numeric[];
  v_criticas text[];
  v_spoilers boolean[];
  v_lote uuid;
  v_marcados int;
begin
  if auth.uid() is null then
    raise exception 'nao_autenticado';
  end if;
  v_data := coalesce(p_data, v_hoje);
  if v_data > v_hoje then
    raise exception 'data_futura';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    raise exception 'lote_invalido';
  end if;
  v_n := jsonb_array_length(p_itens);
  if v_n < 1 then
    raise exception 'lote_vazio';
  end if;
  if v_n > 100 then
    raise exception 'lote_grande';
  end if;

  begin
    select array_agg((t.e->>'item_id')::uuid order by t.ord),
           array_agg((t.e->>'nota')::numeric order by t.ord),
           array_agg(nullif(btrim(coalesce(t.e->>'critica', '')), '') order by t.ord),
           array_agg(coalesce((t.e->>'critica_spoiler')::boolean, false) order by t.ord)
      into v_ids, v_notas, v_criticas, v_spoilers
      from jsonb_array_elements(p_itens) with ordinality as t(e, ord);
  exception when others then
    raise exception 'lote_invalido';
  end;

  if array_position(v_ids, null) is not null then
    raise exception 'lote_invalido';
  end if;
  if (select count(distinct x) from unnest(v_ids) x) <> v_n then
    raise exception 'lote_repetido';
  end if;
  if exists (select 1 from unnest(v_notas) n
              where n is not null and not (n between 0.5 and 5 and (n * 2) = trunc(n * 2))) then
    raise exception 'nota_invalida';
  end if;
  if exists (select 1 from unnest(v_criticas) c where char_length(coalesce(c, '')) > 2000) then
    raise exception 'critica_longa';
  end if;

  -- Cada volume tem de ser do usuário e estar comprado (mesma regra do "Marcar como lido": desejo ainda não foi
  -- lido e o lido já foi marcado). Trava as linhas para duas gravações do mesmo lote não se cruzarem.
  perform 1 from itens i where i.id = any (v_ids) and i.user_id = auth.uid() order by i.id for update;
  if (select count(*) from itens i where i.id = any (v_ids) and i.user_id = auth.uid() and i.estado = 'comprado') <> v_n then
    raise exception 'lote_item_indisponivel';
  end if;

  -- Um lote de 1 volume é leitura normal: sem `feed_lote_id`. Lote de leituras antigas não tem post: também sem.
  v_lote := case when v_n >= 2 and not coalesce(p_sem_post, false) then gen_random_uuid() end;

  update itens i set
    estado = 'lido',
    lido_em = v_data,
    nota = coalesce(e.nota, i.nota),
    critica = coalesce(e.critica, i.critica),
    critica_spoiler = case when e.critica is not null then e.spoiler else i.critica_spoiler end,
    feed_lote_id = v_lote,
    feed_sem_post = coalesce(p_sem_post, false)
  from unnest(v_ids, v_notas, v_criticas, v_spoilers) as e(item_id, nota, critica, spoiler)
  where i.id = e.item_id and i.user_id = auth.uid() and i.estado = 'comprado';
  get diagnostics v_marcados = row_count;

  return jsonb_build_object('marcados', v_marcados, 'lote_id', v_lote);
end;
$$;

revoke all on function serie_marcar_lida(uuid, numeric, text, text, boolean, boolean) from public, anon;
revoke all on function itens_marcar_lidos_lote(date, jsonb, boolean) from public, anon;
grant execute on function serie_marcar_lida(uuid, numeric, text, text, boolean, boolean) to authenticated;
grant execute on function itens_marcar_lidos_lote(date, jsonb, boolean) to authenticated;

commit;

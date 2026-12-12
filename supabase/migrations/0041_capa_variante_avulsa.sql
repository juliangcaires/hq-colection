-- 0041 — capa variante sem o volume normal ("avulsa") e vínculo sem direção imposta
--
-- Pré-requisito: 0040 aplicada.
--
-- Problema (12/12/2026): na 0017, "ser variante" e "estar vinculado" eram a mesma coisa (`variante_de`). Quem tem só
-- a capa variante não conseguia marcá-la, porque o volume normal não existe na coleção. E vincular depois
-- (comprei a variante, depois a normal) fazia a variante, que tem o histórico, entrar no grupo da normal: as
-- migrations seguintes apagam as leituras dela (0025), tiram dos favoritos (0036), desmarcam "melhor da série"
-- (0030) e o post dela some do feed (0018).
--
-- Desenho:
--  * `capa_variante boolean` — a marca "esta capa é variante", independente de vínculo. `capa_variante_nome`
--    (opcional) diz qual é ("Capa Jim Lee"). Variante sem vínculo é um volume como outro qualquer: conta na
--    série, em lidos, ranking e feed (nada disso muda: todas as regras olham `variante_de is null`).
--  * `variante_de` passa a significar só "outro exemplar do mesmo volume": aponta para o PRINCIPAL do grupo, o
--    exemplar que carrega leitura, nota e histórico. O principal pode ser a capa variante.
--  * `item_vincular_exemplar(a, b)` liga dois itens sem o usuário escolher direção. Quem já estava continua
--    principal; quem chega entra no grupo. Ordem: grupo já formado > não-desejo > lido > mais leituras > mais
--    antigo na coleção.
--  * Se quem entra no grupo perde algo (está lido: leituras, nota, crítica e post do feed; ou está nos
--    favoritos), a função recusa com `vinculo_descarta_historico` até o app confirmar (`p_descartar`). O app
--    pergunta antes com `item_vinculo_plano`.
--  * Backfill: toda variante vinculada da 0017 vira `capa_variante = true` (era o que ela significava).
--
-- Compatibilidade: só acrescenta. `item_salvar` só mexe nas colunas novas quando a chave vem no `p_dados`.
-- `item_definir_variante` (0017) continua valendo para desvincular. App antigo + banco novo ok.

begin;

alter table itens add column capa_variante boolean not null default false;
alter table itens add column capa_variante_nome text;
alter table itens add constraint itens_capa_variante_nome_tamanho
  check (capa_variante_nome is null or char_length(capa_variante_nome) <= 80);
alter table itens add constraint itens_capa_variante_nome_exige_marca
  check (capa_variante_nome is null or capa_variante);

comment on column itens.capa_variante is 'A capa deste exemplar é variante (com ou sem o volume normal na coleção).';
comment on column itens.capa_variante_nome is 'Qual capa variante é (ex.: "Capa Jim Lee"). Só com capa_variante.';
comment on column itens.variante_de is 'Outro exemplar do mesmo volume: aponta para o principal do grupo (o que carrega leitura e histórico).';

update itens set capa_variante = true where variante_de is not null;

-- ---------------------------------------------------------------------------------------------
-- Gravação: item_salvar (corpo da 0039) aceita capa_variante e capa_variante_nome.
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
                       pedido_em, previsao_chegada, compra_id, capa_variante, capa_variante_nome)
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
           then nullif(btrim(p_dados->>'capa_variante_nome'), '') end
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
-- Plano do vínculo: quem fica principal, quem entra no grupo e o que quem entra perde. Não grava nada.
-- Security invoker: a RLS de `itens` limita aos itens do próprio usuário (item alheio = não encontrado).
-- ---------------------------------------------------------------------------------------------
create or replace function item_vinculo_plano(p_item uuid, p_outro uuid)
returns table (principal uuid, entrante uuid, ja_vinculados boolean, leituras int, favorito boolean, perde_historico boolean)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  a itens%rowtype;
  b itens%rowtype;
  a_grupo boolean;
  b_grupo boolean;
  v_fica uuid;
  e itens%rowtype;
  f itens%rowtype;
begin
  select * into a from itens where id = p_item;
  select * into b from itens where id = p_outro;
  if a.id is null or b.id is null or a.user_id <> b.user_id then
    raise exception 'item_nao_encontrado';
  end if;
  if a.id = b.id then
    raise exception 'vinculo_consigo';
  end if;

  -- Membro de um grupo fala pelo principal do grupo.
  a_grupo := a.variante_de is not null;
  b_grupo := b.variante_de is not null;
  if a_grupo then select * into a from itens where id = a.variante_de; end if;
  if b_grupo then select * into b from itens where id = b.variante_de; end if;

  if a.id = b.id then
    return query select a.id, null::uuid, true, 0, false, false;
    return;
  end if;

  a_grupo := a_grupo or exists (select 1 from itens v where v.variante_de = a.id);
  b_grupo := b_grupo or exists (select 1 from itens v where v.variante_de = b.id);
  if a_grupo and b_grupo then
    raise exception 'vinculo_dois_grupos';
  end if;

  if a_grupo then
    v_fica := a.id;
  elsif b_grupo then
    v_fica := b.id;
  else
    select i.id into v_fica
      from itens i
     where i.id in (a.id, b.id)
     order by (i.estado <> 'desejo') desc,
              (i.estado = 'lido') desc,
              (select count(*) from leituras l where l.item_id = i.id) desc,
              i.created_at,
              i.id
     limit 1;
  end if;

  if v_fica = a.id then f := a; e := b; else f := b; e := a; end if;

  principal := f.id;
  entrante := e.id;
  ja_vinculados := false;
  leituras := (select count(*)::int from leituras l where l.item_id = e.id);
  favorito := exists (select 1 from favoritos fv where fv.item_id = e.id);
  -- Herança (0017) e limpeza das leituras (0025) só acontecem com o principal fora de desejo.
  perde_historico := (e.estado = 'lido' and f.estado <> 'desejo') or favorito;
  return next;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Vincular como o mesmo volume. Devolve o principal. `p_descartar` confirma a perda do histórico de quem entra.
-- As validações de sempre (dono, cadeia, autovínculo) continuam no trigger da 0017.
-- ---------------------------------------------------------------------------------------------
create or replace function item_vincular_exemplar(p_item uuid, p_outro uuid, p_descartar boolean default false)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v record;
begin
  select * into v from item_vinculo_plano(p_item, p_outro);
  if v.ja_vinculados then
    return v.principal;
  end if;
  if v.perde_historico and not coalesce(p_descartar, false) then
    raise exception 'vinculo_descarta_historico';
  end if;
  update itens set variante_de = v.principal where id = v.entrante;
  return v.principal;
end;
$$;

revoke all on function item_salvar(uuid, jsonb, uuid[]) from public, anon;
grant execute on function item_salvar(uuid, jsonb, uuid[]) to authenticated;
revoke all on function item_vinculo_plano(uuid, uuid) from public, anon;
grant execute on function item_vinculo_plano(uuid, uuid) to authenticated;
revoke all on function item_vincular_exemplar(uuid, uuid, boolean) from public, anon;
grant execute on function item_vincular_exemplar(uuid, uuid, boolean) to authenticated;

commit;

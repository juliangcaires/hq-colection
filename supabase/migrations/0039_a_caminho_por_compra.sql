-- 0039 — "a caminho" por compra: itens marcados juntos ("mesma compra") ficam ligados por um `compra_id`
--
-- Pré-requisito: 0038 aplicada.
--
-- Desenho (decidido em 27/11/2026):
--  * `compra_id uuid` — nulo por padrão. "A caminho" em lote no modo "mesma compra" grava o mesmo id (gerado no
--    servidor) em todos os itens do lote; em `/desejos` eles aparecem agrupados, com "Chegou (N)" para a compra inteira.
--    No modo "cada um com sua data", cada item fica sem compra. Não é chave estrangeira: não existe tabela de compras
--    (loja, pedido, previsão e preço continuam em cada item, como na 0038).
--  * "Chegou" mantém `compra_id` como histórico (igual a `pedido_em`); só agrupa enquanto o item estiver a caminho.
--  * Como as colunas da 0038, `compra_id` NUNCA sai para amigo nem link: `vitrine_item` não muda de formato e nenhuma
--    função `privado.v_*`, `amigo_*` ou `link_*` é tocada.
--
-- Compatibilidade: só acrescenta. `item_salvar` só mexe em `compra_id` quando a chave vem no `p_dados` (o app antigo,
-- que não manda a chave, não tira o item da compra). App antigo + banco novo ok.

begin;

alter table itens add column compra_id uuid;

comment on column itens.compra_id is 'Compra de um lote "a caminho" (mesma compra): itens com o mesmo id foram pedidos juntos.';

-- Agrupar a seção "A caminho" e receber a compra inteira: busca pelos itens da compra do usuário.
create index itens_compra_id_idx on itens (user_id, compra_id) where compra_id is not null;

-- ---------------------------------------------------------------------------------------------
-- Gravação: item_salvar (corpo da 0038) aceita compra_id.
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
                       pedido_em, previsao_chegada, compra_id)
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
      nullif(p_dados->>'compra_id', '')::uuid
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
      compra_id = case when p_dados ? 'compra_id' then nullif(p_dados->>'compra_id', '')::uuid else compra_id end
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

commit;

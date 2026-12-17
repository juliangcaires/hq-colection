-- 0046 — reações no feed e nas listas (❤️ 🔥 😂 😮 😢 💥 👏)
--
-- Pré-requisito: 0045 aplicada. A curtida vira uma reação: a linha de sempre em `feed_curtidas`/`lista_curtidas`
-- ganha a coluna `reacao`, com padrão `coracao`. O app antigo continua funcionando com este banco: `feed_curtir`,
-- `lista_curtir`, `*_descurtir` e as contagens não mudam (curtir por lá grava ❤️; descurtir tira qualquer reação).
-- O contrário não vale: o app novo precisa desta migration.
--
-- Decisões do Julian (17/12/2026): conjunto fixo de 7; uma reação por pessoa por post; vale no feed e nas listas.
--  * A chave guardada é texto estável; emoji e rótulo ficam no app (`src/lib/reacoes.ts`).
--  * `feed_reagir`/`lista_reagir` gravam ou TROCAM a reação; remover é o `*_descurtir` de sempre.
--  * Resumo (por reação) e "quem reagiu" são funções próprias, com a mesma regra de autor visível das contagens
--    (`privado.feed_autor_visivel`): as funções de listagem (`feed_listar` etc.) não mudam.
--  * Aviso: o de `curtida` guarda a reação. Trocar não cria outro: atualiza o NÃO lido (sem novo push). Remover
--    apaga o não lido, como antes. Listas continuam sem aviso de reação, como na curtida.

begin;

-- ---------------------------------------------------------------------------------------------
-- A coluna. O padrão preenche as curtidas que já existem (todas viram ❤️).
-- ---------------------------------------------------------------------------------------------
alter table feed_curtidas add column reacao text not null default 'coracao'
  constraint feed_curtidas_reacao_check check (reacao in ('coracao', 'fogo', 'riso', 'surpresa', 'triste', 'pow', 'palmas'));
alter table lista_curtidas add column reacao text not null default 'coracao'
  constraint lista_curtidas_reacao_check check (reacao in ('coracao', 'fogo', 'riso', 'surpresa', 'triste', 'pow', 'palmas'));

alter table notificacoes add column reacao text
  constraint notificacoes_reacao_check check (reacao in ('coracao', 'fogo', 'riso', 'surpresa', 'triste', 'pow', 'palmas'));
update notificacoes set reacao = 'coracao' where tipo = 'curtida';

-- ---------------------------------------------------------------------------------------------
-- Reagir (grava ou troca)
-- ---------------------------------------------------------------------------------------------
create or replace function feed_reagir(p_item uuid, p_reacao text)
returns void
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  if auth.uid() is null then
    raise exception 'nao_autenticado';
  end if;
  if p_reacao is null or p_reacao not in ('coracao', 'fogo', 'riso', 'surpresa', 'triste', 'pow', 'palmas') then
    raise exception 'valor_invalido';
  end if;
  if not privado.feed_item_visivel(auth.uid(), p_item) then
    raise exception 'item_nao_encontrado';
  end if;
  insert into feed_curtidas (item_id, user_id, reacao) values (p_item, auth.uid(), p_reacao)
  on conflict (item_id, user_id) do update set reacao = excluded.reacao;
end;
$$;

create or replace function lista_reagir(p_lista uuid, p_reacao text)
returns void
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  if auth.uid() is null then
    raise exception 'nao_autenticado';
  end if;
  if p_reacao is null or p_reacao not in ('coracao', 'fogo', 'riso', 'surpresa', 'triste', 'pow', 'palmas') then
    raise exception 'valor_invalido';
  end if;
  if not privado.lista_visivel(auth.uid(), p_lista) then
    raise exception 'lista_nao_encontrada';
  end if;
  insert into lista_curtidas (lista_id, user_id, reacao) values (p_lista, auth.uid(), p_reacao)
  on conflict (lista_id, user_id) do update set reacao = excluded.reacao;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Resumo por alvo (quantas de cada e qual é a minha). Só conta autor que o visitante pode ver.
-- ---------------------------------------------------------------------------------------------
create or replace function feed_reacoes_resumo(p_itens uuid[])
returns table (alvo_id uuid, reacao text, qtd int, minha boolean)
language sql
stable
security definer
set search_path = public, privado
as $$
  select c.item_id, c.reacao, count(*)::int, bool_or(c.user_id = auth.uid())
    from feed_curtidas c
    join itens i on i.id = c.item_id
   where c.item_id = any (p_itens)
     and privado.feed_item_visivel(auth.uid(), c.item_id)
     and privado.feed_autor_visivel(auth.uid(), i.user_id, c.user_id)
   group by c.item_id, c.reacao
$$;

create or replace function lista_reacoes_resumo(p_listas uuid[])
returns table (alvo_id uuid, reacao text, qtd int, minha boolean)
language sql
stable
security definer
set search_path = public, privado
as $$
  select c.lista_id, c.reacao, count(*)::int, bool_or(c.user_id = auth.uid())
    from lista_curtidas c
    join listas l on l.id = c.lista_id
   where c.lista_id = any (p_listas)
     and privado.lista_visivel(auth.uid(), c.lista_id)
     and privado.feed_autor_visivel(auth.uid(), l.user_id, c.user_id)
   group by c.lista_id, c.reacao
$$;

-- ---------------------------------------------------------------------------------------------
-- Quem reagiu (a própria pessoa primeiro, depois as mais recentes)
-- ---------------------------------------------------------------------------------------------
create or replace function feed_reacoes_listar(p_item uuid)
returns table (apelido text, nome_exibicao text, avatar_url text, reacao text, meu boolean)
language sql
stable
security definer
set search_path = public, privado
as $$
  select p.apelido, p.nome_exibicao, p.avatar_url, c.reacao, c.user_id = auth.uid()
    from feed_curtidas c
    join itens i on i.id = c.item_id
    left join perfis p on p.user_id = c.user_id
   where c.item_id = p_item
     and privado.feed_item_visivel(auth.uid(), p_item)
     and privado.feed_autor_visivel(auth.uid(), i.user_id, c.user_id)
   order by (c.user_id = auth.uid()) desc, c.criada_em desc, c.user_id
   limit 200
$$;

create or replace function lista_reacoes_listar(p_lista uuid)
returns table (apelido text, nome_exibicao text, avatar_url text, reacao text, meu boolean)
language sql
stable
security definer
set search_path = public, privado
as $$
  select p.apelido, p.nome_exibicao, p.avatar_url, c.reacao, c.user_id = auth.uid()
    from lista_curtidas c
    join listas l on l.id = c.lista_id
    left join perfis p on p.user_id = c.user_id
   where c.lista_id = p_lista
     and privado.lista_visivel(auth.uid(), p_lista)
     and privado.feed_autor_visivel(auth.uid(), l.user_id, c.user_id)
   order by (c.user_id = auth.uid()) desc, c.criada_em desc, c.user_id
   limit 200
$$;

-- ---------------------------------------------------------------------------------------------
-- Aviso: igual ao da 0033, guardando a reação; trocar atualiza o não lido.
-- ---------------------------------------------------------------------------------------------
create or replace function privado.notificar_curtida()
returns trigger
language plpgsql
security definer
set search_path = public, privado
as $$
declare
  v_dono uuid;
begin
  select user_id into v_dono from itens where id = new.item_id;
  -- Sem dono, a própria curtida ou item que o autor não podia ver: nada a avisar.
  if v_dono is null or v_dono = new.user_id then
    return new;
  end if;
  if not privado.feed_item_visivel(new.user_id, new.item_id) then
    return new;
  end if;
  insert into notificacoes (user_id, tipo, autor_id, item_id, reacao)
  values (v_dono, 'curtida', new.user_id, new.item_id, new.reacao)
  on conflict (user_id, autor_id, item_id) where tipo = 'curtida' do nothing;
  return new;
end;
$$;

create or replace function privado.notificar_troca_de_reacao()
returns trigger
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  update notificacoes set reacao = new.reacao
   where tipo = 'curtida' and autor_id = new.user_id and item_id = new.item_id and lida_em is null;
  return new;
end;
$$;

create trigger trg_notificar_troca_de_reacao after update of reacao on feed_curtidas
  for each row when (old.reacao is distinct from new.reacao)
  execute function privado.notificar_troca_de_reacao();

-- ---------------------------------------------------------------------------------------------
-- Listar: igual à 0045, mais a coluna `reacao`. Coluna nova no retorno exige recriar (os argumentos não mudam,
-- e o app antigo ignora o campo a mais).
-- ---------------------------------------------------------------------------------------------
drop function notificacoes_listar(int, timestamptz);
create function notificacoes_listar(p_limite int default 50, p_antes timestamptz default null)
returns table (
  id uuid,
  tipo text,
  autor_apelido text,
  autor_nome text,
  item_id uuid,
  serie_nome text,
  titulo text,
  numero_volume numeric,
  criado_em timestamptz,
  lida boolean,
  lote_qtd int,
  reacao text
)
language sql
stable
security definer
set search_path = public, privado
as $$
  select n.id,
         n.tipo,
         p.apelido,
         p.nome_exibicao,
         i.id,
         s.nome,
         i.titulo,
         i.numero_volume,
         n.criado_em,
         n.lida_em is not null,
         case when n.tipo = 'leitura' then case when lei.qtd > 1 then lei.qtd end else lt.qtd end,
         n.reacao
    from privado.notificacoes_visiveis(auth.uid()) n
    left join perfis p on p.user_id = n.autor_id
    left join lateral (
      select count(distinct c.item_id)::int as qtd,
             (array_agg(c.item_id order by c.quando desc, c.item_id))[1] as item_id
        from privado.leituras_do_dia(n.autor_id, n.dia) c
       where n.tipo = 'leitura' and privado.feed_item_visivel(auth.uid(), c.item_id)
    ) lei on true
    left join itens i on i.id = coalesce(n.item_id, lei.item_id)
    left join series s on s.id = i.serie_id
    left join lateral (
      -- Volumes visíveis do lote do item, se o lote tem 2+ obras (o mesmo critério do card no feed).
      select count(*)::int as qtd
        from itens x
       where n.tipo <> 'leitura'
         and i.feed_lote_id is not null
         and x.user_id = i.user_id
         and x.feed_lote_id = i.feed_lote_id
         and x.estado = 'lido'
         and x.variante_de is null
         and not x.feed_oculto
         and x.lido_marcado_em is not null
         and x.lido_marcado_em > now() - interval '90 days'
      having count(distinct coalesce(x.serie_id::text, x.id::text)) >= 2
    ) lt on true
   where auth.uid() is not null
     and (p_antes is null or n.criado_em < p_antes)
   order by n.criado_em desc, n.id
   limit least(greatest(coalesce(p_limite, 50), 1), 100)
$$;

-- ---------------------------------------------------------------------------------------------
-- Permissões: nada vira público; tudo exige login.
-- ---------------------------------------------------------------------------------------------
revoke all on all functions in schema privado from public, anon, authenticated;

revoke all on function feed_reagir(uuid, text) from public, anon;
revoke all on function lista_reagir(uuid, text) from public, anon;
revoke all on function feed_reacoes_resumo(uuid[]) from public, anon;
revoke all on function lista_reacoes_resumo(uuid[]) from public, anon;
revoke all on function feed_reacoes_listar(uuid) from public, anon;
revoke all on function lista_reacoes_listar(uuid) from public, anon;
revoke all on function notificacoes_listar(int, timestamptz) from public, anon;

grant execute on function feed_reagir(uuid, text) to authenticated;
grant execute on function lista_reagir(uuid, text) to authenticated;
grant execute on function feed_reacoes_resumo(uuid[]) to authenticated;
grant execute on function lista_reacoes_resumo(uuid[]) to authenticated;
grant execute on function feed_reacoes_listar(uuid) to authenticated;
grant execute on function lista_reacoes_listar(uuid) to authenticated;
grant execute on function notificacoes_listar(int, timestamptz) to authenticated;

commit;

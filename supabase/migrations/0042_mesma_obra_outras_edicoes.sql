-- 0042 — "mesma obra" entre edições da própria coleção (outras edições)
--
-- Pré-requisito: 0041 aplicada.
--
-- Problema (12/12/2026): o "Ano Um" em inglês, em português, na Absolute e no DC de Bolso são a mesma história, mas
-- títulos, séries, números e ISBNs diferentes geram chaves de obra diferentes (0019/0022). O único jeito de ligá-los
-- era o "mesmo volume que..." (0017/0041), que é para capa variante: dividiria lido/nota e tiraria as edições da
-- contagem das séries delas.
--
-- Desenho (decidido em 12/12/2026):
--  * `itens.obra_grupo uuid` — itens do mesmo dono com o mesmo valor são a mesma obra em edições diferentes. Fica no
--    PRINCIPAL do grupo de exemplares (capa variante acompanha o principal; a função resolve sozinha).
--  * Cada edição continua um volume completo: conta na série dela, tem lido, nota, crítica e leituras próprias.
--    Nenhuma contagem, view ou trigger muda.
--  * Amigos: o app casa as notas dos amigos com QUALQUER edição do grupo (chama `obra_amigos` por edição).
--  * Item com grupo que vira exemplar de outro volume passa o grupo para o principal (trigger).
--  * Ligar dois itens que já estão em grupos diferentes junta os grupos. Tirar uma edição do grupo desfaz o grupo
--    quando sobra só uma.
--
-- Compatibilidade: só acrescenta (coluna nula + duas funções). App antigo + banco novo ok.

begin;

alter table itens add column obra_grupo uuid;
create index idx_itens_obra_grupo on itens (user_id, obra_grupo) where obra_grupo is not null;

comment on column itens.obra_grupo is 'Mesma obra em outra edição (idioma, formato): itens do mesmo dono com o mesmo valor. Só no principal.';

-- ---------------------------------------------------------------------------------------------
-- Ligar como a mesma obra. Devolve o grupo. Security invoker: a RLS de `itens` limita aos itens do próprio usuário.
-- ---------------------------------------------------------------------------------------------
create or replace function item_definir_mesma_obra(p_item uuid, p_outro uuid)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  a itens%rowtype;
  b itens%rowtype;
  v_grupo uuid;
begin
  select * into a from itens where id = p_item;
  select * into b from itens where id = p_outro;
  if a.id is null or b.id is null or a.user_id <> b.user_id then
    raise exception 'item_nao_encontrado';
  end if;
  -- Exemplar de capa variante fala pelo principal (o mesmo volume).
  if a.variante_de is not null then select * into a from itens where id = a.variante_de; end if;
  if b.variante_de is not null then select * into b from itens where id = b.variante_de; end if;
  if a.id = b.id then
    raise exception 'mesma_obra_mesmo_volume';
  end if;

  if a.obra_grupo is not null and a.obra_grupo = b.obra_grupo then
    return a.obra_grupo;
  end if;

  v_grupo := coalesce(a.obra_grupo, b.obra_grupo, gen_random_uuid());
  -- Junta os dois grupos (se houver dois) no escolhido.
  update itens set obra_grupo = v_grupo
   where user_id = a.user_id
     and (id in (a.id, b.id)
          or (a.obra_grupo is not null and obra_grupo = a.obra_grupo)
          or (b.obra_grupo is not null and obra_grupo = b.obra_grupo));
  return v_grupo;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Tirar a edição do grupo. Se sobrar uma só, o grupo deixa de existir.
-- ---------------------------------------------------------------------------------------------
create or replace function item_sair_da_obra(p_item uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  a itens%rowtype;
  v_grupo uuid;
begin
  select * into a from itens where id = p_item;
  if a.id is null then
    raise exception 'item_nao_encontrado';
  end if;
  if a.variante_de is not null then select * into a from itens where id = a.variante_de; end if;
  v_grupo := a.obra_grupo;
  if v_grupo is null then
    return;
  end if;
  update itens set obra_grupo = null where id = a.id;
  if (select count(*) from itens where user_id = a.user_id and obra_grupo = v_grupo) < 2 then
    update itens set obra_grupo = null where user_id = a.user_id and obra_grupo = v_grupo;
  end if;
end;
$$;

-- Apagar uma edição pode deixar um grupo de um item só: limpa.
create or replace function itens_obra_grupo_limpar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.obra_grupo is not null
     and (select count(*) from itens where user_id = old.user_id and obra_grupo = old.obra_grupo) < 2 then
    update itens set obra_grupo = null where user_id = old.user_id and obra_grupo = old.obra_grupo;
  end if;
  return null;
end;
$$;

create trigger trg_itens_obra_grupo_limpar after delete on itens
  for each row execute function itens_obra_grupo_limpar();

-- Item com grupo de obra que entra como exemplar de outro volume (0041): o grupo passa para o principal (juntando
-- com o grupo dele, se houver), porque só o principal guarda o grupo.
create or replace function itens_obra_grupo_ao_virar_exemplar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_destino uuid;
begin
  if new.variante_de is null or new.obra_grupo is null then
    return null;
  end if;
  select coalesce(p.obra_grupo, new.obra_grupo) into v_destino from itens p where p.id = new.variante_de;
  update itens set obra_grupo = v_destino where id = new.variante_de;
  update itens set obra_grupo = v_destino where user_id = new.user_id and obra_grupo = new.obra_grupo and id <> new.id;
  update itens set obra_grupo = null where id = new.id;
  -- O principal pode ter ficado sozinho no grupo (a outra edição era justamente este item).
  if (select count(*) from itens where user_id = new.user_id and obra_grupo = v_destino) < 2 then
    update itens set obra_grupo = null where user_id = new.user_id and obra_grupo = v_destino;
  end if;
  return null;
end;
$$;

create trigger trg_itens_obra_grupo_exemplar after insert or update of variante_de on itens
  for each row execute function itens_obra_grupo_ao_virar_exemplar();

revoke all on function itens_obra_grupo_ao_virar_exemplar() from public, anon, authenticated;
revoke all on function item_definir_mesma_obra(uuid, uuid) from public, anon;
grant execute on function item_definir_mesma_obra(uuid, uuid) to authenticated;
revoke all on function item_sair_da_obra(uuid) from public, anon;
grant execute on function item_sair_da_obra(uuid) to authenticated;
revoke all on function itens_obra_grupo_limpar() from public, anon, authenticated;

commit;

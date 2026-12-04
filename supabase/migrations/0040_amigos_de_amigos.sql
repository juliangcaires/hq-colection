-- 0040 — amigos de amigos: no perfil de um amigo, a lista de amigos dele, com pedido de amizade.
--
-- Pré-requisito: 0039 aplicada.
--
-- A opção NASCE DESLIGADA (perfis antigos e novos) e vale nos dois sentidos: quem liga deixa os próprios
-- amigos verem a sua lista e passa a poder aparecer na lista deles. Sem ligar, a pessoa não mostra a lista
-- e não aparece na de ninguém. É uma coluna própria, fora de `escopo_amigos`: o link público não a conhece
-- (`escopo_valido` não muda).

begin;

alter table perfis add column if not exists lista_amigos_visivel boolean not null default false;

create or replace function amigos_lista_configurar(p_visivel boolean)
returns void
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  if auth.uid() is null then
    raise exception 'nao_autenticado';
  end if;
  if p_visivel is null then
    raise exception 'valor_invalido';
  end if;
  insert into perfis (user_id, lista_amigos_visivel) values (auth.uid(), p_visivel)
  on conflict (user_id) do update set lista_amigos_visivel = excluded.lista_amigos_visivel;
end;
$$;

-- Amigos de um amigo. NULL = não há lista para você (apelido inexistente, sem amizade aceita ou o dono não
-- ligou a opção: os casos não se distinguem). De cada pessoa saem só nome, apelido, foto e a sua relação
-- com ela; nada da coleção. Você nunca aparece, nem quem não ligou a opção.
create or replace function amigo_amigos(p_apelido text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, privado
as $$
declare
  v_dono uuid;
begin
  v_dono := privado.dono_por_apelido(p_apelido);
  if v_dono is null or not privado.sao_amigos(auth.uid(), v_dono) then
    return null;
  end if;
  if not exists (select 1 from perfis where user_id = v_dono and lista_amigos_visivel) then
    return null;
  end if;
  return (
    select coalesce(
             jsonb_agg(
               jsonb_build_object(
                 'apelido', p.apelido,
                 'nome', coalesce(p.nome_exibicao, p.apelido),
                 'avatar_url', p.avatar_url,
                 'relacao', case
                              when meu.id is null then 'nenhuma'
                              when meu.status = 'aceita' then 'amigo'
                              when meu.solicitante = auth.uid() then 'enviada'
                              else 'recebida'
                            end
               )
               order by lower(coalesce(p.nome_exibicao, p.apelido)), p.apelido
             ),
             '[]'::jsonb
           )
      from amizades a
      join perfis p on p.user_id = case when a.solicitante = v_dono then a.destinatario else a.solicitante end
      left join amizades meu
        on least(meu.solicitante, meu.destinatario) = least(auth.uid(), p.user_id)
       and greatest(meu.solicitante, meu.destinatario) = greatest(auth.uid(), p.user_id)
     where a.status = 'aceita'
       and v_dono in (a.solicitante, a.destinatario)
       and p.user_id <> auth.uid()
       and p.lista_amigos_visivel
       and p.apelido is not null
  );
end;
$$;

revoke all on function amigos_lista_configurar(boolean) from public, anon;
revoke all on function amigo_amigos(text) from public, anon;
grant execute on function amigos_lista_configurar(boolean) to authenticated;
grant execute on function amigo_amigos(text) to authenticated;

commit;

'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { executar } from '@/lib/executar'
import { ErroDeNegocio } from '@/lib/resultado'
import { lancarErroRpc } from '@/lib/rpc'
import { apelidoSchema, escopoSchema } from '@/lib/compartilhamento'
import { agendarPush } from '@/lib/push-servidor'

async function rpcComUsuario<T>(nome: string, args?: Record<string, unknown>): Promise<{ data: T; userId: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')
  const { data, error } = await supabase.rpc(nome, args)
  if (error) lancarErroRpc(error)
  return { data: data as T, userId: user.id }
}

async function rpcAutenticado<T>(nome: string, args?: Record<string, unknown>): Promise<T> {
  return (await rpcComUsuario<T>(nome, args)).data
}

/** Pede amizade pelo apelido. Só vale quando a outra pessoa aceitar (ou se ela já tinha pedido a você). */
async function solicitarAmizadeImpl(apelido: string) {
  const a = apelidoSchema.parse(apelido)
  const { data: amizadeId, userId } = await rpcComUsuario<string>('amizade_solicitar', { p_apelido: a })
  revalidatePath('/amigos')
  // Pedido novo avisa o destinatário; "pedir de volta" vira aceite e avisa quem pediu antes. Nunca derruba a ação.
  if (typeof amizadeId === 'string') await agendarPush({ autorId: userId, tipos: ['amizade_pedido', 'amizade_aceita'], refId: amizadeId })
}
export async function solicitarAmizade(apelido: string) {
  return executar(() => solicitarAmizadeImpl(apelido))
}

async function responderAmizadeImpl(id: string, aceitar: boolean) {
  const amizade = z.string().uuid().parse(id)
  const { userId } = await rpcComUsuario('amizade_responder', { p_amizade: amizade, p_aceitar: z.boolean().parse(aceitar) })
  revalidatePath('/amigos')
  if (aceitar) await agendarPush({ autorId: userId, tipos: ['amizade_aceita'], refId: amizade })
}
export async function responderAmizade(id: string, aceitar: boolean) {
  return executar(() => responderAmizadeImpl(id, aceitar))
}

/** Desfaz a amizade (ou cancela o pedido enviado). O acesso às coleções some na hora, nos dois sentidos. */
async function desfazerAmizadeImpl(id: string) {
  await rpcAutenticado('amizade_desfazer', { p_amizade: z.string().uuid().parse(id) })
  revalidatePath('/amigos')
}
export async function desfazerAmizade(id: string) {
  return executar(() => desfazerAmizadeImpl(id))
}

/** Convite por link: devolve o código (o endereço é `/amigos/convite/<código>`). Gerar outro invalida o anterior. */
async function gerarConviteImpl() {
  return rpcAutenticado<string>('convite_gerar')
}
export async function gerarConvite() {
  return executar(() => gerarConviteImpl())
}

const codigoSchema = z.string().regex(/^[0-9a-f]{32,64}$/, 'Convite inválido')

/** Quem abre o link e confirma fecha o aceite dos dois lados. Devolve o apelido do novo amigo. */
async function aceitarConviteImpl(codigo: string) {
  const { data: apelido, userId } = await rpcComUsuario<string>('convite_aceitar', { p_codigo: codigoSchema.parse(codigo) })
  revalidatePath('/amigos')
  // Quem gerou o convite fica sabendo (o aviso nasce do trigger; aqui só o push, que o banco não envia). O RPC não
  // devolve o id da amizade; o código do convite entra no freio para o 2º convite aceito em 10 min também avisar.
  await agendarPush({ autorId: userId, tipos: ['amizade_aceita'] }, { freio: codigo })
  return apelido
}
export async function aceitarConvite(codigo: string) {
  return executar(() => aceitarConviteImpl(codigo))
}

/** Seções que os amigos aceitos enxergam (independente do link público). */
async function atualizarEscopoDosAmigosImpl(escopo: string[]) {
  await rpcAutenticado('amigos_escopo_atualizar', { p_escopo: escopoSchema.parse(escopo) })
  revalidatePath('/amigos')
}
export async function atualizarEscopoDosAmigos(escopo: string[]) {
  return executar(() => atualizarEscopoDosAmigosImpl(escopo))
}

/** "Lista de amigos" (0040): meus amigos veem a minha lista e eu posso aparecer na deles. Nasce desligada. */
async function atualizarListaDeAmigosImpl(visivel: boolean) {
  await rpcAutenticado('amigos_lista_configurar', { p_visivel: z.boolean().parse(visivel) })
  revalidatePath('/amigos')
}
export async function atualizarListaDeAmigos(visivel: boolean) {
  return executar(() => atualizarListaDeAmigosImpl(visivel))
}

const itemIdSchema = z.string().uuid()

/** "Vou dar esse": reserva um desejo de um amigo. O dono da lista nunca vê a marcação. */
async function marcarPresenteImpl(itemId: string, apelido: string) {
  await rpcAutenticado('presente_marcar', { p_item: itemIdSchema.parse(itemId) })
  revalidatePath(`/amigos/${apelidoSchema.parse(apelido)}/desejos`)
}
export async function marcarPresente(itemId: string, apelido: string) {
  return executar(() => marcarPresenteImpl(itemId, apelido))
}

async function desmarcarPresenteImpl(itemId: string, apelido: string) {
  await rpcAutenticado('presente_desmarcar', { p_item: itemIdSchema.parse(itemId) })
  revalidatePath(`/amigos/${apelidoSchema.parse(apelido)}/desejos`)
}
export async function desmarcarPresente(itemId: string, apelido: string) {
  return executar(() => desmarcarPresenteImpl(itemId, apelido))
}

const chaveSchema = z.string().trim().min(1).max(300)

/** Busca entre os itens dos amigos (só o que eles compartilham) para o vínculo "é a mesma obra que...". */
async function buscarObrasDeAmigosImpl(termo: string) {
  const t = z.string().trim().max(80).parse(termo)
  if (t.length < 2) return []
  const dados = await rpcAutenticado<Record<string, unknown>[]>('amigos_buscar_obras', { p_termo: t })
  return (dados ?? []).map((r) => ({
    obraChave: String(r.obra_chave),
    apelido: (r.apelido as string | null) ?? null,
    nome: (r.nome_exibicao as string | null) ?? null,
    titulo: (r.titulo as string | null) ?? '',
    numeroVolume: r.numero_volume === null || r.numero_volume === undefined ? null : Number(r.numero_volume),
    serieNome: (r.serie_nome as string | null) ?? null,
  }))
}
export async function buscarObrasDeAmigos(termo: string) {
  return executar(() => buscarObrasDeAmigosImpl(termo))
}

/** "É a mesma obra que...": vale só na visão de quem vinculou. */
async function vincularObraImpl(obraChave: string, chaveAmigo: string, itemId: string) {
  await rpcAutenticado('obra_equivalencia_criar', { p_obra_chave: chaveSchema.parse(obraChave), p_chave_amigo: chaveSchema.parse(chaveAmigo) })
  revalidatePath(`/item/${z.string().uuid().parse(itemId)}`)
}
export async function vincularObra(obraChave: string, chaveAmigo: string, itemId: string) {
  return executar(() => vincularObraImpl(obraChave, chaveAmigo, itemId))
}

async function desvincularObraImpl(obraChave: string, chaveAmigo: string, itemId: string) {
  await rpcAutenticado('obra_equivalencia_desfazer', { p_obra_chave: chaveSchema.parse(obraChave), p_chave_amigo: chaveSchema.parse(chaveAmigo) })
  revalidatePath(`/item/${z.string().uuid().parse(itemId)}`)
}
export async function desvincularObra(obraChave: string, chaveAmigo: string, itemId: string) {
  return executar(() => desvincularObraImpl(obraChave, chaveAmigo, itemId))
}

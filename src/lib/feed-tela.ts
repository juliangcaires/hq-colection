/** O que a tela do Feed monta a partir dos posts já carregados (funções puras). Não decide quem vê o quê: isso é do banco. */

import { FUSO_DO_APP } from '@/lib/datas'
import { avaliacaoDoPost, ehPostDeLote, tituloDoPost, urlDeCapaDoFeed, type PostDoFeed, type VolumeDoLoteNoFeed } from '@/lib/feed'
import { normalizarTexto } from '@/lib/texto'

export type FiltroDoFeed = 'tudo' | 'critica' | 'eu'

export function temCritica(post: PostDoFeed): boolean {
  return Boolean(avaliacaoDoPost(post).critica) || Boolean(post.loteItens?.some((v) => v.critica))
}

/** `apelido` = só os posts daquela pessoa. "Você" é o filtro "eu". */
export function filtrarPosts(posts: PostDoFeed[], filtro: FiltroDoFeed, apelido: string | null = null): PostDoFeed[] {
  return posts.filter((p) => {
    if (apelido && p.apelido !== apelido) return false
    if (filtro === 'eu') return p.proprio
    if (filtro === 'critica') return temCritica(p)
    return true
  })
}

/** "AAAA-MM-DD" no fuso do app. */
export function diaDe(iso: string, fuso: string = FUSO_DO_APP): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
}

export function rotuloDoDia(dia: string, hoje: string): string {
  const diferenca = Math.round((Date.parse(hoje) - Date.parse(dia)) / 86_400_000)
  if (diferenca === 0) return 'Hoje'
  if (diferenca === 1) return 'Ontem'
  const [ano, mes, d] = dia.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    ...(dia.slice(0, 4) !== hoje.slice(0, 4) && { year: 'numeric' }),
  }).format(Date.UTC(ano, mes - 1, d))
}

/** Agrupa mantendo a ordem recebida (a lista já vem da mais nova para a mais velha). */
export function agruparPorDia<T>(itens: T[], quando: (item: T) => string, hoje: string): { dia: string; rotulo: string; itens: T[] }[] {
  const grupos: { dia: string; rotulo: string; itens: T[] }[] = []
  for (const item of itens) {
    const dia = diaDe(quando(item))
    const ultimo = grupos[grupos.length - 1]
    if (ultimo?.dia === dia) ultimo.itens.push(item)
    else grupos.push({ dia, rotulo: rotuloDoDia(dia, hoje), itens: [item] })
  }
  return grupos
}

const numero = (n: number) => `#${String(n).replace('.', ',')}`

/** "Berserk #6 a #10", "Berserk #2, #5 e #9" ou só "5 volumes" quando mistura séries. */
export function tituloDoLote(volumes: Pick<VolumeDoLoteNoFeed, 'serieNome' | 'numeroVolume'>[]): string {
  const total = `${volumes.length} volumes`
  const serie = volumes[0]?.serieNome
  if (!serie || volumes.some((v) => v.serieNome !== serie)) return total
  if (volumes.some((v) => v.numeroVolume === null)) return `${total} de ${serie}`
  const numeros = volumes.map((v) => v.numeroVolume!).sort((a, b) => a - b)
  if (numeros.every((n, i) => i === 0 || n === numeros[i - 1] + 1)) return `${serie} ${numero(numeros[0])} a ${numero(numeros[numeros.length - 1])}`
  if (numeros.length <= 3) return `${serie} ${numeros.slice(0, -1).map(numero).join(', ')} e ${numero(numeros[numeros.length - 1])}`
  return `${total} de ${serie}`
}

/** O título em uma linha: o card de lote não pode levar o nome da série de um volume só. */
export function tituloNaLinha(post: PostDoFeed): string {
  return !post.releitura && ehPostDeLote(post) ? tituloDoLote(post.loteItens) : tituloDoPost(post)
}

export function verboDoPost(post: Pick<PostDoFeed, 'releitura' | 'qtd' | 'loteItens'>): 'releu' | 'maratonou' | 'leu' {
  if (post.releitura) return 'releu'
  return Math.max(post.qtd, post.loteItens?.length ?? 0) >= 3 ? 'maratonou' : 'leu'
}

const SEMANA_MS = 7 * 86_400_000

function dosAmigosNaSemana(posts: PostDoFeed[], agora: Date): PostDoFeed[] {
  return posts.filter((p) => !p.proprio && agora.getTime() - Date.parse(p.marcadoEm) <= SEMANA_MS)
}

export type MelhorDaSemana = { itemId: string; titulo: string; quem: string; nota: number; capa: string | null }

/** As maiores notas dos amigos nos últimos 7 dias, uma por obra. */
export function melhoresDaSemana(posts: PostDoFeed[], agora: Date = new Date(), quantas = 3): MelhorDaSemana[] {
  const vistas = new Set<string>()
  return dosAmigosNaSemana(posts, agora)
    .map((p) => ({
      itemId: p.itemId,
      titulo: tituloNaLinha(p),
      quem: p.nome || p.apelido || 'Alguém',
      nota: avaliacaoDoPost(p).nota ?? 0,
      capa: urlDeCapaDoFeed(p),
    }))
    .filter((m) => m.nota > 0)
    .sort((a, b) => b.nota - a.nota)
    .filter((m) => !vistas.has(m.titulo) && Boolean(vistas.add(m.titulo)))
    .slice(0, quantas)
}

/** Capas do que os amigos leram na semana, para o cartão "Sua semana". */
export function capasDaSemana(posts: PostDoFeed[], agora: Date = new Date(), quantas = 3): string[] {
  const capas = dosAmigosNaSemana(posts, agora)
    .map((p) => urlDeCapaDoFeed(p))
    .filter((c): c is string => Boolean(c))
  return [...new Set(capas)].slice(0, quantas)
}

export type AmigoNaFileira = { apelido: string; nome: string; avatarUrl: string | null; novo: boolean }

/** Quem tem post novo primeiro, depois quem postou há menos tempo; quem não aparece no feed fica no fim. */
export function fileiraDeAmigos(
  amigos: { apelido: string; nome: string | null; avatarUrl: string | null }[],
  posts: PostDoFeed[],
  vistoEm: string | null
): AmigoNaFileira[] {
  const ultimo = new Map<string, number>()
  for (const p of posts) {
    if (p.proprio || !p.apelido) continue
    ultimo.set(p.apelido, Math.max(ultimo.get(p.apelido) ?? 0, Date.parse(p.marcadoEm)))
  }
  const visto = vistoEm ? Date.parse(vistoEm) : null
  return amigos
    .map((a) => ({
      apelido: a.apelido,
      nome: a.nome || a.apelido,
      avatarUrl: a.avatarUrl,
      // Sem visita registrada ninguém ganha anel: tudo seria "novo".
      novo: visto !== null && (ultimo.get(a.apelido) ?? 0) > visto,
    }))
    .sort((a, b) => Number(b.novo) - Number(a.novo) || (ultimo.get(b.apelido) ?? 0) - (ultimo.get(a.apelido) ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR'))
}

export type ItemDaFila = { id: string; titulo: string; serieNome: string | null; numeroVolume: number | null; capaUrl: string | null }
export type NaFilaENoFeed = ItemDaFila & { quem: string; nota: number | null }

function chaveDaObra(serie: string | null, titulo: string, volume: number | null): string {
  return serie && volume !== null ? `${normalizarTexto(serie)}#${volume}` : normalizarTexto(titulo)
}

/** O que está na minha fila e algum amigo acabou de ler (mesma série e número, ou mesmo título). */
export function naSuaFilaENoFeed(posts: PostDoFeed[], fila: ItemDaFila[], quantas = 3): NaFilaENoFeed[] {
  const daFila = new Map(fila.map((i) => [chaveDaObra(i.serieNome, i.titulo, i.numeroVolume), i]))
  const achados = new Map<string, NaFilaENoFeed>()
  for (const p of posts) {
    if (p.proprio) continue
    const lidos = p.loteItens?.length
      ? p.loteItens.map((v) => ({ chave: chaveDaObra(v.serieNome, v.titulo, v.numeroVolume), nota: v.nota }))
      : p.qtd <= 1
        ? [{ chave: chaveDaObra(p.serieNome, p.titulo, p.numeroVolume), nota: p.nota }]
        : []
    for (const { chave, nota } of lidos) {
      const item = daFila.get(chave)
      if (item && !achados.has(item.id)) achados.set(item.id, { ...item, quem: p.nome || p.apelido || 'Alguém', nota })
    }
  }
  return [...achados.values()].slice(0, quantas)
}

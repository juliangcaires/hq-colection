import type { EstadoItem } from '@/lib/types'

/**
 * "A caminho" (migration 0038): comprei (pedido em loja ou pré-venda), mas ainda não chegou. No banco o item continua
 * `estado = 'desejo'`, com `pedido_em` preenchido — por isso nada que conta `comprado` (coleção, progresso da série,
 * estatísticas) o enxerga. Ao chegar ("Chegou"), vira `comprado`; o `pedido_em` fica gravado como histórico, então
 * "a caminho" é SEMPRE as duas coisas juntas: desejo + pedido.
 */
export type ComPedido = { estado: EstadoItem; pedido_em: string | null; previsao_chegada?: string | null }

export function estaACaminho(item: ComPedido): boolean {
  return item.estado === 'desejo' && Boolean(item.pedido_em)
}

/** Atrasado: a previsão de chegada já passou (`hoje` em AAAA-MM-DD, no fuso do app). Sem previsão, nunca atrasa. */
export function estaAtrasado(item: ComPedido, hoje: string): boolean {
  return estaACaminho(item) && Boolean(item.previsao_chegada) && (item.previsao_chegada as string) < hoje
}

/** Separa os desejos em "a caminho" e os demais, mantendo a ordem de cada lado. */
export function separarACaminho<T extends ComPedido>(itens: T[]): { aCaminho: T[]; desejos: T[] } {
  const aCaminho: T[] = []
  const desejos: T[] = []
  for (const i of itens) (estaACaminho(i) ? aCaminho : desejos).push(i)
  return { aCaminho, desejos }
}

/** Ordem da seção "A caminho": previsão mais próxima primeiro (atrasados no topo), sem previsão por último; empate pelo pedido. */
export function ordenarACaminho<T extends ComPedido>(itens: T[]): T[] {
  return [...itens].sort((a, b) => {
    const pa = a.previsao_chegada ?? null
    const pb = b.previsao_chegada ?? null
    if (pa !== pb) {
      if (pa === null) return 1
      if (pb === null) return -1
      return pa < pb ? -1 : 1
    }
    return (a.pedido_em ?? '').localeCompare(b.pedido_em ?? '')
  })
}

/** AAAA-MM-DD → DD/MM/AAAA (vazio vira travessão). */
export function dataBr(iso: string | null | undefined): string {
  return iso ? iso.split('-').reverse().join('/') : '—'
}

/** Texto curto da chegada: "Chega em 05/12/2026", "Atrasado desde 05/12/2026" ou "Sem previsão". */
export function textoDaChegada(item: ComPedido, hoje: string): string {
  if (!item.previsao_chegada) return 'Sem previsão'
  return estaAtrasado(item, hoje) ? `Atrasado desde ${dataBr(item.previsao_chegada)}` : `Chega em ${dataBr(item.previsao_chegada)}`
}

/** Loja ou preço "preenchido": vazio (null, undefined, '') não conta — no lote, vazio quer dizer "manter o que está". */
function preenchido<T>(v: T | null | undefined | ''): v is T {
  return v !== null && v !== undefined && v !== ''
}

/**
 * Campos gravados por "A caminho" em lote: pedido e previsão sempre (previsão vazia = sem previsão); loja e preço só
 * quando vieram preenchidos — vazio mantém o que o item já tem (mesma regra do CSV).
 */
export function patchACaminho(d: {
  pedido_em: string
  previsao_chegada?: string | null
  loja?: string | null
  preco?: number | null
}): { pedido_em: string; previsao_chegada: string | null; loja?: string; preco?: number } {
  return {
    pedido_em: d.pedido_em,
    previsao_chegada: d.previsao_chegada || null,
    ...(preenchido(d.loja) && { loja: d.loja }),
    ...(preenchido(d.preco) && { preco: d.preco }),
  }
}

/**
 * Campos gravados por "Adquirir" em lote. Desejo comum: como sempre foi (loja/preço do diálogo, vazio = sem valor).
 * Item a caminho: a compra já tem loja e preço do pedido, então vazio mantém (igual ao "Chegou"); preenchido sobrescreve.
 */
export function patchAdquirir(
  d: { preco?: number | null; loja?: string | null; data_aquisicao: string },
  aCaminho: boolean
): { estado: 'comprado'; data_aquisicao: string; loja?: string | null; preco?: number | null } {
  const base = { estado: 'comprado' as const, data_aquisicao: d.data_aquisicao }
  if (!aCaminho) return { ...base, preco: d.preco ?? null, loja: d.loja || null }
  return {
    ...base,
    ...(preenchido(d.loja) && { loja: d.loja }),
    ...(preenchido(d.preco) && { preco: d.preco }),
  }
}

/**
 * Bloco da seção "A caminho" (0039): um item solto ou uma compra (itens marcados juntos no modo "mesma compra", com o
 * mesmo `compra_id`). Só vira compra com 2 ou mais itens ainda a caminho — o que sobrou sozinho volta a ser card comum.
 */
export type BlocoACaminho<T> = { tipo: 'item'; item: T } | { tipo: 'compra'; compraId: string; itens: T[] }

/**
 * Agrupa por compra mantendo a ordem de `ordenarACaminho`: o bloco da compra fica na posição do seu primeiro item
 * (a previsão mais próxima do grupo), então grupos e soltos seguem ordenados pela previsão, sem previsão por último.
 */
export function agruparACaminho<T extends ComPedido & { compra_id?: string | null }>(itens: T[]): BlocoACaminho<T>[] {
  const porCompra = new Map<string, T[]>()
  for (const i of itens) if (i.compra_id) porCompra.set(i.compra_id, [...(porCompra.get(i.compra_id) ?? []), i])
  const blocos: BlocoACaminho<T>[] = []
  const vistos = new Set<string>()
  for (const i of itens) {
    const grupo = i.compra_id ? porCompra.get(i.compra_id)! : null
    if (!grupo || grupo.length < 2) {
      blocos.push({ tipo: 'item', item: i })
    } else if (!vistos.has(i.compra_id!)) {
      vistos.add(i.compra_id!)
      blocos.push({ tipo: 'compra', compraId: i.compra_id!, itens: grupo })
    }
  }
  return blocos
}

/**
 * Cabeçalho de uma compra: loja (a única; "Várias lojas" se os itens foram editados para lojas diferentes), pedido e
 * previsão mais próximos, se há atrasado e o total do preço (null quando nenhum item tem preço).
 */
export function resumoDaCompra<T extends ComPedido & { loja?: string | null; preco?: number | null }>(
  itens: T[],
  hoje: string
): { loja: string | null; pedido_em: string | null; previsao_chegada: string | null; atrasado: boolean; total: number | null } {
  const lojas = Array.from(new Set(itens.map((i) => i.loja).filter((l): l is string => Boolean(l))))
  const menor = (vs: (string | null | undefined)[]) => vs.filter((v): v is string => Boolean(v)).sort()[0] ?? null
  const precos = itens.map((i) => i.preco).filter((p): p is number => p !== null && p !== undefined)
  return {
    loja: lojas.length === 0 ? null : lojas.length === 1 ? lojas[0] : 'Várias lojas',
    pedido_em: menor(itens.map((i) => i.pedido_em)),
    previsao_chegada: menor(itens.map((i) => i.previsao_chegada)),
    atrasado: itens.some((i) => estaAtrasado(i, hoje)),
    total: precos.length === 0 ? null : Math.round(precos.reduce((a, b) => a + b, 0) * 100) / 100,
  }
}

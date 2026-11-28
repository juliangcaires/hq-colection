import { numeroInvalido, parseNumeroPtBr } from '@/lib/numeros'
import { desembrulhar, type Resultado } from '@/lib/resultado'

/**
 * O que os diálogos "Adquirir" e "A caminho" enviam, sem React: dos campos digitados (texto) para a chamada de uma das
 * três ações de itens. O "Adquirir" tem no topo a escolha "Já chegou" (comprado, como sempre) / "Comprei, ainda não
 * chegou" (a caminho: continua desejo, com pedido/previsão das migrations 0038/0039). O "A caminho" é o segundo caso.
 */

/** Campos do "a caminho" como estão nos inputs (datas AAAA-MM-DD, preço em texto pt-BR). */
export type DadosACaminho = { pedido: string; previsao: string; loja: string; preco: string }
/** Com mais de um item: um pedido para todos (vira uma compra) ou cada um com sua data. */
export type ModoDaCompra = 'mesma' | 'cada'
export type Chegada = 'chegou' | 'a-caminho'
export type VolumeDoLote = { id: string; titulo: string }

/** Mensagem do primeiro problema dos dados (com o título do volume no modo "cada um"), ou null. */
export function problemaACaminho(d: DadosACaminho, titulo?: string): string | null {
  const de = titulo ? ` em "${titulo}"` : ''
  if (!d.pedido) return `Informe a data do pedido${de}`
  if (d.previsao && d.previsao < d.pedido) return `A previsão de chegada não pode ser antes do pedido${de}`
  if (numeroInvalido(d.preco)) return `Preço inválido${de}`
  return null
}

export function envioACaminho(d: DadosACaminho) {
  return {
    pedido_em: d.pedido,
    previsao_chegada: d.previsao || null,
    loja: d.loja || null,
    preco: parseNumeroPtBr(d.preco),
  }
}

export type PlanoDeEnvio =
  | { erro: string }
  | { acao: 'adquirir'; itemIds: string[]; dados: { preco: number | null; loja: string | null; data_aquisicao: string | null } }
  | { acao: 'a-caminho-lote'; itemIds: string[]; dados: ReturnType<typeof envioACaminho> }
  | { acao: 'a-caminho-por-item'; lista: (ReturnType<typeof envioACaminho> & { itemId: string })[] }

/**
 * Decide o que enviar. "Já chegou" = o Adquirir de sempre (preço, loja e data valem para todos). "Ainda não chegou":
 * com 2+ itens no modo "cada um", um envio por item; senão um só pedido para todos (o servidor liga os itens numa compra).
 * Loja e preço são os mesmos campos nas duas escolhas — o que foi digitado antes de trocar de opção continua valendo.
 */
export function planoDoEnvio(p: {
  chegada: Chegada
  modo: ModoDaCompra
  itens: VolumeDoLote[]
  /** Campos comuns: os do "a caminho" + a data de aquisição do "Já chegou". */
  comum: DadosACaminho & { data?: string }
  /** Modo "cada um": os dados de cada volume (quem não tem usa os comuns). */
  porItem?: Record<string, DadosACaminho>
}): PlanoDeEnvio {
  const { comum, itens } = p
  const itemIds = itens.map((i) => i.id)
  if (p.chegada === 'chegou') {
    if (numeroInvalido(comum.preco)) return { erro: 'Preço inválido' }
    return {
      acao: 'adquirir',
      itemIds,
      dados: { preco: parseNumeroPtBr(comum.preco), loja: comum.loja || null, data_aquisicao: comum.data || null },
    }
  }
  if (itens.length > 1 && p.modo === 'cada') {
    const dadosDe = (id: string) => p.porItem?.[id] ?? comum
    const erro = itens.map((i) => problemaACaminho(dadosDe(i.id), i.titulo)).find(Boolean)
    if (erro) return { erro }
    return { acao: 'a-caminho-por-item', lista: itens.map((i) => ({ itemId: i.id, ...envioACaminho(dadosDe(i.id)) })) }
  }
  const erro = problemaACaminho(comum)
  if (erro) return { erro }
  return { acao: 'a-caminho-lote', itemIds, dados: envioACaminho(comum) }
}

/** Texto do aviso depois de marcar a caminho: quantos foram e quantos o servidor ignorou (não eram desejo). */
export function textoDoACaminho(total: number, marcados: number): string {
  const ignorados = total - marcados
  return (
    `${marcados} ${marcados === 1 ? 'item marcado' : 'itens marcados'} como a caminho` +
    (ignorados > 0 ? ` (${ignorados} não ${ignorados === 1 ? 'era desejo' : 'eram desejos'})` : '')
  )
}

type Envio = Exclude<PlanoDeEnvio, { erro: string }>
type Acao<A extends unknown[]> = (...args: A) => Promise<Resultado<number>>

/**
 * Chama a ação do plano e devolve quantos itens foram gravados. As ações vêm de fora (no app, as Server Actions de
 * `itens/actions.ts`; nos testes, as mesmas com banco falso), então isto continua sem React e sem servidor.
 */
export async function enviarPlano(
  plano: Envio,
  acoes: {
    marcarAdquiriEmLote: Acao<[string[], Extract<Envio, { acao: 'adquirir' }>['dados']]>
    marcarACaminhoEmLote: Acao<[string[], Extract<Envio, { acao: 'a-caminho-lote' }>['dados']]>
    marcarACaminhoPorItem: Acao<[Extract<Envio, { acao: 'a-caminho-por-item' }>['lista']]>
  }
): Promise<number> {
  switch (plano.acao) {
    case 'adquirir':
      return desembrulhar(await acoes.marcarAdquiriEmLote(plano.itemIds, plano.dados))
    case 'a-caminho-lote':
      return desembrulhar(await acoes.marcarACaminhoEmLote(plano.itemIds, plano.dados))
    case 'a-caminho-por-item':
      return desembrulhar(await acoes.marcarACaminhoPorItem(plano.lista))
  }
}

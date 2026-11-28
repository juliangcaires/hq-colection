import Image from 'next/image'
import Link from 'next/link'
import { Truck } from 'lucide-react'
import type { ItemDeLista } from '@/lib/queries'
import { ChegouButton } from '@/components/itens/chegou-button'
import { SecaoRecolhivel } from '@/components/itens/secao-recolhivel'
import { agruparACaminho, dataBr, estaAtrasado, resumoDaCompra, textoDaChegada } from '@/lib/a-caminho'
import { hrefDoItem } from '@/lib/navegacao-item'
import { cn } from '@/lib/utils'

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Seção "A caminho" de Desejos: o que já foi comprado (pedido ou pré-venda) e ainda não chegou, no topo da tela,
 * ordenado pela previsão (quem chega antes primeiro; sem previsão por último). Atrasado = previsão já passou: borda,
 * selo e texto em vermelho. Cada card tem o "Chegou", que move o item para a coleção. Itens da mesma compra (0039)
 * aparecem juntos, com o resumo da compra e o "Chegou (N)" que recebe a compra inteira. O cabeçalho recolhe a seção
 * (fica só título, contagem e atrasados), e o aparelho lembra.
 */
export function ACaminhoSecao({
  itens,
  capas,
  hoje,
  de,
}: {
  /** Já ordenados (`ordenarACaminho`). */
  itens: ItemDeLista[]
  capas: Map<string, string>
  /** Hoje (AAAA-MM-DD) no fuso do app. */
  hoje: string
  de: string
}) {
  if (itens.length === 0) return null
  const atrasados = itens.filter((i) => estaAtrasado(i, hoje)).length
  const blocos = agruparACaminho(itens)

  return (
    <SecaoRecolhivel
      chave="hq:desejos:a-caminho-recolhida"
      className="rounded-2xl border border-link/40 bg-link/[0.06] p-3.5 lg:p-[18px]"
      titulo={
        <>
          <Truck className="size-5 text-link" aria-hidden />
          A caminho
        </>
      }
      extra={
        <>
          <span className="font-sans text-sm font-normal text-muted-foreground">
            {itens.length} {itens.length === 1 ? 'comprado que ainda não chegou' : 'comprados que ainda não chegaram'}
          </span>
          {atrasados > 0 && (
            <span className="rounded-full border border-destructive/60 px-2.5 py-0.5 font-sans text-xs font-semibold text-danger-text">
              {atrasados} {atrasados === 1 ? 'atrasado' : 'atrasados'}
            </span>
          )}
        </>
      }
    >
      <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {blocos.map((b) =>
          b.tipo === 'item' ? (
            <li key={b.item.id}>
              <ACaminhoCard item={b.item} capaUrl={capas.get(b.item.capa_url ?? '') ?? null} hoje={hoje} de={de} />
            </li>
          ) : (
            <li key={b.compraId} className="col-span-full">
              <ACaminhoCompra itens={b.itens} capas={capas} hoje={hoje} de={de} />
            </li>
          )
        )}
      </ul>
    </SecaoRecolhivel>
  )
}

/** Uma compra (itens marcados juntos): cabeçalho com loja, pedido, previsão (vermelho se atrasou) e total; "Chegou (N)". */
function ACaminhoCompra({
  itens,
  capas,
  hoje,
  de,
}: {
  itens: ItemDeLista[]
  capas: Map<string, string>
  hoje: string
  de: string
}) {
  const r = resumoDaCompra(itens, hoje)
  const chegada = !r.previsao_chegada
    ? 'Sem previsão'
    : r.atrasado
      ? `Atrasado desde ${dataBr(r.previsao_chegada)}`
      : `Chega em ${dataBr(r.previsao_chegada)}`
  const detalhes = [r.loja, r.pedido_em ? `pedido em ${dataBr(r.pedido_em)}` : null, r.total !== null ? `total ${BRL.format(r.total)}` : null]
    .filter(Boolean)
    .join(' · ')

  return (
    <div
      role="group"
      aria-label={`Compra com ${itens.length} itens`}
      className={cn('flex flex-col gap-2.5 rounded-xl border bg-card/60 p-2.5', r.atrasado ? 'border-destructive/70' : 'border-link/50')}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-semibold text-foreground">
            Mesma compra · {itens.length} itens
          </span>
          <span className={cn('text-xs font-semibold', r.atrasado ? 'text-danger-text' : 'text-link')}>{chegada}</span>
          {detalhes && <span className="text-xs text-muted-foreground">{detalhes}</span>}
        </div>
        <ChegouButton itemIds={itens.map((i) => i.id)} rotulo={`Chegou (${itens.length})`} className="shrink-0 px-3" />
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {itens.map((item) => (
          <li key={item.id}>
            <ACaminhoCard item={item} capaUrl={capas.get(item.capa_url ?? '') ?? null} hoje={hoje} de={de} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function ACaminhoCard({
  item,
  capaUrl,
  hoje,
  de,
}: {
  item: ItemDeLista
  capaUrl: string | null
  hoje: string
  de: string
}) {
  const atrasado = estaAtrasado(item, hoje)
  const compra = [item.loja, item.preco !== null ? BRL.format(item.preco) : null].filter(Boolean).join(' · ')

  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-xl border bg-card p-2.5',
        atrasado ? 'border-destructive/70' : 'border-border'
      )}
    >
      <Link
        href={hrefDoItem(item.id, de)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="relative aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-md border-2 border-dashed border-link bg-surface-2">
          {capaUrl ? (
            <Image unoptimized src={capaUrl} alt={item.titulo} fill sizes="56px" className="object-cover" />
          ) : (
            <span className="flex h-full items-end p-1 font-heading text-[9px] leading-tight font-extrabold text-foreground/80">
              {item.titulo}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold text-foreground">{item.titulo}</span>
          {item.serie && <span className="truncate text-xs text-muted-foreground">{item.serie.nome}</span>}
          <span className={cn('text-xs font-semibold', atrasado ? 'text-danger-text' : 'text-link')}>{textoDaChegada(item, hoje)}</span>
          {compra && <span className="truncate text-xs text-muted-foreground">{compra}</span>}
        </div>
      </Link>
      <ChegouButton itemIds={[item.id]} titulo={item.titulo} className="shrink-0 px-3" />
    </div>
  )
}

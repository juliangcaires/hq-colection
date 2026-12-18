'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDownUp, Layers, LayoutGrid, Search, SlidersHorizontal, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FolhaDeFiltros, TIPO_OPCOES } from '@/components/filtros/folha-de-filtros'
import { PopoverDeFiltro, PopoverMaisFiltros } from '@/components/filtros/popovers-de-filtro'
import { useFiltros } from '@/components/filtros/usar-filtros'
import {
  chipsAtivos,
  comFiltro,
  dimensoesDaBarra,
  montarDimensoes,
  semFiltros,
  type SerieDoFiltro,
} from '@/lib/filtros-da-tela'
import type { Contagens } from '@/lib/colecao'
import { cn } from '@/lib/utils'
import type { TagLite } from '@/lib/types'

export type DadosDosFiltros = {
  series: SerieDoFiltro[]
  tags: TagLite[]
  contagens: Contagens
  /** Itens que casam com os filtros atuais. */
  total: number
  /** Total sem filtro nenhum, para "132 de 248 itens". */
  totalGeral: number
}

/**
 * Filtros da Coleção e dos Desejos. Celular: busca, botão que abre a folha, chips dos filtros ativos e a linha de
 * ordenação. Desktop: busca, tipo e ordenação em uma linha; embaixo, um botão com popover por filtro. Tudo na URL.
 */
export function BarraDeFiltros({
  series,
  tags,
  contagens,
  total,
  totalGeral,
  ordens,
  ordemPadrao,
  valorAgrupado,
  comEstado = false,
  comSemIsbn = false,
  extra,
}: DadosDosFiltros & {
  ordens: { valor: string; label: string }[]
  ordemPadrao: string
  /** Valor de `?agrupar=` que liga a visão por série ("1" na Coleção, "serie" nos Desejos). */
  valorAgrupado: string
  comEstado?: boolean
  comSemIsbn?: boolean
  /** Ex.: o botão "Selecionar" dos Desejos. */
  extra?: ReactNode
}) {
  const { params, navegar, pendente } = useFiltros()
  const [folha, setFolha] = useState(false)
  const [busca, setBusca] = useState(params.get('busca') ?? '')

  // A URL é a fonte da verdade: voltar no histórico ou "Limpar" trazem a caixa junto.
  const buscaDaUrl = params.get('busca') ?? ''
  const [sincronizada, setSincronizada] = useState(buscaDaUrl)
  if (buscaDaUrl !== sincronizada) {
    setSincronizada(buscaDaUrl)
    setBusca(buscaDaUrl)
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (busca !== buscaDaUrl) navegar(comFiltro(params, 'busca', busca || null))
    }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca])

  const dimensoes = montarDimensoes({ series, tags, contagens, params, comEstado })
  const chips = chipsAtivos(dimensoes, params)
  const { fixas, escondidas } = dimensoesDaBarra(dimensoes, params)
  const filtrando = chips.length > 0 || Boolean(buscaDaUrl)
  const agrupado = params.get('agrupar') === valorAgrupado
  const ordem = params.get('ordem') ?? ordemPadrao
  const ordemItems = ordens.map((o) => ({ value: o.valor, label: o.label }))

  const ordenacao = (classe: string, comRotulo: boolean) => (
    <Select items={ordemItems} value={ordem} onValueChange={(v) => navegar(comFiltro(params, 'ordem', v === ordemPadrao ? null : v))}>
      <SelectTrigger aria-label="Ordenar" className={cn('w-auto gap-2 text-sm', classe)}>
        {comRotulo ? <span className="text-muted-foreground">Ordenar:</span> : <ArrowDownUp className="size-4" aria-hidden />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ordens.map((o) => (
          <SelectItem key={o.valor} value={o.valor}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  const exibicao = (
    <div role="group" aria-label="Exibição" className="flex shrink-0 gap-0.5 rounded-xl border border-border bg-card p-[3px]">
      {(
        [
          [false, 'Grade', 'Grade', LayoutGrid],
          [true, 'Agrupar por série', 'Por série', Layers],
        ] as const
      ).map(([valor, nome, curto, Icon]) => (
        <button
          key={nome}
          type="button"
          aria-label={nome}
          aria-pressed={agrupado === valor}
          onClick={() => navegar(comFiltro(params, 'agrupar', valor ? valorAgrupado : null))}
          className={cn(
            'flex h-9 min-w-11 items-center justify-center rounded-[9px] px-3 text-[13px]',
            agrupado === valor ? 'bg-foreground font-semibold text-background' : 'text-muted-foreground'
          )}
        >
          <Icon className="size-4 lg:hidden" aria-hidden />
          <span className="hidden lg:inline">{curto}</span>
        </button>
      ))}
    </div>
  )

  return (
    <section aria-label="Busca e filtros" aria-busy={pendente} className="flex flex-col gap-2.5 lg:gap-3">
      {/* A lista vem do servidor: sem isto, filtrar parece não fazer nada até a resposta chegar. */}
      {pendente && <div role="status" aria-label="Carregando" className="fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-primary" />}

      <div className="flex items-center gap-2 lg:gap-2.5">
        <div className="relative min-w-0 flex-1 lg:w-[420px] lg:flex-none">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Buscar por título, série, ISBN, autor ou editora"
            placeholder="Título, série, ISBN, autor, editora…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-[46px] rounded-xl bg-surface-2 pl-10 lg:h-11"
          />
        </div>
        <button
          type="button"
          onClick={() => setFolha(true)}
          aria-label={chips.length > 0 ? `Filtros, ${chips.length} ${chips.length === 1 ? 'ativo' : 'ativos'}` : 'Filtros'}
          className={cn(
            'relative flex size-[46px] shrink-0 items-center justify-center rounded-xl border lg:hidden',
            chips.length > 0 ? 'border-primary bg-primary/15' : 'border-border bg-card'
          )}
        >
          <SlidersHorizontal className="size-5" aria-hidden />
          {chips.length > 0 && (
            <span aria-hidden className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
              {chips.length}
            </span>
          )}
        </button>
        <SegmentedControl
          ariaLabel="Tipo"
          options={TIPO_OPCOES}
          value={params.get('tipo') ?? 'todos'}
          onChange={(v) => navegar(comFiltro(params, 'tipo', v === 'todos' ? null : v))}
          className="hidden h-11 gap-0.5 p-[3px] lg:flex [&>button]:h-9"
        />
        <div className="ml-auto hidden items-center gap-2.5 lg:flex">
          {ordenacao('h-11 rounded-xl border-border bg-card', true)}
          {exibicao}
        </div>
      </div>

      {chips.length > 0 && (
        <ul aria-label="Filtros ativos" className="-mx-5 flex gap-2 overflow-x-auto px-5 py-1 lg:hidden">
          {chips.map((c) => (
            <li key={c.param} className="shrink-0">
              <button
                type="button"
                onClick={() => navegar(comFiltro(params, c.param, null))}
                aria-label={`Remover filtro ${c.label} ${c.valor}`}
                className="relative flex h-9 items-center gap-1.5 rounded-full border border-primary bg-primary/15 pr-2.5 pl-3.5 text-[13px] whitespace-nowrap before:absolute before:inset-x-0 before:-inset-y-1"
              >
                {c.label && <span className="text-muted-foreground">{c.label}</span>}
                <span className="max-w-44 truncate">{c.valor}</span>
                <X className="size-3.5 text-link" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2 lg:hidden">
        {ordenacao('h-11 border-0 bg-transparent px-1 dark:bg-transparent', false)}
        <div className="flex items-center gap-1">
          {extra}
          {exibicao}
        </div>
      </div>

      <div className="hidden flex-wrap items-center gap-2 lg:flex">
        {fixas.map((d) => (
          <PopoverDeFiltro key={d.param} dimensao={d} params={params} navegar={navegar} />
        ))}
        <PopoverMaisFiltros dimensoes={escondidas} params={params} navegar={navegar} comSemIsbn={comSemIsbn} />
        {params.get('capa') === 'sem' && <Ligado rotulo="Sem capa" onClick={() => navegar(comFiltro(params, 'capa', null))} />}
        {params.get('isbn') === 'sem' && <Ligado rotulo="Sem ISBN" onClick={() => navegar(comFiltro(params, 'isbn', null))} />}
        <span aria-hidden className="mx-1.5 h-[22px] w-px bg-border" />
        <span className="text-[13px] text-muted-foreground tabular-nums" aria-live="polite">
          {filtrando ? `${total} de ${totalGeral}` : total} {(filtrando ? totalGeral : total) === 1 ? 'item' : 'itens'}
        </span>
        {filtrando && (
          <button
            type="button"
            onClick={() => {
              setBusca('')
              navegar(semFiltros(params))
            }}
            className="h-11 px-1.5 text-[13px] text-link"
          >
            Limpar filtros
          </button>
        )}
        {extra && <div className="ml-auto">{extra}</div>}
      </div>

      <FolhaDeFiltros aberta={folha} onAbertaChange={setFolha} dimensoes={dimensoes} params={params} navegar={navegar} total={total} comSemIsbn={comSemIsbn} />
    </section>
  )
}

function Ligado({ rotulo, onClick }: { rotulo: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Remover filtro ${rotulo}`} className="flex h-11 items-center gap-1.5 rounded-full border border-primary bg-primary/15 pr-3 pl-3.5 text-sm">
      {rotulo}
      <X className="size-3.5 text-link" aria-hidden />
    </button>
  )
}

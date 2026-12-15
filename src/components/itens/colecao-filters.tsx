'use client'

import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Button } from '@/components/ui/button'
import { OpcaoFilter, type ModoDeCombinacao } from '@/components/itens/opcao-filter'
import { TIPOS_TAG_DEDICADOS } from '@/lib/tags-por-tipo'
import type { TagLite, TipoObra, TipoTag } from '@/lib/types'

type SerieOpcao = { id: string; nome: string; tagIds: string[] }

const ESTADO_OPCOES = [
  { id: 'desejo', nome: 'Desejo' },
  { id: 'a_caminho', nome: 'A caminho' },
  { id: 'comprado', nome: 'Comprado' },
  { id: 'lido', nome: 'Lido' },
]

/** Editora é única no cadastro do item, mas no filtro dá para escolher várias ("Panini ou JBC"). */
const MULTIPLA_NO_FILTRO: Partial<Record<TipoTag, boolean>> = { editora: true }
/** "Todas" não faz sentido onde o item tem um valor só (editora). */
const ACEITA_TODAS = (tipo: TipoTag) => tipo !== 'editora'

const TIPO_OPCOES: { value: 'todos' | TipoObra; label: string }[] = [
  { value: 'todos', label: 'Todos' },
  { value: 'hq', label: 'HQ' },
  { value: 'manga', label: 'Mangá' },
]

const CHIP = 'h-11 shrink-0 rounded-full px-3.5 text-sm'

function idsDoParam(searchParams: URLSearchParams, key: string): string[] {
  const raw = searchParams.get(key)
  return raw ? raw.split(',').filter(Boolean) : []
}

export function ColecaoFilters({
  series,
  tags,
  mostrarEstado = true,
  mostrarAgrupar = true,
  mostrarSemCapa = true,
  mostrarSemIsbn = true,
}: {
  series: SerieOpcao[]
  tags: TagLite[]
  mostrarEstado?: boolean
  mostrarAgrupar?: boolean
  mostrarSemCapa?: boolean
  mostrarSemIsbn?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [busca, setBusca] = useState(searchParams.get('busca') ?? '')
  const [isPending, startTransition] = useTransition()

  function setParam(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams.toString())
    if (value) params.set(key, value)
    else params.delete(key)
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`)
    })
  }

  // A URL é a fonte da verdade: voltar/avançar no histórico ou "Limpar filtros" trazem a caixa junto.
  const buscaDaUrl = searchParams.get('busca') ?? ''
  const [buscaSincronizada, setBuscaSincronizada] = useState(buscaDaUrl)
  if (buscaDaUrl !== buscaSincronizada) {
    setBuscaSincronizada(buscaDaUrl)
    setBusca(buscaDaUrl)
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (busca !== (searchParams.get('busca') ?? '')) setParam('busca', busca || null)
    }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca])

  const agrupar = searchParams.get('agrupar') === '1'
  const semCapa = searchParams.get('capa') === 'sem'
  const semIsbn = searchParams.get('isbn') === 'sem'
  const editoraIds = idsDoParam(searchParams, 'editora')
  const tiposTodas = idsDoParam(searchParams, 'todas')

  // Cascata: com editora(s) escolhida(s), só as séries delas entram na lista.
  const seriesVisiveis = series.filter((s) => editoraIds.length === 0 || editoraIds.some((id) => s.tagIds.includes(id)))
  const serieIds = idsDoParam(searchParams, 'serie')

  function setModo(tipo: TipoTag, modo: ModoDeCombinacao) {
    const novos = new Set(tiposTodas)
    if (modo === 'todas') novos.add(tipo)
    else novos.delete(tipo)
    setParam('todas', novos.size > 0 ? [...novos].join(',') : null)
  }

  return (
    <div
      className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:rounded-[14px] lg:border lg:border-border lg:bg-card lg:p-3"
      aria-busy={isPending}
    >
      {/* A lista é renderizada no servidor: sem isto, filtrar parece não fazer nada até a resposta chegar. */}
      {isPending && (
        <div role="status" aria-label="Carregando" className="fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-primary" />
      )}
      <div className="relative lg:w-64">
        <Search
          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          aria-label="Buscar por título, série, ISBN, autor ou editora"
          placeholder="Título, série, ISBN, autor, editora..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="h-12 rounded-xl bg-surface-2 pl-10"
        />
      </div>

      <SegmentedControl
        ariaLabel="Tipo"
        options={TIPO_OPCOES}
        value={(searchParams.get('tipo') as TipoObra | null) ?? 'todos'}
        onChange={(v) => setParam('tipo', v === 'todos' ? null : v)}
        className="lg:w-64"
      />

      <div className="-mx-5 flex items-center gap-2 overflow-x-auto px-5 lg:mx-0 lg:contents lg:overflow-visible lg:px-0">
      {mostrarEstado && (
        <OpcaoFilter
          label="Estado"
          multiple
          options={ESTADO_OPCOES}
          selectedIds={idsDoParam(searchParams, 'estado')}
          onChange={(ids) => setParam('estado', ids.length > 0 ? ids.join(',') : null)}
        />
      )}

      <OpcaoFilter
        label="Série"
        multiple
        options={seriesVisiveis}
        selectedIds={serieIds}
        onChange={(ids) => setParam('serie', ids.length > 0 ? ids.join(',') : null)}
        // O nome sai da lista COMPLETA: se a cascata por editora esconder a série
        // escolhida, o filtro continua ativo e precisa continuar se identificando.
        nomeSelecionado={(id) => series.find((s) => s.id === id)?.nome}
      />

      {TIPOS_TAG_DEDICADOS.map(({ tipo, label, multiple }) => {
        const key = tipo as TipoTag
        const selectedIds = idsDoParam(searchParams, key)
        return (
          <OpcaoFilter
            key={key}
            label={label}
            multiple={MULTIPLA_NO_FILTRO[key] ?? multiple}
            options={tags.filter((t) => t.tipo === key)}
            selectedIds={selectedIds}
            onChange={(ids) => setParam(key, ids.length > 0 ? ids.join(',') : null)}
            modo={tiposTodas.includes(key) ? 'todas' : 'qualquer'}
            onModoChange={ACEITA_TODAS(key) ? (m) => setModo(key, m) : undefined}
          />
        )
      })}

      {mostrarAgrupar && (
        <Button
          variant="outline"
          aria-pressed={agrupar}
          className={cn(CHIP, agrupar ? 'border-primary bg-primary/15' : 'bg-card')}
          onClick={() => setParam('agrupar', agrupar ? null : '1')}
        >
          Agrupar por série
        </Button>
      )}

      {mostrarSemCapa && (
        <Button
          variant="outline"
          aria-pressed={semCapa}
          className={cn(CHIP, semCapa ? 'border-primary bg-primary/15' : 'bg-card')}
          onClick={() => setParam('capa', semCapa ? null : 'sem')}
        >
          Sem capa
        </Button>
      )}

      {mostrarSemIsbn && (
        <Button
          variant="outline"
          aria-pressed={semIsbn}
          className={cn(CHIP, semIsbn ? 'border-primary bg-primary/15' : 'bg-card')}
          onClick={() => setParam('isbn', semIsbn ? null : 'sem')}
        >
          Sem ISBN
        </Button>
      )}

      <Button
        variant="ghost"
        className="h-11 shrink-0 rounded-full px-3.5 text-link"
        onClick={() => {
          setBusca('')
          startTransition(() => router.push(pathname))
        }}
      >
        Limpar busca e filtros
      </Button>
      </div>
    </div>
  )
}

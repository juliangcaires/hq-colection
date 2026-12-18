'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ListaDeOpcoes } from '@/components/filtros/lista-de-opcoes'
import { comFiltro, comModoTodas, idsDoParam, maisUsadas, semFiltros, valorDoFiltro, type Dimensao } from '@/lib/filtros-da-tela'
import { cn } from '@/lib/utils'

export const TIPO_OPCOES = [
  { value: 'todos', label: 'Todos' },
  { value: 'hq', label: 'HQ' },
  { value: 'manga', label: 'Mangá' },
]

const TITULO_DE_BLOCO = 'text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase'
const EDITORAS_A_VISTA = 5

/** Folha de filtros do celular. Aplica na hora; o botão do rodapé só fecha. */
export function FolhaDeFiltros({
  aberta,
  onAbertaChange,
  dimensoes,
  params,
  navegar,
  total,
  comSemIsbn,
}: {
  aberta: boolean
  onAbertaChange: (aberta: boolean) => void
  dimensoes: Dimensao[]
  params: URLSearchParams
  navegar: (params: URLSearchParams) => void
  total: number
  comSemIsbn: boolean
}) {
  const [secao, setSecao] = useState<string | null>(null)
  const aberto = dimensoes.find((d) => d.param === secao) ?? null
  const estado = dimensoes.find((d) => d.param === 'estado')
  const editora = dimensoes.find((d) => d.param === 'editora')
  const demais = dimensoes.filter((d) => d.param !== 'estado' && d.param !== 'editora')

  function alternar(param: string, id: string) {
    const atuais = idsDoParam(params, param)
    navegar(comFiltro(params, param, atuais.includes(id) ? atuais.filter((x) => x !== id) : [...atuais, id]))
  }

  const chip = (marcado: boolean, tracejado = false) =>
    cn(
      'h-11 rounded-full border px-3.5 text-sm',
      marcado
        ? 'border-primary bg-primary font-semibold text-primary-foreground'
        : tracejado
          ? 'border-dashed border-warning text-warning-text'
          : 'border-border text-foreground'
    )

  return (
    <Sheet
      open={aberta}
      onOpenChange={(v) => {
        if (!v) setSecao(null)
        onAbertaChange(v)
      }}
    >
      <SheetContent className="gap-0 pb-0">
        <header className="flex items-center justify-between gap-2 py-1.5">
          {aberto ? (
            <button type="button" onClick={() => setSecao(null)} className="-ml-2 flex h-11 items-center gap-1 pr-2 text-sm text-link">
              <ChevronLeft className="size-4" aria-hidden />
              Filtros
            </button>
          ) : null}
          <SheetTitle className="font-heading text-xl font-extrabold">{aberto?.label ?? 'Filtros'}</SheetTitle>
          <button
            type="button"
            onClick={() => navegar(aberto ? comFiltro(params, aberto.param, null) : semFiltros(params))}
            className="ml-auto h-11 px-2 text-sm text-link"
          >
            {aberto ? 'Limpar' : 'Limpar tudo'}
          </button>
        </header>

        {aberto ? (
          <ListaDeOpcoes
            key={aberto.param}
            dimensao={aberto}
            marcadas={idsDoParam(params, aberto.param)}
            onAlternar={(id) => alternar(aberto.param, id)}
            todas={idsDoParam(params, 'todas').includes(aberto.param)}
            onTodas={(v) => navegar(comModoTodas(params, aberto.param, v))}
            className="max-h-[52dvh]"
          />
        ) : (
          <div className="flex flex-col gap-5 py-1">
            <div className="flex flex-col gap-2">
              <span className={TITULO_DE_BLOCO}>Tipo</span>
              <SegmentedControl
                ariaLabel="Tipo"
                options={TIPO_OPCOES}
                value={params.get('tipo') ?? 'todos'}
                onChange={(v) => navegar(comFiltro(params, 'tipo', v === 'todos' ? null : v))}
                className="bg-surface-2"
              />
            </div>

            {estado && (
              <div className="flex flex-col gap-2">
                <span className={TITULO_DE_BLOCO}>Estado</span>
                <div className="flex flex-wrap gap-2">
                  {estado.opcoes.map((o) => {
                    const marcado = idsDoParam(params, 'estado').includes(o.id)
                    return (
                      <button key={o.id} type="button" aria-pressed={marcado} onClick={() => alternar('estado', o.id)} className={chip(marcado, o.id === 'desejo')}>
                        {marcado ? '✓ ' : ''}
                        {o.nome}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {editora && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className={TITULO_DE_BLOCO}>Editora</span>
                  {editora.opcoes.length > EDITORAS_A_VISTA && (
                    <button type="button" onClick={() => setSecao('editora')} className="h-8 text-[13px] text-link">
                      Ver as {editora.opcoes.length}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {maisUsadas(editora.opcoes, idsDoParam(params, 'editora'), EDITORAS_A_VISTA).map((o) => {
                    const marcado = idsDoParam(params, 'editora').includes(o.id)
                    return (
                      <button key={o.id} type="button" aria-pressed={marcado} onClick={() => alternar('editora', o.id)} className={chip(marcado)}>
                        {marcado ? '✓ ' : ''}
                        {o.nome}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-col">
              <span className={cn(TITULO_DE_BLOCO, 'mb-1')}>Mais filtros</span>
              {demais.map((d) => {
                const ids = idsDoParam(params, d.param)
                return (
                  <button key={d.param} type="button" onClick={() => setSecao(d.param)} className="flex h-[46px] items-center justify-between gap-3 border-b border-border text-left text-[15px]">
                    <span>{d.label}</span>
                    <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
                      <span className="truncate">{ids.length > 0 ? valorDoFiltro(d, ids) : ''}</span>
                      <ChevronRight className="size-4 shrink-0" aria-hidden />
                    </span>
                  </button>
                )
              })}
              {[
                { param: 'capa', label: 'Sem capa' },
                ...(comSemIsbn ? [{ param: 'isbn', label: 'Sem ISBN' }] : []),
              ].map(({ param, label }) => {
                const ligado = params.get(param) === 'sem'
                return (
                  <button
                    key={param}
                    type="button"
                    aria-pressed={ligado}
                    onClick={() => navegar(comFiltro(params, param, ligado ? null : 'sem'))}
                    className="flex h-[46px] items-center justify-between gap-3 border-b border-border text-left text-[15px]"
                  >
                    <span>{label}</span>
                    <span className={cn('text-[13px]', ligado ? 'font-semibold text-link' : 'text-muted-foreground')}>{ligado ? '✓ Ligado' : 'Desligado'}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <footer className="sticky bottom-0 -mx-5 mt-3 border-t border-border bg-card px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <SheetClose className="flex h-[52px] w-full items-center justify-center rounded-[14px] bg-primary text-[15px] font-semibold text-primary-foreground">
            Ver {total} {total === 1 ? 'item' : 'itens'}
          </SheetClose>
        </footer>
      </SheetContent>
    </Sheet>
  )
}

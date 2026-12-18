'use client'

import { useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { ListaDeOpcoes } from '@/components/filtros/lista-de-opcoes'
import { comFiltro, comModoTodas, idsDoParam, rotuloDoBotao, type Dimensao } from '@/lib/filtros-da-tela'
import { cn } from '@/lib/utils'

const BOTAO = 'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border pr-3 pl-3.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
const CONTEUDO = 'w-[300px] gap-1.5 rounded-[14px] border border-border-strong p-2.5 shadow-2xl'

/** A escolha fica em rascunho até "Aplicar". */
function Rascunho({
  dimensao,
  params,
  navegar,
  fechar,
}: {
  dimensao: Dimensao
  params: URLSearchParams
  navegar: (params: URLSearchParams) => void
  fechar: () => void
}) {
  const [marcadas, setMarcadas] = useState(() => idsDoParam(params, dimensao.param))
  const [todas, setTodas] = useState(() => idsDoParam(params, 'todas').includes(dimensao.param))

  function aplicar() {
    const comOpcoes = comFiltro(params, dimensao.param, marcadas)
    navegar(dimensao.aceitaTodas && marcadas.length > 0 ? comModoTodas(comOpcoes, dimensao.param, todas) : comOpcoes)
    fechar()
  }

  return (
    <>
      <ListaDeOpcoes
        dimensao={dimensao}
        marcadas={marcadas}
        onAlternar={(id) => setMarcadas((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))}
        todas={todas}
        onTodas={setTodas}
        className="max-h-64"
        linha="h-9"
      />
      <div className="flex items-center justify-between border-t border-border-strong px-1 pt-2">
        <button type="button" onClick={() => setMarcadas([])} className="h-9 text-[13px] text-link">
          Limpar
        </button>
        <Button className="h-9 rounded-[9px] px-3.5 text-[13px]" onClick={aplicar}>
          Aplicar
        </Button>
      </div>
    </>
  )
}

export function PopoverDeFiltro({ dimensao, params, navegar }: { dimensao: Dimensao; params: URLSearchParams; navegar: (params: URLSearchParams) => void }) {
  const [aberto, setAberto] = useState(false)
  const ids = idsDoParam(params, dimensao.param)
  const Seta = aberto ? ChevronUp : ChevronDown

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger
        className={cn(
          BOTAO,
          aberto ? 'border-primary bg-primary font-semibold text-primary-foreground' : ids.length > 0 ? 'border-primary bg-primary/15' : 'border-border bg-card'
        )}
      >
        <span className="max-w-56 truncate">{rotuloDoBotao(dimensao, ids)}</span>
        <Seta className="size-4" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className={CONTEUDO}>
        <Rascunho dimensao={dimensao} params={params} navegar={navegar} fechar={() => setAberto(false)} />
      </PopoverContent>
    </Popover>
  )
}

/** "+ Mais filtros": os filtros sem botão próprio e os interruptores "Sem capa" / "Sem ISBN". */
export function PopoverMaisFiltros({
  dimensoes,
  params,
  navegar,
  comSemIsbn,
}: {
  dimensoes: Dimensao[]
  params: URLSearchParams
  navegar: (params: URLSearchParams) => void
  comSemIsbn: boolean
}) {
  const [aberto, setAberto] = useState(false)
  const [secao, setSecao] = useState<string | null>(null)
  const dimensao = dimensoes.find((d) => d.param === secao) ?? null

  return (
    <Popover
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v)
        if (!v) setSecao(null)
      }}
    >
      <PopoverTrigger className={cn(BOTAO, 'border-border bg-card pr-3.5')}>+ Mais filtros</PopoverTrigger>
      <PopoverContent align="start" className={CONTEUDO}>
        {dimensao ? (
          <>
            <button type="button" onClick={() => setSecao(null)} className="flex h-9 items-center gap-1 text-[13px] text-link">
              <ChevronLeft className="size-4" aria-hidden />
              {dimensao.label}
            </button>
            <Rascunho key={dimensao.param} dimensao={dimensao} params={params} navegar={navegar} fechar={() => setAberto(false)} />
          </>
        ) : (
          <ul className="flex flex-col">
            {dimensoes.map((d) => (
              <li key={d.param}>
                <button type="button" onClick={() => setSecao(d.param)} className="flex h-10 w-full items-center justify-between rounded-lg px-1.5 text-sm hover:bg-white/[0.04]">
                  {d.label}
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
            {[
              { param: 'capa', label: 'Sem capa' },
              ...(comSemIsbn ? [{ param: 'isbn', label: 'Sem ISBN' }] : []),
            ].map(({ param, label }) => {
              const ligado = params.get(param) === 'sem'
              return (
                <li key={param}>
                  <button
                    type="button"
                    aria-pressed={ligado}
                    onClick={() => navegar(comFiltro(params, param, ligado ? null : 'sem'))}
                    className="flex h-10 w-full items-center justify-between rounded-lg px-1.5 text-sm hover:bg-white/[0.04]"
                  >
                    {label}
                    {ligado && <span className="text-link">✓</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}

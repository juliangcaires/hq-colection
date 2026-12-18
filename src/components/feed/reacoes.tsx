'use client'

import { useEffect, useRef, useState, useTransition, type CSSProperties } from 'react'
import { toast } from 'sonner'
import { ChevronUp, Heart } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { aplicarReacao, maisUsadas, REACAO_PADRAO, reacaoDe, REACOES, totalDeReacoes, type ChaveDeReacao, type QuemReagiu, type ReacoesDoAlvo } from '@/lib/reacoes'
import { desembrulhar, type Resultado } from '@/lib/resultado'
import { cn } from '@/lib/utils'

/** Para onde cada cópia do emoji voa (px). */
const VOOS = [
  { dx: -30, dy: -46, giro: -30 },
  { dx: -18, dy: -78, giro: -14 },
  { dx: -4, dy: -56, giro: 8 },
  { dx: 8, dy: -96, giro: -6 },
  { dx: 20, dy: -68, giro: 18 },
  { dx: 32, dy: -88, giro: 30 },
  { dx: 44, dy: -52, giro: 16 },
  { dx: 58, dy: -36, giro: 36 },
]
const DURACAO_DA_FESTA_MS = 1100

/** Animação ao reagir: só CSS, e invisível com movimento reduzido (`.reacao-festa` em globals.css). */
function Festa({ reacao }: { reacao: ChaveDeReacao }) {
  return (
    <span aria-hidden className="reacao-festa pointer-events-none absolute top-1/2 left-1/2 z-20">
      {reacao === 'pow' ? (
        <span className="reacao-pow font-heading">POW!</span>
      ) : (
        VOOS.map((v, i) => (
          <span
            key={i}
            className="reacao-voo"
            style={{ '--dx': `${v.dx}px`, '--dy': `${v.dy}px`, '--giro': `${v.giro}deg`, animationDelay: `${(i % 3) * 45}ms` } as CSSProperties}
          >
            {reacaoDe(reacao).emoji}
          </span>
        ))
      )}
    </span>
  )
}

/**
 * Botão de reagir (toque = ❤️ ou remover), setinha que abre a bandeja com as 7 e a contagem, que abre quem reagiu.
 * Serve ao feed e às listas: quem chama traz as funções do alvo.
 */
export function Reacoes({
  alvoId,
  inicial,
  reagir,
  listarReacoes,
  pilulas = false,
}: {
  /** Apresentação do feed: a sua reação numa pílula com o total, e as outras mais usadas ao lado. */
  pilulas?: boolean
  alvoId: string
  inicial: ReacoesDoAlvo
  reagir: (alvo: string, reacao: ChaveDeReacao | null) => Promise<Resultado<void>>
  listarReacoes: (alvo: string) => Promise<Resultado<QuemReagiu[]>>
}) {
  const [estado, setEstado] = useState(inicial)
  const [bandeja, setBandeja] = useState(false)
  const [festa, setFesta] = useState<{ vez: number; reacao: ChaveDeReacao } | null>(null)
  const [quemAberto, setQuemAberto] = useState(false)
  const [quem, setQuem] = useState<QuemReagiu[] | null>(null)
  const [, startTransition] = useTransition()
  // Para desfazer num erro: o último estado que o banco aceitou e qual foi o pedido mais novo.
  const confirmado = useRef(inicial)
  const ultimoPedido = useRef(0)
  const opcoes = useRef<(HTMLButtonElement | null)[]>([])
  const focoInicial = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!festa) return
    const t = setTimeout(() => setFesta(null), DURACAO_DA_FESTA_MS)
    return () => clearTimeout(t)
  }, [festa])

  function definir(nova: ChaveDeReacao | null) {
    const pedido = ++ultimoPedido.current
    setEstado((atual) => aplicarReacao(atual, nova))
    setFesta((f) => (nova ? { vez: (f?.vez ?? 0) + 1, reacao: nova } : null))
    startTransition(async () => {
      try {
        desembrulhar(await reagir(alvoId, nova))
        confirmado.current = aplicarReacao(confirmado.current, nova)
      } catch (e) {
        if (pedido === ultimoPedido.current) setEstado(confirmado.current)
        toast.error(e instanceof Error ? e.message : 'Não foi possível reagir')
      }
    })
  }

  function escolher(chave: ChaveDeReacao) {
    setBandeja(false)
    definir(chave === estado.minha ? null : chave)
  }

  function teclas(e: React.KeyboardEvent) {
    const atual = opcoes.current.indexOf(document.activeElement as HTMLButtonElement)
    const n = REACOES.length
    let alvo: number
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') alvo = (atual + 1) % n
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') alvo = (atual - 1 + n) % n
    else if (e.key === 'Home') alvo = 0
    else if (e.key === 'End') alvo = n - 1
    else return
    e.preventDefault()
    opcoes.current[alvo]?.focus()
  }

  function verQuem() {
    setQuemAberto(true)
    setQuem(null)
    startTransition(async () => {
      try {
        setQuem(desembrulhar(await listarReacoes(alvoId)))
      } catch (e) {
        setQuemAberto(false)
        toast.error(e instanceof Error ? e.message : 'Não foi possível ver quem reagiu')
      }
    })
  }

  const minha = estado.minha ? reacaoDe(estado.minha) : null
  const total = totalDeReacoes(estado)
  // Onde o foco cai ao abrir a bandeja: na sua reação, ou na primeira.
  const indiceInicial = Math.max(0, REACOES.findIndex((r) => r.chave === estado.minha))

  return (
    <>
      <div className={cn('relative flex items-center', pilulas && 'h-9 rounded-full border', pilulas && (minha ? 'border-primary bg-primary/15' : 'border-border'))}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => definir(estado.minha ? null : REACAO_PADRAO)}
          aria-pressed={minha !== null}
          aria-label={minha ? `Remover reação: ${minha.rotulo}` : 'Curtir'}
          className={cn('min-w-9', minha?.chave === REACAO_PADRAO && 'text-destructive', pilulas && 'h-full rounded-full pr-1.5 pl-3')}
        >
          {minha && minha.chave !== REACAO_PADRAO ? (
            <span aria-hidden className="text-base leading-none">
              {minha.emoji}
            </span>
          ) : (
            <Heart className={cn(minha && 'fill-current')} aria-hidden />
          )}
        </Button>
        {pilulas && total > 0 && (
          <button type="button" onClick={verQuem} aria-haspopup="dialog" aria-label={`${total} ${total === 1 ? 'reação' : 'reações'}. Ver quem reagiu`} className="h-full px-1.5 text-[13px] font-semibold text-foreground tabular-nums">
            {total}
          </button>
        )}
        {festa && <Festa key={festa.vez} reacao={festa.reacao} />}
        <Popover open={bandeja} onOpenChange={setBandeja}>
          <PopoverTrigger render={<Button type="button" variant="ghost" size="sm" className={cn('w-7 px-0 text-muted-foreground', pilulas && 'h-full rounded-full')} aria-label="Escolher reação" />}>
            <ChevronUp aria-hidden />
          </PopoverTrigger>
          <PopoverContent side="top" align="start" alignOffset={-36} initialFocus={focoInicial} className="reacao-bandeja w-auto flex-row gap-0 rounded-full p-1 motion-reduce:animate-none">
            <div role="group" aria-label="Reações" className="flex" onKeyDown={teclas}>
              {REACOES.map((r, i) => (
                <button
                  key={r.chave}
                  ref={(el) => {
                    opcoes.current[i] = el
                    if (i === indiceInicial) focoInicial.current = el
                  }}
                  type="button"
                  onClick={() => escolher(r.chave)}
                  aria-label={r.rotulo}
                  aria-pressed={estado.minha === r.chave}
                  title={r.rotulo}
                  className={cn(
                    'flex size-10 items-center justify-center rounded-full text-2xl leading-none outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                    estado.minha === r.chave && 'bg-primary/25'
                  )}
                >
                  <span aria-hidden>{r.emoji}</span>
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {pilulas &&
        maisUsadas(estado)
          .filter((r) => r.chave !== REACAO_PADRAO)
          .slice(0, 2)
          .map((r) => (
            <button
              key={r.chave}
              type="button"
              onClick={verQuem}
              aria-haspopup="dialog"
              aria-label={`${r.rotulo}: ${estado.contagens[r.chave]}. Ver quem reagiu`}
              className="flex h-9 items-center gap-1 rounded-full border border-border px-2.5 text-[13px] font-bold text-warning-text tabular-nums"
            >
              <span aria-hidden>{r.emoji}</span>
              {estado.contagens[r.chave]}
            </button>
          ))}

      {!pilulas && total > 0 && (
        <Button type="button" variant="ghost" size="sm" onClick={verQuem} aria-haspopup="dialog" aria-label={`${total} ${total === 1 ? 'reação' : 'reações'}. Ver quem reagiu`} className="gap-1 px-1.5">
          <span aria-hidden className="flex text-sm leading-none">
            {maisUsadas(estado).map((r) => (
              <span key={r.chave}>{r.emoji}</span>
            ))}
          </span>
          {total}
        </Button>
      )}

      <Dialog open={quemAberto} onOpenChange={setQuemAberto}>
        <DialogContent>
          <DialogTitle>Quem reagiu</DialogTitle>
          {quem === null ? (
            <p className="text-sm text-muted-foreground" role="status">
              Carregando…
            </p>
          ) : (
            <ul className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto">
              {quem.map((q, i) => (
                <li key={`${q.apelido ?? ''}-${i}`} className="flex items-center gap-3">
                  <Avatar apelido={q.apelido} nome={q.nome} url={q.avatarUrl} size={32} />
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">{q.meu ? 'Você' : q.nome || q.apelido || 'Alguém'}</span>
                  <span role="img" aria-label={reacaoDe(q.reacao).rotulo} className="text-xl leading-none">
                    {reacaoDe(q.reacao).emoji}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

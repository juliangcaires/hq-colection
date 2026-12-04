'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Dices } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { listarSugestoesDeLeitura } from '@/app/(app)/itens/sorteio-actions'
import { hrefDoItem } from '@/lib/navegacao-item'
import { desembrulhar } from '@/lib/resultado'
import { quadrosDoSorteio, RITMO_DO_SORTEIO, sortearCandidato, type SugestaoDeLeitura } from '@/lib/sorteio-leitura'
import { rotuloDeVolume } from '@/lib/vitrine'
import { cn } from '@/lib/utils'

type Fase =
  | { nome: 'carregando' }
  | { nome: 'sorteando'; quadro: SugestaoDeLeitura; passo: number }
  | { nome: 'resultado'; sorteado: SugestaoDeLeitura }
  | { nome: 'vazio' }
  | { nome: 'erro'; mensagem: string }

/** Baixa as capas antes de elas passarem na tela; sem isso o embaralhamento mostraria quadros em branco. */
function preCarregar(sugestoes: SugestaoDeLeitura[]) {
  for (const s of sugestoes) if (s.capaUrl) new window.Image().src = s.capaUrl
}

function CapaSorteada({ sugestao, className }: { sugestao: SugestaoDeLeitura | null; className?: string }) {
  return (
    <div className={cn('relative aspect-[2/3] w-36 overflow-hidden rounded-lg bg-card ring-1 ring-white/10 sm:w-40', className)}>
      {sugestao?.capaUrl ? (
        <Image unoptimized src={sugestao.capaUrl} alt="" fill sizes="160px" className="object-cover" />
      ) : (
        <div className="flex h-full w-full items-end p-3">
          {sugestao ? (
            <span className="font-heading text-base leading-tight font-extrabold break-words text-foreground">{sugestao.titulo}</span>
          ) : (
            <Dices aria-hidden className="m-auto size-10 text-muted-foreground motion-safe:animate-pulse" />
          )}
        </div>
      )}
    </div>
  )
}

/** "Não sei o que ler": embaralha capas e recomenda ao acaso uma leitura pendente da coleção. */
export function NaoSeiOQueLer({ className }: { className?: string }) {
  const [aberto, setAberto] = useState(false)
  const [fase, setFase] = useState<Fase>({ nome: 'carregando' })
  const sugestoes = useRef<SugestaoDeLeitura[]>([])
  const anterior = useRef<string | null>(null)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Cada abertura ou fechamento invalida a busca e o embaralhamento que ainda estiverem no ar.
  const sessao = useRef(0)

  function parar() {
    sessao.current++
    if (temporizador.current) clearTimeout(temporizador.current)
  }

  useEffect(() => parar, [])

  function sortear() {
    const sorteado = sortearCandidato(sugestoes.current, anterior.current)
    if (!sorteado) {
      setFase({ nome: 'vazio' })
      return
    }
    anterior.current = sorteado.chave
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setFase({ nome: 'resultado', sorteado })
      return
    }

    const quadros = quadrosDoSorteio(sugestoes.current, sorteado)
    preCarregar([sorteado, ...quadros])
    const minha = sessao.current
    const mostrar = (passo: number) => {
      if (minha !== sessao.current) return
      if (passo >= quadros.length) {
        setFase({ nome: 'resultado', sorteado })
        return
      }
      setFase({ nome: 'sorteando', quadro: quadros[passo], passo })
      temporizador.current = setTimeout(() => mostrar(passo + 1), RITMO_DO_SORTEIO[passo])
    }
    mostrar(0)
  }

  async function carregar() {
    parar()
    const minha = sessao.current
    setFase({ nome: 'carregando' })
    try {
      const lista = desembrulhar(await listarSugestoesDeLeitura())
      if (minha !== sessao.current) return
      sugestoes.current = lista
      sortear()
    } catch (e) {
      if (minha !== sessao.current) return
      setFase({ nome: 'erro', mensagem: e instanceof Error ? e.message : 'Não foi possível sortear' })
    }
  }

  function abrir() {
    setAberto(true)
    void carregar()
  }

  function fechar() {
    parar()
    setAberto(false)
  }

  const sorteado = fase.nome === 'resultado' ? fase.sorteado : null
  const volume = sorteado ? rotuloDeVolume(sorteado.numeroVolume) : ''
  const serie = sorteado ? [sorteado.serieNome, volume].filter(Boolean).join(' ') : ''
  const girando = fase.nome === 'carregando' || fase.nome === 'sorteando'

  return (
    <>
      <Button type="button" variant="outline" className={cn('h-12 gap-2 text-base', className)} onClick={abrir}>
        <Dices aria-hidden className="size-5" /> Não sei o que ler
      </Button>

      <Dialog open={aberto} onOpenChange={(v) => (v ? setAberto(true) : fechar())}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="pr-8">Não sei o que ler</DialogTitle>
            <DialogDescription>Sorteio entre o que você tem e ainda não leu. Em série, sempre o próximo da fila.</DialogDescription>
          </DialogHeader>

          {fase.nome === 'vazio' ? (
            <p role="status" className="py-6 text-center text-sm text-foreground">
              Nada para sortear agora: não há volume seu, em casa, esperando leitura.
            </p>
          ) : fase.nome === 'erro' ? (
            <p role="alert" className="py-6 text-center text-sm text-destructive">
              {fase.mensagem}
            </p>
          ) : (
            // Altura fixa para o diálogo não pular entre o embaralhamento e o resultado.
            <div className="flex min-h-[19.5rem] flex-col items-center gap-3 pt-2" aria-busy={girando}>
              <div
                aria-hidden
                className={cn(
                  'transition-transform duration-75',
                  fase.nome === 'sorteando' && (fase.passo % 2 === 0 ? '-rotate-3' : 'rotate-3'),
                  fase.nome === 'resultado' && 'motion-safe:animate-in motion-safe:duration-300 motion-safe:zoom-in-90'
                )}
                key={fase.nome === 'resultado' ? fase.sorteado.chave : 'embaralhando'}
              >
                <CapaSorteada
                  sugestao={fase.nome === 'sorteando' ? fase.quadro : sorteado}
                  className={cn(sorteado && 'ring-2 ring-primary')}
                />
              </div>
              <div role="status" className="flex w-full flex-col items-center gap-0.5 text-center">
                {sorteado ? (
                  <>
                    <p className="font-heading text-lg leading-tight font-bold break-words text-foreground">{sorteado.titulo}</p>
                    {serie && <p className="text-sm break-words text-muted-foreground">{serie}</p>}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{fase.nome === 'carregando' ? 'Olhando a estante…' : 'Embaralhando…'}</p>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            {fase.nome === 'vazio' ? (
              <Button type="button" className="h-11" onClick={fechar}>
                Fechar
              </Button>
            ) : fase.nome === 'erro' ? (
              <Button type="button" className="h-11" onClick={() => void carregar()}>
                Tentar de novo
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" className="h-11" onClick={sortear} disabled={girando} focusableWhenDisabled>
                  <Dices aria-hidden /> Sortear de novo
                </Button>
                {sorteado ? (
                  <Link href={hrefDoItem(sorteado.id, '/')} onClick={fechar} className={cn(buttonVariants(), 'h-11')}>
                    Abrir item
                  </Link>
                ) : (
                  <Button type="button" className="h-11" disabled>
                    Abrir item
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

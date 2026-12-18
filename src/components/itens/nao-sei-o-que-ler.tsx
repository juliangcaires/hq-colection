'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { Dices } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CapaDoSorteio } from '@/components/itens/capa-do-sorteio'
import { ExplosaoDeConfete, Pow, Roleta } from '@/components/itens/festa-do-sorteio'
import { listarSugestoesDeLeitura } from '@/app/(app)/itens/sorteio-actions'
import { DURACAO_DA_ROLETA, gerarConfete, PAUSA_NA_PARADA, sortearFrase, type Confete } from '@/lib/festa-sorteio'
import { hrefDoItem } from '@/lib/navegacao-item'
import { desembrulhar } from '@/lib/resultado'
import {
  editorasComCandidatos,
  filtrarPorEditora,
  fitaDaRoleta,
  sortearCandidato,
  type OpcaoDeEditora,
  type SugestaoDeLeitura,
} from '@/lib/sorteio-leitura'
import { rotuloDeVolume } from '@/lib/vitrine'
import { cn } from '@/lib/utils'

type Fase =
  | { nome: 'carregando' }
  | { nome: 'pronto' }
  | { nome: 'girando'; fita: SugestaoDeLeitura[]; rodada: number; parou: boolean }
  | { nome: 'resultado'; sorteado: SugestaoDeLeitura; frase: string; confete: Confete[]; rodada: number }
  | { nome: 'vazio' }
  | { nome: 'erro'; mensagem: string }

/** Quanto, no máximo, a roleta espera as capas baixarem antes de arrancar. */
const ESPERA_PELAS_CAPAS = 900

/** Valor de "Qualquer editora" no seletor; na tela, a escolha continua sendo o vazio. */
const QUALQUER_EDITORA = '__qualquer__'

/** Baixa as capas antes de elas passarem na tela; sem isso a roleta mostraria quadros em branco. */
function preCarregar(sugestoes: SugestaoDeLeitura[]): Promise<unknown> {
  const capas = [...new Set(sugestoes.flatMap((s) => (s.capaUrl ? [s.capaUrl] : [])))]
  const todas = Promise.allSettled(
    capas.map((url) => {
      const imagem = new window.Image()
      imagem.src = url
      return imagem.decode()
    })
  )
  return Promise.race([todas, new Promise((pronto) => setTimeout(pronto, ESPERA_PELAS_CAPAS))])
}

/** Antes do primeiro giro: um leque com algumas capas do que está no páreo. */
function Leque({ sugestoes }: { sugestoes: SugestaoDeLeitura[] }) {
  const inclinacao = ['-rotate-12 translate-y-3', 'z-10', 'rotate-12 translate-y-3']
  const capas = sugestoes.slice(0, 3)
  return (
    <div aria-hidden className="flex justify-center pt-8 pb-5">
      {capas.map((s, i) => (
        <div key={s.chave} className={cn('-mx-3', capas.length === 3 && inclinacao[i])}>
          <CapaDoSorteio sugestao={s} tamanho={112} className="w-28 shadow-xl" />
        </div>
      ))}
    </div>
  )
}

/** "Não sei o que ler": gira uma roleta de capas e recomenda ao acaso uma leitura pendente, de qualquer editora ou de uma só. */
export function NaoSeiOQueLer({ className, compacto = false }: { className?: string; /** Só o ícone do dado, num botão quadrado. */ compacto?: boolean }) {
  const [aberto, setAberto] = useState(false)
  const [fase, setFase] = useState<Fase>({ nome: 'carregando' })
  const [sugestoes, setSugestoes] = useState<SugestaoDeLeitura[]>([])
  const [opcoes, setOpcoes] = useState<OpcaoDeEditora[]>([])
  /** Chave da editora escolhida; vazio = qualquer uma. */
  const [editora, setEditora] = useState('')
  const campoEditora = useId()
  const anterior = useRef<string | null>(null)
  const fraseAnterior = useRef<string | null>(null)
  const rodada = useRef(0)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Cada abertura ou fechamento invalida a busca e o giro que ainda estiverem no ar.
  const sessao = useRef(0)

  function parar() {
    sessao.current++
    if (temporizador.current) clearTimeout(temporizador.current)
  }

  useEffect(() => parar, [])

  function depois(ms: number, fazer: () => void) {
    const minha = sessao.current
    temporizador.current = setTimeout(() => {
      if (minha === sessao.current) fazer()
    }, ms)
  }

  async function sortear(lista: SugestaoDeLeitura[], daEditora: string) {
    const noPareo = filtrarPorEditora(lista, daEditora || null)
    const sorteado = sortearCandidato(noPareo, anterior.current)
    if (!sorteado) {
      setFase({ nome: 'vazio' })
      return
    }
    anterior.current = sorteado.chave
    const frase = sortearFrase(fraseAnterior.current)
    fraseAnterior.current = frase
    const esta = ++rodada.current
    const festejar = (confete: Confete[]) => setFase({ nome: 'resultado', sorteado, frase, confete, rodada: esta })

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      festejar([])
      return
    }

    const fita = fitaDaRoleta(noPareo, sorteado)
    const minha = sessao.current
    setFase({ nome: 'carregando' })
    await preCarregar(fita)
    if (minha !== sessao.current) return
    setFase({ nome: 'girando', fita, rodada: esta, parou: false })
    depois(DURACAO_DA_ROLETA, () => {
      setFase({ nome: 'girando', fita, rodada: esta, parou: true })
      depois(PAUSA_NA_PARADA, () => festejar(gerarConfete()))
    })
  }

  async function carregar() {
    parar()
    const minha = sessao.current
    setFase({ nome: 'carregando' })
    setEditora('')
    setOpcoes([])
    try {
      const lista = desembrulhar(await listarSugestoesDeLeitura())
      if (minha !== sessao.current) return
      const editoras = editorasComCandidatos(lista)
      setSugestoes(lista)
      setOpcoes(editoras)
      // Havendo editora para escolher, espera a pessoa; sem nenhuma, já sai girando.
      if (lista.length > 0 && editoras.length > 0) setFase({ nome: 'pronto' })
      else await sortear(lista, '')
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

  function trocarEditora(chave: string) {
    // Confirmar a que já estava marcada não desfaz o resultado na tela.
    if (chave === editora) return
    setEditora(chave)
    // O resultado na tela pode ser de outra editora: volta para antes do giro.
    setFase({ nome: 'pronto' })
  }

  const resultado = fase.nome === 'resultado' ? fase : null
  const sorteado = resultado?.sorteado ?? null
  const volume = sorteado ? rotuloDeVolume(sorteado.numeroVolume) : ''
  const serie = sorteado ? [sorteado.serieNome, volume].filter(Boolean).join(' ') : ''
  const ocupado = fase.nome === 'carregando' || fase.nome === 'girando'
  const noPareo = filtrarPorEditora(sugestoes, editora || null)
  const editorasDoSeletor = [
    { value: QUALQUER_EDITORA, label: 'Qualquer editora' },
    ...opcoes.map((o) => ({ value: o.chave, label: `${o.nome} (${o.total})` })),
  ]

  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={compacto ? 'Não sei o que ler' : undefined}
        className={cn(compacto ? 'size-11 shrink-0 rounded-xl p-0' : 'h-12 gap-2 text-base', className)}
        onClick={abrir}
      >
        <Dices aria-hidden className="size-5" />
        {!compacto && ' Não sei o que ler'}
      </Button>

      <Dialog open={aberto} onOpenChange={(v) => (v ? setAberto(true) : fechar())}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] overflow-x-hidden sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="pr-8">Não sei o que ler</DialogTitle>
            <DialogDescription>Sorteio entre o que você tem e ainda não leu. Em série, sempre o próximo da fila.</DialogDescription>
          </DialogHeader>

          {opcoes.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={campoEditora} className="text-sm font-medium">
                Quero algo da editora
              </label>
              <Select
                id={campoEditora}
                items={editorasDoSeletor}
                value={editora || QUALQUER_EDITORA}
                onValueChange={(v) => trocarEditora(!v || v === QUALQUER_EDITORA ? '' : v)}
                disabled={ocupado}
              >
                <SelectTrigger className="h-11 w-full rounded-[10px] bg-surface-2">
                  <SelectValue />
                </SelectTrigger>
                {/* align="start": centralizada, na reabertura por toque a lista nasce vazando pela direita e o celular afasta a tela. */}
                <SelectContent align="start">
                  {editorasDoSeletor.map((o) => (
                    <SelectItem key={o.value} value={o.value} className="*:first:shrink *:first:whitespace-normal">
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {fase.nome === 'vazio' ? (
            <p role="status" className="py-6 text-center text-sm text-foreground">
              Nada para sortear agora: não há volume seu, em casa, esperando leitura.
            </p>
          ) : fase.nome === 'erro' ? (
            <p role="alert" className="py-6 text-center text-sm text-destructive">
              {fase.mensagem}
            </p>
          ) : (
            // Altura fixa para o diálogo não pular entre a roleta e o resultado; o corte segura o confete e as linhas.
            <div className="relative -mx-4 flex min-h-[23rem] min-w-0 flex-col items-center justify-center overflow-hidden px-4" aria-busy={ocupado}>
              {fase.nome === 'carregando' && <Dices aria-hidden className="my-20 size-12 text-muted-foreground motion-safe:animate-spin" />}
              {fase.nome === 'pronto' && <Leque sugestoes={noPareo} />}
              {fase.nome === 'girando' && <Roleta key={`roleta-${fase.rodada}`} fita={fase.fita} parou={fase.parou} />}
              {resultado && (
                <div key={`carta-${resultado.rodada}`} aria-hidden className="relative flex w-full justify-center pt-8 pb-5">
                  <div className="festa-linhas pointer-events-none absolute top-1/2 left-1/2 size-[30rem] -translate-1/2" />
                  <div className="relative">
                    <div className="festa-carta">
                      <CapaDoSorteio sugestao={resultado.sorteado} tamanho={160} className="w-40 shadow-2xl ring-3 ring-[#ffd23f]" />
                    </div>
                    <Pow className="absolute -top-8 -right-16 z-20 size-28" />
                  </div>
                </div>
              )}
              {resultado && resultado.confete.length > 0 && <ExplosaoDeConfete key={`confete-${resultado.rodada}`} papeis={resultado.confete} />}

              <div role="status" className="relative z-10 flex w-full flex-col items-center gap-1 pb-1 text-center">
                {resultado && sorteado ? (
                  <>
                    <p
                      key={resultado.rodada}
                      className="festa-balao relative mb-1 max-w-full -rotate-2 rounded-2xl border-2 border-[#100d16] bg-white px-4 py-1.5 font-heading text-base font-extrabold text-[#100d16] shadow-[3px_3px_0_#ffd23f]"
                    >
                      {resultado.frase}
                    </p>
                    <p className="max-w-full font-heading text-lg leading-tight font-bold break-words text-foreground">{sorteado.titulo}</p>
                    {serie && <p className="max-w-full text-sm break-words text-muted-foreground">{serie}</p>}
                  </>
                ) : fase.nome === 'pronto' ? (
                  <p className="text-sm text-muted-foreground">
                    {noPareo.length === 1 ? '1 leitura no páreo.' : `${noPareo.length} leituras no páreo.`} Gira a roleta!
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">{fase.nome === 'carregando' ? 'Olhando a estante…' : 'Girando…'}</p>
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
                <Button
                  type="button"
                  variant={fase.nome === 'pronto' ? 'default' : 'outline'}
                  className="h-11"
                  onClick={() => void sortear(sugestoes, editora)}
                  disabled={ocupado}
                  focusableWhenDisabled
                >
                  <Dices aria-hidden /> {fase.nome === 'pronto' ? 'Sortear!' : 'Sortear de novo'}
                </Button>
                {fase.nome === 'pronto' ? null : sorteado ? (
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

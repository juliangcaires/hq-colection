'use client'

import { useLayoutEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { MessageCircle, Send, Smile, Trash2 } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Reacoes } from '@/components/feed/reacoes'
import { EMOJIS_DO_COMENTARIO, inserirNoTexto, tamanhoDoComentario } from '@/lib/comentario'
import { MAX_COMENTARIO, tempoRelativo, type ComentarioDoFeed } from '@/lib/feed'
import type { ChaveDeReacao, QuemReagiu, ReacoesDoAlvo } from '@/lib/reacoes'
import { desembrulhar, type Resultado } from '@/lib/resultado'
import { cn } from '@/lib/utils'

/** As operações de uma conversa (reagir e comentar); cada alvo (item do feed, lista) traz as suas Server Actions. */
export type AcoesDeInteracao = {
  /** Grava ou troca a sua reação; `null` remove. */
  reagir: (alvo: string, reacao: ChaveDeReacao | null) => Promise<Resultado<void>>
  listarReacoes: (alvo: string) => Promise<Resultado<QuemReagiu[]>>
  comentar: (alvo: string, texto: string) => Promise<Resultado<void>>
  apagarComentario: (comentario: string) => Promise<Resultado<void>>
  listarComentarios: (alvo: string) => Promise<Resultado<ComentarioDoFeed[]>>
}

/**
 * Reagir e comentar: botões, contagens e a conversa. Serve ao feed e à lista de amigos da obra (alvo = item, 0018)
 * e às listas curadas (alvo = lista, 0028): só mudam as funções que cada um chama.
 */
export function InteracaoSocial({
  alvoId: itemId,
  acoes,
  reacoes,
  comentarios: comentariosIniciais,
  noFeed = false,
}: {
  /** Rodapé do cartão do feed: reações em pílulas e "N comentários" à direita. */
  noFeed?: boolean
  alvoId: string
  acoes: AcoesDeInteracao
  reacoes: ReacoesDoAlvo
  comentarios: number
}) {
  const { reagir, listarReacoes, comentar, apagarComentario, listarComentarios } = acoes
  const [totalComentarios, setTotalComentarios] = useState(comentariosIniciais)
  const [aberto, setAberto] = useState(false)
  const [comentarios, setComentarios] = useState<ComentarioDoFeed[] | null>(null)
  const [texto, setTexto] = useState('')
  const [pendente, startTransition] = useTransition()
  const [emojisAbertos, setEmojisAbertos] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  // Última seleção do campo: vale mesmo com ele sem foco (no celular, tocar na grade não precisa abrir o teclado).
  const selecao = useRef({ inicio: 0, fim: 0 })
  const cursorPendente = useRef<number | null>(null)
  const tamanho = tamanhoDoComentario(texto.trim())
  const passou = tamanho > MAX_COMENTARIO

  // Depois que o React troca o texto o navegador joga o cursor para o fim: devolve para depois do emoji.
  useLayoutEffect(() => {
    const pos = cursorPendente.current
    cursorPendente.current = null
    if (pos !== null && document.activeElement === campo.current) campo.current?.setSelectionRange(pos, pos)
  }, [texto])

  function guardarSelecao(el: HTMLTextAreaElement) {
    selecao.current = { inicio: el.selectionStart, fim: el.selectionEnd }
  }

  function inserirEmoji(emoji: string) {
    const r = inserirNoTexto(texto, selecao.current.inicio, selecao.current.fim, emoji)
    selecao.current = { inicio: r.cursor, fim: r.cursor }
    cursorPendente.current = r.cursor
    setTexto(r.texto)
  }

  async function recarregar() {
    setComentarios(desembrulhar(await listarComentarios(itemId)))
  }

  function alternarComentarios() {
    const abrir = !aberto
    setAberto(abrir)
    if (abrir && comentarios === null) {
      startTransition(async () => {
        try {
          await recarregar()
        } catch (e) {
          setAberto(false)
          toast.error(e instanceof Error ? e.message : 'Não foi possível carregar os comentários')
        }
      })
    }
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    const t = texto.trim()
    if (!t || passou) return
    startTransition(async () => {
      try {
        desembrulhar(await comentar(itemId, t))
        setTexto('')
        selecao.current = { inicio: 0, fim: 0 }
        setEmojisAbertos(false)
        await recarregar()
        setTotalComentarios((n) => n + 1)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Não foi possível comentar')
      }
    })
  }

  function apagar(id: string) {
    startTransition(async () => {
      try {
        desembrulhar(await apagarComentario(id))
        await recarregar()
        setTotalComentarios((n) => Math.max(0, n - 1))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Não foi possível apagar')
      }
    })
  }

  return (
    <>
      <div className={cn('flex items-center border-t border-border', noFeed ? 'flex-wrap gap-2 px-3.5 py-2.5' : 'gap-1 pt-2')}>
        <Reacoes alvoId={itemId} inicial={reacoes} reagir={reagir} listarReacoes={listarReacoes} pilulas={noFeed} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={alternarComentarios}
          aria-expanded={aberto}
          aria-label={noFeed && totalComentarios > 0 ? undefined : noFeed ? 'Comentar' : 'Comentários'}
          className={cn(noFeed && 'ml-auto h-9 text-[13px] text-muted-foreground')}
        >
          <MessageCircle aria-hidden />{' '}
          {noFeed ? (totalComentarios > 0 ? `${totalComentarios} ${totalComentarios === 1 ? 'comentário' : 'comentários'}` : 'Comentar') : totalComentarios > 0 ? totalComentarios : ''}
        </Button>
      </div>

      {aberto && (
        <div className={cn('flex flex-col gap-3', noFeed && 'border-t border-border px-3.5 py-3')}>
          {comentarios?.map((c) => (
            <div key={c.id} className="flex gap-2">
              <Avatar apelido={c.apelido} nome={c.nome} url={c.avatarUrl} size={28} />
              <div className="flex min-w-0 flex-1 flex-col rounded-xl bg-surface-2 px-3 py-2">
                <p className="text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">{c.meu ? 'Você' : c.nome || c.apelido || 'Alguém'}</span> · {tempoRelativo(c.criadoEm)}
                </p>
                <p className="text-sm break-words whitespace-pre-wrap text-foreground">{c.texto}</p>
              </div>
              {c.podeApagar && (
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => apagar(c.id)} disabled={pendente} aria-label="Apagar comentário">
                  <Trash2 aria-hidden />
                </Button>
              )}
            </div>
          ))}
          <form onSubmit={enviar} className="flex items-end gap-2">
            {/* Sem `maxLength`: ele conta emoji em dobro e pode cortar no meio. O limite é o contador abaixo. */}
            <Textarea
              ref={campo}
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value)
                guardarSelecao(e.target)
              }}
              onSelect={(e) => guardarSelecao(e.currentTarget)}
              onBlur={(e) => guardarSelecao(e.currentTarget)}
              rows={1}
              placeholder="Comentar…"
              aria-label="Escrever um comentário"
              aria-invalid={passou}
              className="min-h-10 min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              // Não tira o foco do campo: o cursor (e o teclado do celular, se aberto) ficam onde estão.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setEmojisAbertos((v) => !v)}
              aria-expanded={emojisAbertos}
              aria-label="Inserir emoji"
            >
              <Smile aria-hidden />
            </Button>
            <Button type="submit" size="icon" disabled={pendente || !texto.trim() || passou} aria-label="Enviar comentário">
              <Send aria-hidden />
            </Button>
          </form>
          {tamanho >= MAX_COMENTARIO - 50 && (
            <p className={cn('text-right text-xs', passou ? 'font-medium text-destructive' : 'text-muted-foreground')} aria-live="polite">
              {tamanho}/{MAX_COMENTARIO}
            </p>
          )}
          {emojisAbertos && (
            <div role="group" aria-label="Emojis" className="grid grid-cols-8 gap-1 rounded-xl border border-border bg-surface-2 p-2 sm:grid-cols-10">
              {EMOJIS_DO_COMENTARIO.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => inserirEmoji(emoji)}
                  className="flex h-9 items-center justify-center rounded-lg text-xl outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}

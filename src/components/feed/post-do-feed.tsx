'use client'

import { useState, useTransition } from 'react'
import Image from 'next/image'
import { EyeOff, Pencil } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Estrelas } from '@/components/ui/estrelas'
import { CriticaSpoiler } from '@/components/ui/critica-spoiler'
import { InteracaoDoItem } from '@/components/feed/interacao-do-item'
import { LoteDoFeed } from '@/components/feed/lote-do-feed'
import { FotoDaCritica } from '@/components/feed/foto-da-critica'
import { EditarFotoDoPost } from '@/components/feed/editar-foto-do-post'
import { avaliacaoDoPost, ehCardDeSerie, ehPostDeLote, fotoDoCard, tempoRelativo, tituloDoPost, urlDeCapaDoFeed, type MudancaDeFoto, type PostDoFeed } from '@/lib/feed'
import { formatarNota } from '@/lib/nota'

/** Um "leu X" do feed: quem leu, capa, nota, crítica, reagir e comentar. Todo texto vai como texto puro. */
export function PostDoFeed({
  post,
  onOcultar,
  onFoto,
}: {
  post: PostDoFeed
  onOcultar?: (post: PostDoFeed) => Promise<void>
  onFoto?: (mudanca: MudancaDeFoto) => void
}) {
  const [pendente, startTransition] = useTransition()
  const [loteAberto, setLoteAberto] = useState(false)

  const capa = urlDeCapaDoFeed(post)
  const nome = post.nome || post.apelido || 'Alguém'
  const titulo = tituloDoPost(post)
  const av = avaliacaoDoPost(post)
  // Foto da série (0048) ou de um volume (0043); o card de lote mostra as dos volumes na lista. Sem foto, nada muda.
  const foto = fotoDoCard(post)
  // Card de lote do "Li hoje" (0035): capas dos volumes + lista que se expande, no lugar do corpo de um volume.
  const lote = !post.releitura && ehPostDeLote(post) ? post.loteItens : null
  // Post de vários volumes sai inteiro: o aviso diz quantos.
  const tiraVarios = post.qtd > 1 && !post.releitura

  function ocultar() {
    if (!onOcultar) return
    startTransition(async () => {
      await onOcultar(post)
    })
  }

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <header className="flex items-center gap-3">
        <Avatar apelido={post.apelido} nome={post.nome} url={post.avatarUrl} size={40} />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="truncate text-sm text-foreground">
            <span className="font-semibold">{post.proprio ? 'Você' : nome}</span> {post.releitura ? 'releu' : 'leu'}
          </p>
          <p className="text-xs text-muted-foreground">
            {!post.proprio && post.apelido ? `@${post.apelido} · ` : ''}
            {tempoRelativo(post.marcadoEm)}
          </p>
        </div>
        {post.proprio && onFoto && (
          // No card de lote cada volume tem a sua foto: o lápis do topo abre a lista, que traz um lápis por volume.
          lote ? (
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => setLoteAberto(true)} aria-label="Editar as fotos dos volumes">
              <Pencil aria-hidden />
            </Button>
          ) : (
            <EditarFotoDoPost itemId={post.itemId} alvo={ehCardDeSerie(post) ? 'serie' : 'volume'} titulo={titulo} onFoto={onFoto} />
          )
        )}
        {post.proprio && (
          <Button type="button" variant="ghost" size="sm" onClick={ocultar} disabled={pendente} aria-label={tiraVarios ? `Tirar este post do feed (${post.qtd} volumes)` : 'Tirar este post do feed'}>
            <EyeOff aria-hidden /> Tirar do feed
          </Button>
        )}
      </header>

      {lote ? (
        <LoteDoFeed post={post} volumes={lote} aberto={loteAberto} onAberto={setLoteAberto} onFoto={onFoto} />
      ) : (
      <div className="flex gap-3">
        <div className="relative h-[108px] w-[72px] shrink-0 overflow-hidden rounded-lg bg-surface-2">
          {capa && <Image unoptimized src={capa} alt="" fill sizes="72px" className="object-cover" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3 className="font-heading text-base font-bold break-words text-foreground">{titulo}</h3>
          {post.qtd === 1 && post.serieNome && !titulo.startsWith(post.serieNome) && <p className="text-xs text-muted-foreground">{post.serieNome}</p>}
          {av.nota !== null && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <Estrelas valor={av.nota} tamanho={16} mostrarValor={false} />
              <span className="text-sm font-medium text-foreground">{formatarNota(av.nota)}</span>
              {av.rotuloNota && <span className="text-xs text-muted-foreground">{av.rotuloNota}</span>}
            </div>
          )}
          {av.critica && (
            <div className="flex flex-col gap-0.5">
              {av.rotuloCritica && <p className="text-xs text-muted-foreground">{av.rotuloCritica}</p>}
              <CriticaSpoiler texto={av.critica} spoiler={av.spoiler} proprio={post.proprio} />
            </div>
          )}
        </div>
      </div>
      )}

      {/* key: foto trocada volta borrada/fechada para quem a revelou. */}
      {foto && <FotoDaCritica key={foto.src} src={foto.src} spoiler={foto.spoiler} proprio={post.proprio} />}

      <InteracaoDoItem itemId={post.itemId} reacoes={post.reacoes} comentarios={post.comentarios} />
    </article>
  )
}

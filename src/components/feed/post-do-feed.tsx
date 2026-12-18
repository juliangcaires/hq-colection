'use client'

import { useState, useTransition } from 'react'
import Image from 'next/image'
import { Ellipsis, EyeOff, Pencil } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Estrelas } from '@/components/ui/estrelas'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CriticaSpoiler } from '@/components/ui/critica-spoiler'
import { InteracaoDoItem } from '@/components/feed/interacao-do-item'
import { LoteDoFeed } from '@/components/feed/lote-do-feed'
import { FotoDaCritica } from '@/components/feed/foto-da-critica'
import { EditarFotoDoPost } from '@/components/feed/editar-foto-do-post'
import { avaliacaoDoPost, ehCardDeSerie, ehPostDeLote, fotoDoCard, tempoRelativo, tituloDoPost, urlDeCapaDoFeed, type MudancaDeFoto, type PostDoFeed } from '@/lib/feed'
import { formatarNota } from '@/lib/nota'
import { verboDoPost } from '@/lib/feed-tela'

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
  // No post com foto, um botão só revela a foto e a crítica.
  const [revelado, setRevelado] = useState(false)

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

  const nomeCurto = post.proprio ? 'Você' : nome

  const acoesDoDono = post.proprio && (
    <span className="-my-1 ml-auto flex shrink-0 items-center">
      {onFoto &&
        // No card de lote cada volume tem a sua foto: o lápis do topo abre a lista, que traz um lápis por volume.
        (lote ? (
          <Button type="button" variant="ghost" size="icon" onClick={() => setLoteAberto(true)} aria-label="Editar as fotos dos volumes">
            <Pencil aria-hidden />
          </Button>
        ) : (
          <EditarFotoDoPost itemId={post.itemId} alvo={ehCardDeSerie(post) ? 'serie' : 'volume'} titulo={titulo} onFoto={onFoto} />
        ))}
      {onOcultar && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label="Mais ações do post" disabled={pendente} />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto">
            <DropdownMenuItem onClick={ocultar} className="min-h-11 whitespace-nowrap">
              <EyeOff aria-hidden /> {tiraVarios ? `Tirar do feed (${post.qtd} volumes)` : 'Tirar do feed'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )

  const autor = (
    <header className="flex items-center gap-2">
      <Avatar apelido={post.apelido} nome={post.nome} url={post.avatarUrl} size={28} />
      <p className="min-w-0 text-[13px] leading-tight text-foreground">
        <b>{nomeCurto}</b>{' '}
        <span className="text-muted-foreground" title={!post.proprio && post.apelido ? `@${post.apelido}` : undefined}>
          {verboDoPost(post)} · {tempoRelativo(post.marcadoEm)}
        </span>
      </p>
      {acoesDoDono}
    </header>
  )

  const critica = av.critica && (
    <div className="flex flex-col gap-0.5">
      {av.rotuloCritica && <p className="text-xs text-muted-foreground">{av.rotuloCritica}</p>}
      <CriticaSpoiler texto={`“${av.critica}”`} spoiler={av.spoiler && !revelado} proprio={post.proprio} />
    </div>
  )

  // Post com foto: a foto na largura toda (coluna da esquerda no desktop) e a capa oficial continua à vista.
  if (foto && !lote) {
    const criticaEscondida = av.spoiler && !post.proprio && !revelado
    return (
      <article className="grid overflow-hidden rounded-[18px] border border-border bg-card lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[auto_1fr_auto]">
        <div className="flex items-center gap-2 px-3.5 py-3 lg:col-start-2 lg:row-start-1">
          <div className="min-w-0 flex-1">{autor}</div>
          {av.nota !== null && (
            <span className="shrink-0 rounded-full bg-[var(--melhor-da-serie)] px-2 py-1 text-xs font-bold text-primary-foreground lg:hidden" aria-label={`Nota ${formatarNota(av.nota)} de 5`}>
              ★ {formatarNota(av.nota)}
            </span>
          )}
        </div>
        {/* key: foto trocada volta borrada/fechada para quem a revelou. */}
        <FotoDaCritica
          key={foto.src}
          src={foto.src}
          spoiler={foto.spoiler}
          proprio={post.proprio}
          revelada={revelado}
          onRevelar={() => setRevelado(true)}
          rotuloRevelar={criticaEscondida ? 'Ver crítica e foto' : 'Ver foto'}
          className="rounded-none lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:aspect-auto lg:h-full lg:min-h-[400px]"
        />
        <div className="flex flex-col gap-2.5 px-3.5 pb-3.5 lg:col-start-2 lg:row-start-2 lg:pt-1">
          <div className="flex items-end gap-3 lg:items-start">
            <div className="relative -mt-12 aspect-[2/3] w-[76px] shrink-0 overflow-hidden rounded-md bg-surface-2 shadow-[0_0_0_3px_var(--card)] lg:mt-0 lg:w-14 lg:shadow-none">
              {capa && <Image unoptimized src={capa} alt="Capa do volume" fill sizes="76px" className="object-cover" />}
            </div>
            <div className="flex min-w-0 flex-col gap-1 pt-2 lg:pt-0">
              <h3 className="font-heading text-[19px] leading-tight font-extrabold break-words text-foreground">{titulo}</h3>
              <p className="text-xs text-muted-foreground lg:hidden">Capa do volume · {post.proprio ? 'sua foto' : `foto de ${nome}`} acima</p>
              {av.nota !== null && (
                <div className="hidden items-center gap-2 lg:flex">
                  <Estrelas valor={av.nota} tamanho={16} mostrarValor={false} />
                  <span className="text-sm font-medium">{formatarNota(av.nota)}</span>
                  {av.rotuloNota && <span className="text-xs text-muted-foreground">{av.rotuloNota}</span>}
                </div>
              )}
            </div>
          </div>
          {!criticaEscondida && critica}
        </div>
        <div className="lg:col-start-2 lg:row-start-3">
          <InteracaoDoItem itemId={post.itemId} reacoes={post.reacoes} comentarios={post.comentarios} noFeed />
        </div>
      </article>
    )
  }

  return (
    <article className="flex flex-col overflow-hidden rounded-[18px] border border-border bg-card">
      <div className="flex flex-col gap-3 p-3.5">
        {lote ? (
          <>
            {autor}
            <LoteDoFeed post={post} volumes={lote} aberto={loteAberto} onAberto={setLoteAberto} onFoto={onFoto} />
          </>
        ) : (
          <div className="flex gap-3.5">
            <div className="relative w-[104px] shrink-0 self-start lg:w-[132px]">
              <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-surface-2 shadow-[0_10px_22px_rgba(0,0,0,.45)]">
                {capa && <Image unoptimized src={capa} alt="" fill sizes="(min-width: 1024px) 132px, 104px" className="object-cover" />}
              </div>
              {av.nota !== null && (
                <span className="absolute -top-1.5 -right-1.5 flex h-[26px] items-center rounded-full bg-[var(--melhor-da-serie)] px-2 text-xs font-bold text-primary-foreground" aria-label={`Nota ${formatarNota(av.nota)} de 5`}>
                  ★ {formatarNota(av.nota)}
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              {autor}
              <h3 className="font-heading text-[19px] leading-tight font-extrabold break-words text-foreground">{titulo}</h3>
              {post.qtd === 1 && post.serieNome && !titulo.startsWith(post.serieNome) && <p className="text-xs text-muted-foreground">{post.serieNome}</p>}
              {av.nota !== null && av.rotuloNota && <p className="text-xs text-muted-foreground">{av.rotuloNota}</p>}
              {critica}
            </div>
          </div>
        )}
      </div>

      <InteracaoDoItem itemId={post.itemId} reacoes={post.reacoes} comentarios={post.comentarios} noFeed />
    </article>
  )
}

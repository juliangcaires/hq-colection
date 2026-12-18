'use client'

import { useId } from 'react'
import Image from 'next/image'
import { ChevronDown } from 'lucide-react'
import { Estrelas } from '@/components/ui/estrelas'
import { CriticaSpoiler } from '@/components/ui/critica-spoiler'
import { tituloDoLote } from '@/lib/feed-tela'
import { avaliacaoDoPost, tituloDoPost, urlDeCapaDoVolumeDoLote, type MudancaDeFoto, type PostDoFeed, type VolumeDoLoteNoFeed } from '@/lib/feed'
import { EditarFotoDoPost } from '@/components/feed/editar-foto-do-post'
import { formatarNota } from '@/lib/nota'
import { urlDaFotoDoFeed } from '@/lib/foto-critica'
import { FotoDaCritica } from '@/components/feed/foto-da-critica'
import { cn } from '@/lib/utils'

/** Quantas capas entram no leque. */
const CAPAS_VISIVEIS = 5

function Miniatura({ volume, className }: { volume: VolumeDoLoteNoFeed; className: string }) {
  const url = urlDeCapaDoVolumeDoLote(volume)
  return (
    <div className={cn('relative shrink-0 overflow-hidden rounded-md bg-surface-2', className)}>
      {url && <Image unoptimized src={url} alt="" fill sizes="72px" className="object-cover" />}
    </div>
  )
}

/** Foto da crítica do volume (0044), se houver; borrada para os outros quando a crítica é spoiler. */
function FotoDoVolume({ volume, proprio }: { volume: VolumeDoLoteNoFeed; proprio: boolean }) {
  const url = urlDaFotoDoFeed(volume.itemId, volume.fotoVersao)
  if (!url) return null
  return <FotoDaCritica src={url} spoiler={volume.fotoSpoiler} proprio={proprio} className="mt-1 max-w-sm" />
}

/**
 * Corpo do card de lote do "Li hoje" (0035): as capas em leque e, recolhida por padrão, a lista com título,
 * série, nota e crítica de cada um. A visibilidade (nota só entre amigos, spoiler fechado) já vem decidida pelo banco.
 */
export function LoteDoFeed({ post, volumes, aberto, onAberto, onFoto }: { post: Pick<PostDoFeed, 'qtd' | 'proprio' | 'notaMedia' | 'avaliados' | 'nota' | 'critica' | 'criticaSpoiler' | 'criticaGrupo' | 'criticaGrupoSpoiler' | 'criticaGrupoVolume' | 'serieNota' | 'serieCritica'>; volumes: VolumeDoLoteNoFeed[]; aberto: boolean; onAberto: (aberto: boolean) => void; onFoto?: (mudanca: MudancaDeFoto) => void }) {
  const idLista = useId()
  const total = volumes.length
  const av = avaliacaoDoPost({ ...post, qtd: total, serieNota: null, serieCritica: null })
  const comFoto = volumes.filter((v) => v.fotoVersao).length

  const capas = volumes.slice(0, CAPAS_VISIVEIS)
  const titulo = tituloDoLote(volumes)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end gap-3.5">
        {/* Leque: de −10° a 10°, da esquerda para a direita. */}
        <ul className="relative h-28 w-[150px] shrink-0 sm:w-[170px]" aria-label="Capas dos volumes">
          {capas.map((v, i) => {
            const t = capas.length === 1 ? 0.5 : i / (capas.length - 1)
            return (
              <li key={v.itemId} className="absolute bottom-0 origin-bottom" style={{ left: `calc(14px + ${t} * (100% - 88px))`, transform: `rotate(${t * 20 - 10}deg)` }}>
                <Miniatura volume={v} className="h-[90px] w-[60px] shadow-[0_0_0_2px_var(--card)]" />
              </li>
            )
          })}
        </ul>
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="font-heading text-[19px] leading-tight font-extrabold break-words text-foreground">{titulo}</h3>
          <p className="text-[13px] text-muted-foreground">
            {titulo !== `${total} volumes` && `${total} volumes`}
            {av.nota !== null && (
              <>
                {titulo !== `${total} volumes` && ' · '}
                média ★ {formatarNota(av.nota)}
              </>
            )}
          </p>
          <button
            type="button"
            aria-expanded={aberto}
            aria-controls={idLista}
            onClick={() => onAberto(!aberto)}
            className="flex min-h-11 items-center gap-1 text-left text-[13px] text-link focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span>
              {aberto ? 'Esconder os volumes' : 'Ver notas de cada volume'}
              {!aberto && comFoto > 0 && <span className="text-muted-foreground">{` · ${comFoto} ${comFoto === 1 ? 'foto' : 'fotos'}`}</span>}
            </span>
            <ChevronDown aria-hidden className={cn('size-4 shrink-0 transition-transform', aberto && 'rotate-180')} />
          </button>
        </div>
      </div>

      {aberto && (
        <ul id={idLista} className="flex flex-col gap-3">
          {volumes.map((v) => (
            <li key={v.itemId} className="flex gap-3">
              <Miniatura volume={v} className="h-[72px] w-12" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-sm font-semibold break-words text-foreground">{tituloDoPost({ serieNome: v.serieNome, titulo: v.titulo, numeroVolume: v.numeroVolume, qtd: 1 })}</p>
                {v.serieNome && !tituloDoPost({ serieNome: v.serieNome, titulo: v.titulo, numeroVolume: v.numeroVolume, qtd: 1 }).startsWith(v.serieNome) && (
                  <p className="text-xs text-muted-foreground">{v.serieNome}</p>
                )}
                {v.nota !== null && (
                  <div className="flex items-center gap-2">
                    <Estrelas valor={v.nota} tamanho={14} mostrarValor={false} />
                    <span className="text-xs font-medium text-foreground">{formatarNota(v.nota)}</span>
                  </div>
                )}
                {v.critica && <CriticaSpoiler texto={v.critica} spoiler={v.criticaSpoiler} proprio={post.proprio} textoClassName="text-xs" />}
                <FotoDoVolume key={v.fotoVersao} volume={v} proprio={post.proprio} />
                {post.proprio && onFoto && (
                  <EditarFotoDoPost
                    itemId={v.itemId}
                    alvo="volume"
                    titulo={tituloDoPost({ serieNome: v.serieNome, titulo: v.titulo, numeroVolume: v.numeroVolume, qtd: 1 })}
                    onFoto={onFoto}
                    className="self-start"
                  >
                    {v.fotoVersao ? 'Editar foto' : 'Adicionar foto'}
                  </EditarFotoDoPost>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

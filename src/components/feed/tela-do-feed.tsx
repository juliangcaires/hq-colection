'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Sino } from '@/components/shell/sino'
import { ListaDoFeed } from '@/components/feed/lista-do-feed'
import { chaveDoPost, type OcultoDoFeed, type PostDoFeed } from '@/lib/feed'
import type { AmigoNaFileira, FiltroDoFeed } from '@/lib/feed-tela'
import { FileiraDeAmigos } from '@/components/feed/fileira-de-amigos'
import { marcarFeedVisto } from '@/app/(app)/feed/actions'
import type { ResumoDeLista } from '@/lib/listas'

const FILTROS = [
  { value: 'tudo', label: 'Tudo' },
  { value: 'critica', label: 'Com crítica' },
  { value: 'eu', label: 'Só eu' },
]

/** Título, o segmentado "Tudo / Com crítica / Só eu" e a lista. O filtro vale sobre o que já foi carregado. */
export function TelaDoFeed({
  posts,
  ocultos,
  listas,
  hoje,
  avisos,
  amigos,
  eu,
}: {
  amigos: AmigoNaFileira[]
  /** Quem está vendo, para o "Você" da fileira. */
  eu: { apelido: string; avatarUrl: string | null } | null
  posts: PostDoFeed[]
  ocultos: OcultoDoFeed[]
  listas: ResumoDeLista[]
  hoje: string
  /** "Sua semana" (telas menores) e o aviso de feed desligado. */
  avisos: ReactNode
}) {
  const [filtro, setFiltro] = useState<FiltroDoFeed>('tudo')
  /** Apelido escolhido na fileira; null = todo mundo. */
  const [pessoa, setPessoa] = useState<string | null>(null)

  useEffect(() => {
    void marcarFeedVisto()
  }, [])

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* `order`: no celular a fileira de amigos vem antes do segmentado; no desktop ele divide a linha do título. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="font-heading text-[28px] font-extrabold tracking-tight text-foreground lg:text-[32px]">Feed</h1>
        <div className="-mr-2 lg:hidden">
          <Sino />
        </div>
        <SegmentedControl
          ariaLabel="Mostrar"
          options={FILTROS}
          value={filtro}
          onChange={(v) => setFiltro(v as FiltroDoFeed)}
          className="order-last w-full lg:order-none lg:w-fit [&>button]:flex-1 [&>button]:whitespace-nowrap [&>button]:lg:px-3.5"
        />
        {amigos.length > 0 && <FileiraDeAmigos amigos={amigos} eu={eu} escolhida={pessoa} onEscolher={setPessoa} />}
      </div>
      {avisos}
      {/* A chave refaz a lista quando o servidor manda posts novos (ex.: depois de recolocar um post tirado). */}
      <ListaDoFeed key={`${posts.map(chaveDoPost).join('|')}#${ocultos.length}`} iniciais={posts} ocultosIniciais={ocultos} listas={listas} hoje={hoje} filtro={filtro} apelido={pessoa} />
    </div>
  )
}

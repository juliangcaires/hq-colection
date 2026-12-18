import Image from 'next/image'
import Link from 'next/link'
import type { Favorito } from '@/lib/favoritos'
import { cn } from '@/lib/utils'

/**
 * Faixa de até 4 capas dos favoritos, séries e volumes únicos misturados (como os 4 filmes favoritos do Letterboxd).
 * Sem favoritos, não renderiza nada. Quatro colunas em qualquer largura: a capa encolhe no celular em vez de quebrar linha.
 */
export function FaixaFavoritos({
  favoritos,
  hrefDoFavorito,
  titulo = 'Favoritos',
  className,
  acao,
}: {
  favoritos: Favorito[]
  /** Link de cada favorito (somente leitura); `null` deixa a capa sem link (ex.: volume único que o amigo não tem como abrir). */
  hrefDoFavorito?: (favorito: Favorito) => string | null
  titulo?: string
  className?: string
  /** Link ao lado do título (ex.: "Trocar" no perfil); com ele a faixa aparece mesmo sem favoritos. */
  acao?: { href: string; rotulo: string }
}) {
  if (favoritos.length === 0 && !acao) return null
  return (
    <section aria-label={titulo} className={cn('flex flex-col gap-2', className)}>
      {acao ? (
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-[19px] font-bold text-foreground">{titulo}</h2>
          <Link href={acao.href} className="flex min-h-11 items-center text-sm text-link hover:underline">
            {acao.rotulo}
          </Link>
        </div>
      ) : (
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{titulo}</h2>
      )}
      {favoritos.length === 0 && <p className="text-sm text-muted-foreground">Nenhum favorito escolhido ainda.</p>}
      <ol className="grid max-w-xl grid-cols-4 gap-2 sm:gap-3">
        {favoritos.map((f) => {
          const capa = (
            <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-card ring-1 ring-white/10">
              {f.capa ? (
                <Image unoptimized src={f.capa} alt={f.nome} fill sizes="(max-width: 640px) 22vw, 140px" className="object-cover" />
              ) : (
                <div className="flex h-full flex-col justify-end p-1.5">
                  <span className="font-heading text-xs leading-[1.05] font-extrabold break-words text-foreground sm:text-sm">{f.nome}</span>
                </div>
              )}
            </div>
          )
          const href = hrefDoFavorito?.(f) ?? null
          return (
            <li key={f.id} className="flex min-w-0 flex-col gap-1">
              {href ? (
                <Link href={href} title={f.nome} className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {capa}
                </Link>
              ) : (
                capa
              )}
              <p className="line-clamp-2 text-xs leading-tight font-medium text-foreground">{f.nome}</p>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

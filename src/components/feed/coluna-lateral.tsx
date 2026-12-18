import Image from 'next/image'
import Link from 'next/link'
import { Eye } from 'lucide-react'
import type { ResumoSemanal } from '@/lib/feed'
import type { MelhorDaSemana, NaFilaENoFeed } from '@/lib/feed-tela'
import { formatarNota } from '@/lib/nota'

const CARTAO = 'flex flex-col gap-3 rounded-2xl border border-border bg-card p-4'

function Linha({ href, capa, titulo, detalhe, nota }: { href: string; capa: string | null; titulo: string; detalhe: string; nota?: number | null }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3">
        <span className="relative h-[54px] w-9 shrink-0 overflow-hidden rounded bg-surface-2">
          {capa && <Image unoptimized src={capa} alt="" fill sizes="36px" className="object-cover" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold">{titulo}</span>
          <span className="truncate text-xs text-muted-foreground">{detalhe}</span>
        </span>
        {nota != null && <span className="text-[13px] font-bold text-[var(--melhor-da-serie)]">★ {formatarNota(nota)}</span>}
      </Link>
    </li>
  )
}

/** A coluna ao lado do feed, só em telas largas. */
export function ColunaLateral({ resumo, melhores, naFila }: { resumo: ResumoSemanal | null; melhores: MelhorDaSemana[]; naFila: NaFilaENoFeed[] }) {
  const parte = resumo && resumo.lidosAmigos > 0 ? Math.round((resumo.meusLidos / resumo.lidosAmigos) * 100) : null

  return (
    <aside aria-label="Resumo do feed" className="hidden flex-col gap-4 xl:flex">
      {resumo && (
        <section aria-label="Sua semana" className="flex flex-col gap-3 rounded-2xl border border-border-strong bg-surface-2 p-4">
          <h2 className="text-[11px] font-bold tracking-[0.08em] text-link uppercase">Sua semana</h2>
          <div className="grid grid-cols-2 gap-2.5">
            <p className="flex flex-col text-xs text-muted-foreground">
              <span className="font-heading text-[28px] leading-none font-extrabold text-foreground">{resumo.meusLidos}</span>
              {resumo.meusLidos === 1 ? 'volume seu' : 'volumes seus'}
            </p>
            <p className="flex flex-col text-xs text-muted-foreground">
              <span className="font-heading text-[28px] leading-none font-extrabold text-success-text">{resumo.lidosAmigos}</span>
              dos amigos
            </p>
          </div>
          {parte !== null && (
            <>
              <div aria-hidden className="h-2 overflow-hidden rounded bg-border">
                <div className="h-full bg-primary" style={{ width: `${Math.min(100, parte)}%` }} />
              </div>
              <p className="text-xs text-muted-foreground">{parte > 100 ? 'Você leu mais que a turma toda' : `Você leu ${parte}% do que a turma leu`}</p>
            </>
          )}
        </section>
      )}

      {melhores.length > 0 && (
        <section className={CARTAO}>
          <h2 className="font-heading text-[17px] font-bold">Melhores da semana</h2>
          <ul className="flex flex-col gap-3">
            {melhores.map((m) => (
              <Linha key={m.itemId} href="/ranking" capa={m.capa} titulo={m.titulo} detalhe={m.quem} nota={m.nota} />
            ))}
          </ul>
        </section>
      )}

      {naFila.length > 0 && (
        <section className={CARTAO}>
          <h2 className="font-heading text-[17px] font-bold">Na sua fila e no feed</h2>
          <ul className="flex flex-col gap-3">
            {naFila.map((i) => (
              <Linha key={i.id} href={`/item/${i.id}?de=%2Ffeed`} capa={i.capaUrl} titulo={i.titulo} detalhe={`${i.quem} leu`} nota={i.nota} />
            ))}
          </ul>
        </section>
      )}

      <Link href="/perfil/como-amigo" className="flex min-h-11 items-center gap-2 text-[13px] text-link">
        <Eye className="size-4" aria-hidden />O que meus amigos veem de mim
      </Link>
    </aside>
  )
}

import Image from 'next/image'
import { tituloDoPost, type ResumoSemanal } from '@/lib/feed'
import { formatarNota } from '@/lib/nota'
import { cn } from '@/lib/utils'

/** "Sua semana" em versão curta: calculado ao abrir (sem e-mail nem notificação). */
export function CardSemanal({ resumo, capas, className }: { resumo: ResumoSemanal; capas: string[]; className?: string }) {
  const d = resumo.destaque
  return (
    <section aria-label="Sua semana" className={cn('flex items-center gap-3.5 rounded-2xl border border-border-strong bg-surface-2 p-3.5', className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="text-[11px] font-bold tracking-[0.08em] text-link uppercase">Sua semana</h2>
        <p className="text-sm leading-snug">
          Você leu <b>{resumo.meusLidos === 1 ? '1 volume' : `${resumo.meusLidos} volumes`}</b>.
          {resumo.amigos > 0 && (
            <>
              {' '}
              Seus amigos, <b>{resumo.lidosAmigos}</b>.
            </>
          )}
        </p>
        {d && (
          <p className="text-[13px] text-muted-foreground">
            Destaque: {tituloDoPost({ serieNome: d.serie, titulo: d.titulo, numeroVolume: d.numeroVolume, qtd: 1 })}
            {d.apelido ? `, @${d.apelido}` : ''} · ★ {formatarNota(d.nota)}
          </p>
        )}
      </div>
      {capas.length > 0 && (
        <div aria-hidden className="flex shrink-0">
          {capas.map((c) => (
            <span key={c} className="relative -ml-3 h-[51px] w-[34px] overflow-hidden rounded bg-card shadow-[0_0_0_2px_var(--surface-2)] first:ml-0">
              <Image unoptimized src={c} alt="" fill sizes="34px" className="object-cover" />
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

import Link from 'next/link'
import { alturasDoGrafico, destaqueDoAno } from '@/lib/perfil'
import type { EstatisticasDoAno } from '@/lib/estatisticas'
import { cn } from '@/lib/utils'

const INICIAIS_DOS_MESES = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']

/** Resumo do "Seu ano em HQ" com um mini-gráfico de leituras por mês. */
export function CardDoAno({ estatisticas: e }: { estatisticas: EstatisticasDoAno }) {
  const alturas = alturasDoGrafico(e.porMes)
  const destaque = destaqueDoAno(e)

  return (
    <Link href={`/estatisticas/ano?ano=${e.ano}`} className="flex flex-col gap-3 rounded-[18px] border border-border-strong bg-surface-2 p-4">
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-semibold tracking-[0.06em] text-link uppercase">Seu {e.ano} em HQ</span>
          <span className="font-heading text-3xl leading-[1.05] font-extrabold">
            {e.leituras} {e.leituras === 1 ? 'leitura' : 'leituras'}
          </span>
          {destaque && <span className="text-[13px] text-muted-foreground">{destaque}</span>}
        </span>
        <span className="shrink-0 pt-0.5 text-sm text-link">Ver →</span>
      </span>
      <span aria-hidden className="flex h-[54px] items-end gap-1.5">
        {alturas.map((altura, i) => (
          <span key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className={cn('w-full rounded-[3px]', e.mesMaisAtivo?.mes === i + 1 ? 'bg-primary' : 'bg-input')} style={{ height: `${altura}%` }} />
            <span className="text-[9px] leading-none text-muted-foreground">{INICIAIS_DOS_MESES[i]}</span>
          </span>
        ))}
      </span>
    </Link>
  )
}

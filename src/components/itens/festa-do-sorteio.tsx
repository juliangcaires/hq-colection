import type { CSSProperties } from 'react'
import { CapaDoSorteio } from '@/components/itens/capa-do-sorteio'
import { DURACAO_DA_ROLETA, type Confete } from '@/lib/festa-sorteio'
import { PARADA_DA_ROLETA, type SugestaoDeLeitura } from '@/lib/sorteio-leitura'
import { cn } from '@/lib/utils'

/** Largura de cada capa da roleta e o vão entre elas (px): precisam bater com `w-24` e `gap-2`. */
const LARGURA = 96
const PASSO = LARGURA + 8
/** Capa que está no marcador quando a roleta arranca (deixa a fita já preenchida à esquerda). */
const LARGADA = 2

const centralizar = (posicao: number) => `${-(posicao * PASSO + LARGURA / 2)}px`

/** Roleta horizontal: a fita corre, freia e para com a sorteada embaixo do marcador. As animações estão em `globals.css`. */
export function Roleta({ fita, parou }: { fita: SugestaoDeLeitura[]; parou: boolean }) {
  return (
    <div aria-hidden className="relative w-full py-4">
      <div className="roleta-janela relative h-36 overflow-hidden">
        <div
          className="roleta-fita absolute top-0 left-1/2 flex gap-2"
          style={
            {
              '--roleta-de': centralizar(LARGADA),
              '--roleta-para': centralizar(PARADA_DA_ROLETA),
              '--roleta-duracao': `${DURACAO_DA_ROLETA}ms`,
            } as CSSProperties
          }
        >
          {fita.map((sugestao, i) => (
            <CapaDoSorteio
              key={i}
              sugestao={sugestao}
              tamanho={LARGURA}
              className={cn('w-24', parou && i !== PARADA_DA_ROLETA && 'opacity-40 transition-opacity duration-300')}
            />
          ))}
        </div>
      </div>
      {/* Marcador central: moldura com uma seta em cima e outra embaixo. */}
      <div className="pointer-events-none absolute inset-y-2 left-1/2 w-27 -translate-x-1/2">
        <div className={cn('absolute inset-0 rounded-xl border-3 border-[#ffd23f]', parou && 'roleta-parou')} />
        <div className="absolute -top-2 left-1/2 -translate-x-1/2 border-x-8 border-t-12 border-x-transparent border-t-[#ffd23f]" />
        <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 border-x-8 border-b-12 border-x-transparent border-b-[#ffd23f]" />
      </div>
    </div>
  )
}

/** Estouro de 14 pontas, irregular como os de gibi. */
const PONTAS_DO_POW =
  '60,2 70,24 92,8 90,33 117,30 99,48 119,62 96,69 108,93 83,86 80,114 66,93 51,118 43,94 21,108 27,83 2,82 22,66 3,48 28,44 14,19 40,28 42,5 54,24'

export function Pow({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 120" className={cn('festa-pow pointer-events-none drop-shadow-lg', className)}>
      <polygon points={PONTAS_DO_POW} fill="#ffd23f" stroke="#100d16" strokeWidth="3" strokeLinejoin="round" />
      <text
        x="60"
        y="71"
        textAnchor="middle"
        transform="rotate(-8 60 60)"
        className="font-heading font-extrabold italic"
        fontSize="31"
        fill="#e5383b"
        stroke="#ffffff"
        strokeWidth="5"
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        POW!
      </text>
    </svg>
  )
}

/** Explosão de confete. Quem chama dá a área (com `overflow-hidden`) e troca a `key` a cada sorteio. */
export function ExplosaoDeConfete({ papeis }: { papeis: Confete[] }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-30">
      {papeis.map((p, i) => (
        <span
          key={i}
          className="festa-confete absolute top-36 left-1/2 rounded-[2px]"
          style={
            {
              width: p.largura,
              height: p.altura,
              backgroundColor: p.cor,
              animationDelay: `${p.atraso}ms`,
              animationDuration: `${p.duracao}ms`,
              '--confete-lado': `${p.vaiAoLado}px`,
              '--confete-sobe': `${p.sobe}px`,
              '--confete-giro': `${p.giro}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}

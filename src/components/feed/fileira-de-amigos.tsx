'use client'

import { Avatar } from '@/components/ui/avatar'
import type { AmigoNaFileira } from '@/lib/feed-tela'
import { cn } from '@/lib/utils'

function Pessoa({
  apelido,
  nome,
  avatarUrl,
  novo,
  ativa,
  apagada,
  onClick,
}: AmigoNaFileira & { ativa: boolean; apagada: boolean; onClick: () => void }) {
  return (
    <li className="shrink-0">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={ativa}
        aria-label={`Ver só os posts de ${nome}${novo ? ' (tem post novo)' : ''}`}
        className={cn('flex w-16 flex-col items-center gap-1.5 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', apagada && 'opacity-45')}
      >
        <span className={cn('flex size-[60px] items-center justify-center rounded-full border-2', ativa || novo ? 'border-primary' : 'border-border')}>
          <Avatar apelido={apelido} nome={nome} url={avatarUrl} size={50} />
        </span>
        <span className={cn('w-full truncate text-center text-xs', ativa && 'font-semibold')}>{nome}</span>
      </button>
    </li>
  )
}

/** "Você" e os amigos: tocar mostra só os posts da pessoa; tocar de novo volta para todos. */
export function FileiraDeAmigos({
  amigos,
  eu,
  escolhida,
  onEscolher,
}: {
  amigos: AmigoNaFileira[]
  eu: { apelido: string; avatarUrl: string | null } | null
  escolhida: string | null
  onEscolher: (apelido: string | null) => void
}) {
  const pessoas = [...(eu ? [{ apelido: eu.apelido, nome: 'Você', avatarUrl: eu.avatarUrl, novo: false }] : []), ...amigos]

  return (
    <ul aria-label="Amigos" className="-mx-5 flex w-[calc(100%+2.5rem)] gap-3.5 overflow-x-auto px-5 py-0.5 lg:mx-0 lg:w-full lg:px-0">
      {pessoas.map((p) => (
        <Pessoa
          key={p.apelido}
          {...p}
          ativa={escolhida === p.apelido}
          apagada={escolhida !== null && escolhida !== p.apelido}
          onClick={() => onEscolher(escolhida === p.apelido ? null : p.apelido)}
        />
      ))}
    </ul>
  )
}

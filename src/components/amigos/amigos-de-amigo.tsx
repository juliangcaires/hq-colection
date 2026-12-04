'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Check, UserPlus } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button, buttonVariants } from '@/components/ui/button'
import { solicitarAmizade } from '@/app/(app)/amigos/actions'
import type { AmigoDeAmigo } from '@/lib/amigos-de-amigo'
import { desembrulhar } from '@/lib/resultado'

const VISIVEIS = 4

/** "Amigos de <nome>" no perfil de um amigo. "Adicionar" é o pedido de amizade de sempre (vale só com o aceite). */
export function AmigosDeAmigo({ nome, lista }: { nome: string; lista: AmigoDeAmigo[] }) {
  const router = useRouter()
  const [todos, setTodos] = useState(false)
  const [pedindo, setPedindo] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const mostrados = todos ? lista : lista.slice(0, VISIVEIS)

  function adicionar(apelido: string) {
    setPedindo(apelido)
    startTransition(async () => {
      try {
        desembrulhar(await solicitarAmizade(apelido))
        toast.success('Pedido enviado. Ele só vale quando a outra pessoa aceitar.')
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Algo deu errado')
      }
    })
  }

  return (
    <section className="flex flex-col gap-2" aria-label={`Amigos de ${nome}`}>
      <h2 className="font-heading text-lg font-bold break-words">
        Amigos de {nome} {lista.length > 0 && <span className="text-sm font-normal text-muted-foreground">({lista.length})</span>}
      </h2>
      {lista.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguém para mostrar por enquanto. Só aparece aqui quem também ligou a lista de amigos.</p>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {mostrados.map((p) => {
            const pessoa = (
              <>
                <Avatar apelido={p.apelido} nome={p.nome} url={p.avatar_url} size={40} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-semibold">{p.nome}</span>
                  <span className="truncate text-xs text-muted-foreground">@{p.apelido}</span>
                </span>
              </>
            )
            return (
              <li key={p.apelido} className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-card p-3">
                {/* Só o perfil de quem já é seu amigo abre; antes da amizade não há nada para ver. */}
                {p.relacao === 'amigo' ? (
                  <Link href={`/amigos/${p.apelido}`} className="flex min-w-0 flex-1 items-center gap-3">
                    {pessoa}
                  </Link>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-3">{pessoa}</div>
                )}
                {p.relacao === 'nenhuma' && (
                  <Button className="h-10 shrink-0 gap-1.5" disabled={isPending} onClick={() => adicionar(p.apelido)} aria-label={`Adicionar ${p.nome}`}>
                    <UserPlus className="size-4" aria-hidden />
                    {isPending && pedindo === p.apelido ? 'Enviando...' : 'Adicionar'}
                  </Button>
                )}
                {p.relacao === 'amigo' && (
                  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Check className="size-3.5" aria-hidden />
                    Já é seu amigo
                  </span>
                )}
                {p.relacao === 'enviada' && <span className="shrink-0 text-xs text-muted-foreground">Pedido enviado</span>}
                {/* Aceitar ou recusar continua na tela Amigos. */}
                {p.relacao === 'recebida' && (
                  <Link href="/amigos" className={buttonVariants({ variant: 'outline', className: 'h-10 shrink-0' })}>
                    Pedido recebido
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {lista.length > VISIVEIS && (
        <Button variant="ghost" className="h-10 w-fit" aria-expanded={todos} onClick={() => setTodos((v) => !v)}>
          {todos ? 'Ver menos' : `Ver todos (${lista.length})`}
        </Button>
      )}
    </section>
  )
}

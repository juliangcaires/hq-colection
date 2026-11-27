'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PackageCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { marcarChegou } from '@/app/(app)/itens/actions'
import { desembrulhar } from '@/lib/resultado'
import { cn } from '@/lib/utils'

/**
 * "Chegou": o item a caminho vira comprado, com a data de hoje (editável depois no item), mantendo loja e preço pago.
 * Sem diálogo: os dados da compra já foram preenchidos quando o pedido foi marcado.
 */
export function ChegouButton({
  itemIds,
  titulo,
  rotulo = 'Chegou',
  className,
  disabled = false,
  onDone,
}: {
  itemIds: string[]
  /** Título do item, quando é um só (texto do aviso e do leitor de tela). */
  titulo?: string
  rotulo?: string
  className?: string
  disabled?: boolean
  onDone?: () => void
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function chegou() {
    startTransition(async () => {
      try {
        const n = desembrulhar(await marcarChegou(itemIds))
        toast.success(itemIds.length === 1 && titulo ? `"${titulo}" chegou e entrou na coleção` : `${n} ${n === 1 ? 'item chegou' : 'itens chegaram'} e entraram na coleção`)
        onDone?.()
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Erro ao marcar a chegada')
      }
    })
  }

  return (
    <Button
      variant="outline"
      aria-label={titulo ? `${titulo} chegou` : undefined}
      disabled={disabled || isPending || itemIds.length === 0}
      onClick={chegou}
      className={cn('h-11 gap-1.5 border-success/60 px-4 text-success-text hover:text-success-text', className)}
    >
      <PackageCheck className="size-4" aria-hidden />
      {isPending ? 'Salvando...' : rotulo}
    </Button>
  )
}

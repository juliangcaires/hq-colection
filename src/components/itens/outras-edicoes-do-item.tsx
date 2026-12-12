'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { BookCopy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { definirMesmaObra, sairDaObra, type CandidatoVariante } from '@/app/(app)/itens/actions'
import { desembrulhar, type Resultado } from '@/lib/resultado'
import { VariantePicker, rotuloDoCandidato } from '@/components/itens/variante-picker'
import type { EstadoItem } from '@/lib/types'

export type EdicaoLigada = Pick<CandidatoVariante, 'id' | 'titulo' | 'numero_volume' | 'serie_nome' | 'capa_variante'> & { estado: EstadoItem }

const ESTADO: Record<EstadoItem, string> = { lido: 'lido', comprado: 'na estante', desejo: 'desejo' }

const AVISO = 'Cada edição continua um volume completo: conta na série dela e tem lido, nota e crítica próprios. As notas dos amigos valem para todas.'

/**
 * Na página do volume: a mesma obra em outras edições (idioma, formato) que o usuário tem (0042). Ligar ("Mesma obra
 * que..."), ver as edições ligadas e tirar esta do grupo.
 */
export function OutrasEdicoesDoItem({
  itemId,
  edicoes,
  sugestoes,
}: {
  itemId: string
  /** As outras edições do grupo (sem este item). */
  edicoes: EdicaoLigada[]
  /** Candidatos prontos: itens da coleção com a mesma chave de obra, fora do grupo. */
  sugestoes: CandidatoVariante[]
}) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [escolhido, setEscolhido] = useState<CandidatoVariante | null>(null)
  const [isPending, startTransition] = useTransition()

  function fechar() {
    setAberto(false)
    setEscolhido(null)
  }

  function rodar(acao: () => Promise<Resultado<unknown>>, mensagem: string) {
    startTransition(async () => {
      try {
        desembrulhar(await acao())
        toast.success(mensagem)
        fechar()
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Não foi possível salvar')
      }
    })
  }

  const botao = (
    <Button variant="outline" className="h-10 gap-2" aria-expanded={aberto} onClick={() => (aberto ? fechar() : setAberto(true))}>
      <BookCopy className="size-4" aria-hidden />
      Mesma obra que…
    </Button>
  )

  return (
    <>
      {edicoes.length > 0 ? (
        <div className="flex w-full basis-full flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-2/60 p-3 text-sm">
          <BookCopy className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">
            <p>
              <span className="font-medium">Você também tem esta obra em: </span>
              {edicoes.map((e, i) => (
                <span key={e.id}>
                  {i > 0 && ' · '}
                  <Link href={`/item/${e.id}`} className="text-link hover:underline">
                    {rotuloDoCandidato(e)}
                  </Link>
                  <span className="text-muted-foreground"> ({ESTADO[e.estado]})</span>
                </span>
              ))}
            </p>
            <p className="text-xs text-muted-foreground">{AVISO}</p>
          </div>
          <div className="flex gap-2">
            {botao}
            <Button
              variant="ghost"
              className="h-10"
              disabled={isPending}
              onClick={() => rodar(() => sairDaObra(itemId), 'Edição desligada da obra')}
            >
              Desligar esta
            </Button>
          </div>
        </div>
      ) : (
        botao
      )}
      {aberto && (
        <div className="order-last flex w-full basis-full flex-col gap-3 rounded-xl border border-border bg-surface-2/60 p-3">
          <p className="text-sm font-medium">Mesma obra que… (outra edição: idioma, formato)</p>
          <VariantePicker
            valor={escolhido}
            onChange={setEscolhido}
            excluirId={itemId}
            excluirIds={edicoes.map((e) => e.id)}
            sugestoes={sugestoes}
            disabled={isPending}
            placeholder="Buscar a outra edição pelo título"
            ariaLabel="Buscar a outra edição"
          />
          <p className="text-xs text-muted-foreground">{AVISO} Para a mesma edição com outra capa, use &quot;Mesmo volume que…&quot;.</p>
          <div className="flex gap-2">
            <Button
              className="h-10"
              disabled={!escolhido || isPending}
              onClick={() => escolhido && rodar(() => definirMesmaObra(itemId, escolhido.id), 'Edições ligadas como a mesma obra')}
            >
              Ligar
            </Button>
            <Button variant="outline" className="h-10" disabled={isPending} onClick={fechar}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { definirVariante, planoDoVinculo, vincularExemplar, type CandidatoVariante, type PlanoDoVinculo } from '@/app/(app)/itens/actions'
import { desembrulhar } from '@/lib/resultado'
import { VariantePicker, rotuloDoCandidato } from '@/components/itens/variante-picker'

type Ligado = Pick<CandidatoVariante, 'id' | 'titulo' | 'numero_volume' | 'serie_nome' | 'capa_variante'>

const AVISO = 'Os exemplares do mesmo volume compartilham lido, nota, crítica e data de leitura: editar um reflete nos outros.'

function ListaDeLigados({ itens }: { itens: Ligado[] }) {
  return itens.map((v, i) => (
    <span key={v.id}>
      {i > 0 && ', '}
      <Link href={`/item/${v.id}`} className="text-link hover:underline">
        {rotuloDoCandidato(v)}
      </Link>
    </span>
  ))
}

/** O que quem entra no grupo perde, em uma frase. */
function descreverPerda(plano: PlanoDoVinculo, nome: string, principal: string) {
  const perdas: string[] = []
  if (plano.leituras > 0) perdas.push(plano.leituras === 1 ? 'a leitura registrada' : `as ${plano.leituras} leituras registradas`)
  else perdas.push('o "lido"')
  perdas.push('nota e crítica')
  if (plano.favorito) perdas.push('o lugar nos favoritos')
  const lista = perdas.length > 1 ? `${perdas.slice(0, -1).join(', ')} e ${perdas.at(-1)}` : perdas[0]
  return `${nome} entra como outro exemplar de ${principal} e perde ${lista}. Ele passa a seguir a leitura de ${principal}.`
}

/**
 * Na página do volume: ligar a outro exemplar do mesmo volume ("mesmo volume que..."), ver os exemplares ligados ou
 * desvincular. Sem escolher direção: quem já estava na coleção continua principal (0041).
 */
export function VarianteDoItem({
  itemId,
  titulo,
  principal,
  variantes,
  sugestoes,
}: {
  itemId: string
  /** Rótulo deste item, para o aviso de confirmação. */
  titulo: string
  /** Quando este item entrou no grupo de outro: o principal (quem carrega a leitura). */
  principal: Ligado | null
  /** Quando este item é o principal: os outros exemplares do grupo. */
  variantes: Ligado[]
  /** Candidatos prontos (mesmo número na mesma série), sem o próprio item. */
  sugestoes: CandidatoVariante[]
}) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [escolhido, setEscolhido] = useState<CandidatoVariante | null>(null)
  const [confirmar, setConfirmar] = useState<{ plano: PlanoDoVinculo; mensagem: string } | null>(null)
  const [isPending, startTransition] = useTransition()

  function fechar() {
    setAberto(false)
    setEscolhido(null)
    setConfirmar(null)
  }

  function desvincular() {
    startTransition(async () => {
      try {
        desembrulhar(await definirVariante(itemId, null))
        toast.success('Vínculo desfeito')
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Não foi possível desfazer o vínculo')
      }
    })
  }

  function vincular(descartar: boolean) {
    if (!escolhido) return
    const outro = escolhido
    startTransition(async () => {
      try {
        if (!descartar) {
          const plano = desembrulhar(await planoDoVinculo(itemId, outro.id))
          if (plano.perdeHistorico && plano.entranteId) {
            const esteItem = plano.entranteId === itemId
            const nome = esteItem ? `"${titulo}"` : `"${rotuloDoCandidato(outro)}"`
            const nomePrincipal = esteItem ? `"${rotuloDoCandidato(outro)}"` : `"${titulo}"`
            setConfirmar({ plano, mensagem: descreverPerda(plano, nome, nomePrincipal) })
            return
          }
        }
        desembrulhar(await vincularExemplar(itemId, outro.id, descartar))
        toast.success('Exemplares ligados')
        fechar()
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Não foi possível salvar o vínculo')
      }
    })
  }

  if (principal) {
    return (
      <div className="flex w-full basis-full flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-2/60 p-3 text-sm">
        <Layers className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p>
            <span className="font-medium">Mesmo volume que </span>
            <ListaDeLigados itens={[principal]} />
          </p>
          <p className="text-xs text-muted-foreground">{AVISO} A leitura fica registrada no outro exemplar.</p>
        </div>
        <Button variant="outline" className="h-10" disabled={isPending} onClick={desvincular}>
          Desvincular
        </Button>
      </div>
    )
  }

  const botao = (
    <Button variant="outline" className="h-10 gap-2" aria-expanded={aberto} onClick={() => (aberto ? fechar() : setAberto(true))}>
      <Layers className="size-4" aria-hidden />
      Mesmo volume que…
    </Button>
  )

  return (
    <>
      {variantes.length > 0 ? (
        <div className="flex w-full basis-full flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-2/60 p-3 text-sm">
          <Layers className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">
            <p>
              <span className="font-medium">{variantes.length === 1 ? 'Outro exemplar deste volume: ' : 'Outros exemplares deste volume: '}</span>
              <ListaDeLigados itens={variantes} />
            </p>
            <p className="text-xs text-muted-foreground">{AVISO}</p>
          </div>
          {botao}
        </div>
      ) : (
        botao
      )}
      {aberto && (
        <div className="order-last flex w-full basis-full flex-col gap-3 rounded-xl border border-border bg-surface-2/60 p-3">
          <p className="text-sm font-medium">Mesmo volume que…</p>
          {confirmar ? (
            <>
              <p className="text-sm">{confirmar.mensagem}</p>
              <div className="flex gap-2">
                <Button variant="destructive" className="h-10" disabled={isPending} onClick={() => vincular(true)}>
                  Ligar mesmo assim
                </Button>
                <Button variant="outline" className="h-10" disabled={isPending} onClick={() => setConfirmar(null)}>
                  Voltar
                </Button>
              </div>
            </>
          ) : (
            <>
              <VariantePicker valor={escolhido} onChange={setEscolhido} excluirId={itemId} sugestoes={sugestoes} disabled={isPending} />
              <p className="text-xs text-muted-foreground">
                {AVISO} Quem já estava na coleção continua com a leitura e o histórico; o outro passa a acompanhá-lo.
              </p>
              <div className="flex gap-2">
                <Button className="h-10" disabled={!escolhido || isPending} onClick={() => vincular(false)}>
                  Ligar
                </Button>
                <Button variant="outline" className="h-10" disabled={isPending} onClick={fechar}>
                  Cancelar
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  )
}

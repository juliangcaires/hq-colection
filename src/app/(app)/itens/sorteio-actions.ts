'use server'

import { createClient } from '@/lib/supabase/server'
import { executar } from '@/lib/executar'
import { ErroDeNegocio } from '@/lib/resultado'
import { lerTodasAsLinhas } from '@/lib/paginar'
import { urlsDeCapas } from '@/lib/supabase/capas'
import { candidatosDeLeitura, type ItemParaSorteio, type SugestaoDeLeitura } from '@/lib/sorteio-leitura'

type Linha = ItemParaSorteio & { titulo: string; capa_url: string | null; serie: { nome: string } | null }

/**
 * Tudo o que pode ser sorteado no "Não sei o que ler". Vai a lista inteira para a tela, que sorteia (e sorteia de novo)
 * sem voltar ao servidor. Os lidos vêm junto porque decidem qual é o próximo volume de cada série.
 */
async function listarSugestoesDeLeituraImpl(): Promise<SugestaoDeLeitura[]> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new ErroDeNegocio('Não autenticado')

  const [linhas, abertos] = await Promise.all([
    lerTodasAsLinhas<Linha>((de, ate) =>
      supabase
        .from('itens')
        .select('id, serie_id, titulo, numero_volume, estado, variante_de, capa_url, created_at, serie:series(nome)')
        .in('estado', ['comprado', 'lido'])
        .order('id')
        .range(de, ate)
        .overrideTypes<Linha[], { merge: false }>()
    ),
    lerTodasAsLinhas<{ item_id: string }>((de, ate) =>
      supabase.from('emprestimos').select('item_id').is('devolvido_em', null).order('id').range(de, ate)
    ),
  ])

  const candidatos = candidatosDeLeitura(linhas, new Set(abertos.map((e) => e.item_id)))
  const capas = urlsDeCapas(candidatos.map((c) => c.item.capa_url))

  return candidatos.map(({ chave, item }) => ({
    chave,
    id: item.id,
    titulo: item.titulo,
    serieNome: item.serie?.nome ?? null,
    numeroVolume: item.numero_volume === null ? null : Number(item.numero_volume),
    capaUrl: capas.get(item.capa_url ?? '') || null,
  }))
}

export async function listarSugestoesDeLeitura() {
  return executar(() => listarSugestoesDeLeituraImpl())
}

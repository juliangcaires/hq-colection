'use client'

import { apagarComentarioDaLista, comentarNaLista, listarComentariosDaLista, listarReacoesDaLista, reagirNaLista } from '@/app/(app)/listas/actions'
import { InteracaoSocial } from '@/components/feed/interacao-social'
import type { ReacoesDoAlvo } from '@/lib/reacoes'

const ACOES = {
  reagir: reagirNaLista,
  listarReacoes: listarReacoesDaLista,
  comentar: comentarNaLista,
  apagarComentario: apagarComentarioDaLista,
  listarComentarios: listarComentariosDaLista,
}

/** Reagir e comentar uma lista (0028): a mesma conversa do feed, com as funções das listas. */
export function InteracaoDaLista({ listaId, reacoes, comentarios }: { listaId: string; reacoes: ReacoesDoAlvo; comentarios: number }) {
  return <InteracaoSocial alvoId={listaId} acoes={ACOES} reacoes={reacoes} comentarios={comentarios} />
}

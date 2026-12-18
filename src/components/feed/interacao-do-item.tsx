'use client'

import { apagarComentario, comentar, listarComentarios, listarReacoes, reagir } from '@/app/(app)/feed/actions'
import { InteracaoSocial } from '@/components/feed/interacao-social'
import type { ReacoesDoAlvo } from '@/lib/reacoes'

const ACOES = { reagir, listarReacoes, comentar, apagarComentario, listarComentarios }

/**
 * Reagir e comentar uma avaliação (o alvo é o item). Usado no feed e na lista de amigos da obra:
 * mesmas tabelas e mesmas funções do banco (0018), nada duplicado.
 */
export function InteracaoDoItem({ itemId, reacoes, comentarios, noFeed }: { itemId: string; reacoes: ReacoesDoAlvo; comentarios: number; noFeed?: boolean }) {
  return <InteracaoSocial alvoId={itemId} acoes={ACOES} reacoes={reacoes} comentarios={comentarios} noFeed={noFeed} />
}

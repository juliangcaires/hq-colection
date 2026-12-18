'use client'

import { createContext, useContext } from 'react'

const Contexto = createContext(false)

/** Se o feed do usuário está ligado: os formulários de leitura só falam em "publicar" quando há o que publicar. */
export function FeedAtivoProvider({ ativo, children }: { ativo: boolean; children: React.ReactNode }) {
  return <Contexto.Provider value={ativo}>{children}</Contexto.Provider>
}

export function useFeedAtivo(): boolean {
  return useContext(Contexto)
}

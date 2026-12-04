import type { SupabaseClient } from '@supabase/supabase-js'

/** A relação de quem está olhando com cada pessoa da lista. */
export type RelacaoComigo = 'nenhuma' | 'amigo' | 'enviada' | 'recebida'

export type AmigoDeAmigo = { apelido: string; nome: string; avatar_url: string | null; relacao: RelacaoComigo }

/**
 * Amigos de um amigo (0040). `null` = não há lista para você (sem amizade aceita ou o dono não ligou a opção).
 * Quem decide quem aparece é o banco: `amigo_amigos` só devolve quem também ligou, e nunca você.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function carregarAmigosDoAmigo(supabase: SupabaseClient<any>, apelido: string): Promise<AmigoDeAmigo[] | null> {
  const { data, error } = await supabase.rpc('amigo_amigos', { p_apelido: apelido })
  if (error) throw new Error(error.message)
  return (data as AmigoDeAmigo[] | null) ?? null
}

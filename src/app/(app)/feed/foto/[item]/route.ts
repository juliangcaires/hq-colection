import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/servico'
import { servirCapaAutorizada } from '@/lib/servir-capa'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Foto da crítica de um post do feed (0043). O banco só devolve o caminho se o post estiver visível para quem pede
 * e a crítica puder ser vista (escopo `notas_criticas`, não privada); fora disso, 404. O `?v=` da URL só quebra cache.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ item: string }> }) {
  const { item } = await params
  if (!UUID.test(item)) return new Response('Not found', { status: 404 })

  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  if (!claims?.claims.sub) return new Response('Unauthorized', { status: 401 })

  const { data: caminho, error } = await supabase.rpc('feed_foto_critica', { p_item: item })
  if (error || typeof caminho !== 'string' || !caminho) return new Response('Not found', { status: 404 })

  return servirCapaAutorizada(createServiceClient(), caminho)
}

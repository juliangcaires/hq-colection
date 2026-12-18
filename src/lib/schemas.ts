import { z } from 'zod'

export const tipoObraSchema = z.enum(['hq', 'manga'])
/** Nota da leitura: de 0,5 a 5, em passos de meia estrela. */
export const notaSchema = z.coerce
  .number()
  .min(0.5)
  .max(5)
  .refine((n) => Number.isInteger(n * 2), 'A nota vai de meia em meia estrela')

/** Data AAAA-MM-DD. */
export const dataIsoSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida')

export const estadoItemSchema = z.enum(['desejo', 'comprado', 'lido'])
export const tipoTagSchema = z.enum([
  'personagem',
  'editora',
  'arco',
  'selo',
  'autor',
  'universo',
  'outro',
])

export const tagInputSchema = z.object({
  nome: z.string().trim().min(1, 'Nome obrigatório').max(80),
  tipo: tipoTagSchema,
  cor: z.string().trim().max(20).optional().nullable(),
})

export const serieInputSchema = z.object({
  nome: z.string().trim().min(1, 'Nome obrigatório').max(200),
  tipo: tipoObraSchema.default('hq'),
  total_volumes: z.coerce.number().int().positive().optional().nullable(),
  em_publicacao: z.coerce.boolean().default(true),
  tem_numeracao: z.coerce.boolean().default(false),
  observacoes: z.string().trim().max(2000).optional().nullable(),
  critica_privada: z.boolean().optional(),
  tagIds: z.array(z.string().uuid()).default([]),
})

export const itemInputSchema = z.object({
  titulo: z.string().trim().min(1, 'Título obrigatório').max(200),
  serie_id: z.string().uuid().optional().nullable(),
  numero_volume: z.coerce.number().optional().nullable(),
  tipo: tipoObraSchema.default('hq'),
  isbn: z.string().trim().max(20).optional().nullable(),
  estado: estadoItemSchema.default('desejo'),
  prioridade: z.coerce.number().int().default(0),
  preco: z.coerce.number().nonnegative().optional().nullable(),
  loja: z.string().trim().max(120).optional().nullable(),
  data_aquisicao: z.string().optional().nullable(),
  nota: notaSchema.optional().nullable(),
  critica: z.string().trim().max(2000).optional().nullable(),
  /** Data em que foi lido (AAAA-MM-DD); só vale com estado `lido`. */
  lido_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  /** Crítica que nunca aparece em link nem para amigos. */
  critica_privada: z.boolean().optional(),
  /** Crítica com spoiler: os outros veem um cartão recolhido (0024). */
  critica_spoiler: z.boolean().optional(),
  /** Leitura antiga: marca como lido sem criar post no feed (0047). Só vale no momento em que vira lido. */
  feed_sem_post: z.boolean().optional(),
  /** Principal do grupo de exemplares do mesmo volume (no cadastro: o item novo entra no grupo dele); ausente = não mexe, null = desvincula. */
  variante_de: z.string().uuid().optional().nullable(),
  /** A capa deste exemplar é variante (0041), com ou sem o volume normal. Ausente = não mexe. */
  capa_variante: z.boolean().optional(),
  /** Qual capa variante é (ex.: "Capa Jim Lee"). Ausente = não mexe; só vale com `capa_variante`. */
  capa_variante_nome: z.string().trim().max(80).optional().nullable(),
  /** "A caminho" (0038): data do pedido de um desejo já comprado. Ausente = não mexe; null = tira a marcação. */
  pedido_em: dataIsoSchema.optional().nullable(),
  /** Previsão de chegada do item a caminho. Ausente = não mexe; null = sem previsão. */
  previsao_chegada: dataIsoSchema.optional().nullable(),
  /** Compra do lote "a caminho" (0039). O formulário só limpa (null, ao tirar a marcação); ausente = não mexe. */
  compra_id: z.null().optional(),
  tagIds: z.array(z.string().uuid()).default([]),
})

/** Vincular/desvincular vários itens de uma série de uma vez. */
export const itensDaSerieSchema = z.object({
  serieId: z.string().uuid(),
  itemIds: z.array(z.string().uuid()).min(1, 'Selecione ao menos um item').max(500),
})

/** Inclusão de itens numa série levando junto o número de cada volume.
 *  `numero` é nulo quando a série não é numerada — aí o valor é simplesmente ignorado. */
export const itensComNumeroSchema = z.object({
  serieId: z.string().uuid(),
  itens: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        numero: z.number().finite().nullable(),
      })
    )
    .min(1, 'Selecione ao menos um item')
    .max(500),
})

export const adquirirInputSchema = z.object({
  preco: z.coerce.number().nonnegative().optional().nullable(),
  loja: z.string().trim().max(120).optional().nullable(),
  data_aquisicao: z.string().optional().nullable(),
})

/** Marcar aquisição de vários itens da lista de desejos de uma vez.
 *  `preco` é UNITÁRIO: o mesmo valor é gravado em cada item do lote. */
export const adquirirLoteSchema = adquirirInputSchema.extend({
  itemIds: z.array(z.string().uuid()).min(1, 'Selecione ao menos um item').max(500),
})

/** Criação de vários volumes de uma série de uma vez ("comprei do 1 ao 3 e do 5 ao 7").
 *  O teto de 200 é o mesmo do parser de faixas — lote maior que isso é engano de digitação. */
export const criarVolumesInputSchema = z.object({
  serieId: z.string().uuid(),
  numeros: z
    .array(z.number().int().positive())
    .min(1, 'Informe ao menos um volume')
    .max(200, 'No máximo 200 volumes por vez'),
  estado: estadoItemSchema.default('comprado'),
  prioridade: z.coerce.number().int().default(0),
  preco: z.coerce.number().nonnegative().optional().nullable(),
  loja: z.string().trim().max(120).optional().nullable(),
  data_aquisicao: z.string().optional().nullable(),
  tagIds: z.array(z.string().uuid()).default([]),
})

export type TagInput = z.infer<typeof tagInputSchema>
export type ItensDaSerieInput = z.infer<typeof itensDaSerieSchema>
export type ItensComNumeroInput = z.infer<typeof itensComNumeroSchema>
export type SerieInput = z.infer<typeof serieInputSchema>
export type ItemInput = z.infer<typeof itemInputSchema>
/** "A caminho" em lote (0038): os mesmos dados do pedido para todos os desejos selecionados.
 *  Loja e preço vazios não apagam o que o item já tem; a previsão não pode ser antes do pedido. */
export const aCaminhoInputSchema = z
  .object({
    pedido_em: dataIsoSchema,
    previsao_chegada: dataIsoSchema.optional().nullable().or(z.literal('')),
    loja: z.string().trim().max(120).optional().nullable(),
    preco: z.coerce.number().nonnegative().optional().nullable(),
  })
  .refine((d) => !d.previsao_chegada || d.previsao_chegada >= d.pedido_em, {
    message: 'A previsão de chegada não pode ser antes do pedido',
    path: ['previsao_chegada'],
  })

export const aCaminhoLoteSchema = z.object({
  itemIds: z.array(z.string().uuid()).min(1, 'Selecione ao menos um item').max(500),
  dados: aCaminhoInputSchema,
})

/** "A caminho" com dados por item (modo "cada um com sua data", 0039): as mesmas regras do lote, item a item. */
export const aCaminhoPorItemSchema = z
  .array(aCaminhoInputSchema.and(z.object({ itemId: z.string().uuid() })))
  .min(1, 'Selecione ao menos um item')
  .max(500)
  .refine((l) => new Set(l.map((i) => i.itemId)).size === l.length, { message: 'Item repetido na lista' })

export type AdquirirInput = z.infer<typeof adquirirInputSchema>
export type ACaminhoInput = z.input<typeof aCaminhoInputSchema>
export type ACaminhoPorItemInput = z.input<typeof aCaminhoPorItemSchema>
export type AdquirirLoteInput = z.infer<typeof adquirirLoteSchema>
export type CriarVolumesInput = z.infer<typeof criarVolumesInputSchema>

/** Candidato de capa vindo do cliente: tudo é re-validado, a URL ainda passa pela allowlist de hosts no download. */
export const candidatoCapaSchema = z.object({
  url: z.string().url().max(1000),
  label: z.string().max(300).default(''),
  provedor: z.enum(['google_books', 'open_library', 'anilist', 'mangadex', 'comunidade']),
  ref: z.string().max(64).regex(/^[A-Za-z0-9-]+$/).nullish(),
  usos: z.number().int().min(0).max(1_000_000).optional(),
  destaque: z.boolean().optional(),
})

const referenciaDeTagSchema = z.union([
  z.object({ tagId: z.string().uuid() }),
  z.object({ criar: z.string().trim().min(1).max(80) }),
])
export type ReferenciaDeTag = z.infer<typeof referenciaDeTagSchema>

/** Confirmação do cadastro por ISBN: o que a pessoa aceitou na prévia (série, editora e autores já resolvidos ou a criar). */
export const cadastroIsbnSchema = z.object({
  isbn13: z.string().trim().min(1).max(20),
  edicaoId: z.string().uuid().nullish(),
  titulo: z.string().trim().min(1, 'Título obrigatório').max(200),
  tipo: tipoObraSchema.default('hq'),
  estado: estadoItemSchema.default('desejo'),
  numero_volume: z.number().finite().nullable().default(null),
  serie: z
    .union([z.object({ id: z.string().uuid() }), z.object({ nova: z.string().trim().min(1).max(200) })])
    .nullable()
    .default(null),
  editora: referenciaDeTagSchema.nullable().default(null),
  autores: z.array(referenciaDeTagSchema).max(20).default([]),
})
export type CadastroIsbnInput = z.input<typeof cadastroIsbnSchema>

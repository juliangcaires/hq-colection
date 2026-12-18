'use client'

import { OpcaoEmLinha } from '@/components/itens/opcao-em-linha'

/**
 * "Leitura antiga": registra a leitura (data, nota e crítica) sem criar post no feed dos amigos (0047).
 * Sempre começa desmarcada: publicar continua sendo o padrão.
 */
export function OpcaoLeituraAntiga({
  marcada,
  onMudar,
  desabilitado,
  className,
}: {
  marcada: boolean
  onMudar: (marcada: boolean) => void
  desabilitado?: boolean
  className?: string
}) {
  return <OpcaoEmLinha titulo="Leitura antiga" descricao="Não publicar no feed" marcada={marcada} onMudar={onMudar} desabilitado={desabilitado} className={className} />
}

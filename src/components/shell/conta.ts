/** Quem está logado, como o shell (header, barra de baixo e sidebar) precisa. */
export type ContaDoUsuario = { email?: string; apelido: string | null; nome: string | null; avatarUrl: string | null }

/** Nome mostrado: o de exibição, senão o apelido, senão o começo do e-mail. */
export function nomeDaConta(conta: ContaDoUsuario): string {
  return conta.nome || conta.apelido || conta.email?.split('@')[0] || 'Perfil'
}

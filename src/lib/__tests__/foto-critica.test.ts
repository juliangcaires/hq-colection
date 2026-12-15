import { describe, expect, it } from 'vitest'
import {
  ARQUIVO_DE_FOTO_CRITICA,
  caminhoDaFotoDaCritica,
  LIMITE_FOTO_CRITICA_BYTES,
  problemaDoArquivoDeFoto,
  urlDaFotoDoFeed,
  urlDaFotoPropria,
} from '@/lib/foto-critica'

const U = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'

describe('problemaDoArquivoDeFoto', () => {
  it('aceita JPEG, PNG e WebP dentro do limite', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) expect(problemaDoArquivoDeFoto({ type, size: 1000 })).toBeNull()
  })

  it('recusa formato inválido com mensagem clara', () => {
    expect(problemaDoArquivoDeFoto({ type: 'image/heic', size: 1000 })).toMatch(/JPEG, PNG ou WebP/)
    expect(problemaDoArquivoDeFoto({ type: 'application/pdf', size: 1000 })).toMatch(/Formato não suportado/)
  })

  it('recusa arquivo vazio e grande demais', () => {
    expect(problemaDoArquivoDeFoto({ type: 'image/jpeg', size: 0 })).toMatch(/vazio/)
    expect(problemaDoArquivoDeFoto({ type: 'image/jpeg', size: LIMITE_FOTO_CRITICA_BYTES + 1 }, LIMITE_FOTO_CRITICA_BYTES)).toMatch(/5 MB/)
  })
})

describe('caminho e URLs da foto', () => {
  it('o caminho fica na pasta do dono e no formato que o check da 0043 exige', () => {
    const c = caminhoDaFotoDaCritica(U, ITEM, 'webp', 1734000000000)
    expect(c).toBe(`${U}/${ITEM}-resenha-1734000000000.webp`)
    expect(c).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}-resenha-[0-9]{10,16}\.(jpg|png|webp)$/)
    expect(ARQUIVO_DE_FOTO_CRITICA.test(c.split('/')[1])).toBe(true)
  })

  it('URL do feed carrega a versão; versão fora do formato não vira URL', () => {
    const versao = `${ITEM}-resenha-1734000000000.webp`
    expect(urlDaFotoDoFeed(ITEM, versao)).toBe(`/feed/foto/${ITEM}?v=${versao}`)
    expect(urlDaFotoDoFeed(ITEM, null)).toBeNull()
    expect(urlDaFotoDoFeed(ITEM, '../../etc/passwd')).toBeNull()
  })

  it('foto própria vai pela rota de capas do dono (só o nome do arquivo)', () => {
    expect(urlDaFotoPropria(`${U}/${ITEM}-resenha-1734000000000.jpg`)).toBe(`/api/capa/${ITEM}-resenha-1734000000000.jpg`)
    expect(urlDaFotoPropria(null)).toBeNull()
    expect(urlDaFotoPropria(`${U}/${ITEM}-1734000000000.jpg`)).toBeNull()
  })
})

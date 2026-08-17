import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

const [
  routes,
  termsPage,
  privacyPage,
  legalRenderer,
  footer,
  landingPage,
  registerPage,
  registerSchema,
  authApi,
  termsDocument,
  privacyDocument,
] = await Promise.all([
  read('../src/routes/AppRoutes.tsx'),
  read('../src/pages/TermsOfUse.tsx'),
  read('../src/pages/PrivacyPolicy.tsx'),
  read('../src/components/legal/LegalDocument.tsx'),
  read('../src/components/layout/Footer.tsx'),
  read('../src/pages/LandingPage.tsx'),
  read('../src/pages/Register.tsx'),
  read('../src/features/auth/schemas/registerSchema.ts'),
  read('../src/features/auth/services/authApi.ts'),
  read('../docs/legal/TERMOS-DE-USO.md'),
  read('../docs/legal/POLITICA-DE-PRIVACIDADE.md'),
])

test('rotas publicas renderizam diretamente os documentos legais revisados', () => {
  assert.match(routes, /path="\/termos" element={<TermsOfUse \/>}/)
  assert.match(routes, /path="\/privacidade" element={<PrivacyPolicy \/>}/)
  assert.match(termsPage, /TERMOS-DE-USO\.md\?raw/)
  assert.match(privacyPage, /POLITICA-DE-PRIVACIDADE\.md\?raw/)
  assert.match(legalRenderer, /<ReactMarkdown/)
  assert.match(legalRenderer, /remarkPlugins=\{\[remarkGfm\]\}/)
  assert.match(termsDocument, /# Termos de Uso — GF Royal/)
  assert.match(privacyDocument, /# Política de Privacidade — GF Royal/)
})

test('pendencias de Razao Social e CNPJ continuam presentes e recebem destaque visual', () => {
  for (const document of [termsDocument, privacyDocument]) {
    assert.match(document, /\*\*Razão Social:\*\* \*\*\[PENDENTE\]\*\*/)
    assert.match(document, /\*\*CNPJ:\*\* \*\*\[PENDENTE\]\*\*/)
  }
  assert.match(legalRenderer, /includes\('\[PENDENTE'\)/)
  assert.match(legalRenderer, /legal-pending/)
})

test('footer compartilhado oferece links legais inclusive na Home', () => {
  assert.match(footer, /to="\/termos">Termos de Uso/)
  assert.match(footer, /to="\/privacidade">Política de Privacidade/)
  assert.match(landingPage, /import Footer from '..\/components\/layout\/Footer'/)
  assert.match(landingPage, /<Footer \/>/)
})

test('cadastro bloqueia falta de aceite, abre documentos em nova aba e envia o aceite', () => {
  assert.match(registerSchema, /terms: z\.boolean\(\)\.refine\(\(value\) => value, 'Você precisa aceitar os termos\.'\)/)
  assert.match(registerPage, /target="_blank" to="\/termos"/)
  assert.match(registerPage, /target="_blank" to="\/privacidade"/)
  assert.match(registerPage, /errors\.terms\?\.message/)
  assert.match(authApi, /termsAccepted: payload\.terms/)
})

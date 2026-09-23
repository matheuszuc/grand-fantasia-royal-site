import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const verifyEmail = await readFile(new URL('../src/pages/VerifyEmail.tsx', import.meta.url), 'utf8')
const registrationDiscord = await readFile(new URL('../src/pages/RegisterDiscord.tsx', import.meta.url), 'utf8')
const integrations = await readFile(new URL('../src/pages/UserIntegrations.tsx', import.meta.url), 'utf8')
const service = await readFile(new URL('../backend/src/modules/integrations/discord.controller.ts', import.meta.url), 'utf8')

test('verified registration offers Discord then continues to login', () => {
  assert.match(verifyEmail, /navigate\('\/register\/discord'/)
  assert.match(registrationDiscord, /navigate\('\/login'/)
  assert.match(registrationDiscord, /connectRegistrationDiscord/)
  assert.match(registrationDiscord, /completeRegistrationDiscord/)
  assert.match(registrationDiscord, /Não conectar agora/)
  assert.match(registrationDiscord, /Login Diário nem do Passe de Batalha \(ideal para conta "mula"\)/)
  assert.doesNotMatch(service, /Conecte seu Discord para concluir o cadastro/)
})

test('registration and legacy flows reuse the same backend link method', () => {
  assert.ok((service.match(/discordIntegrationService\.link/g) ?? []).length >= 2)
  assert.match(integrations, /connectDiscord\('integrations'\)/)
  assert.match(service, /frontendResultUrl\(code, "register"\)/)
})

test('existing Discord gates remain the source of truth after registration', async () => {
  const dailyLoginLogic = await readFile(new URL('../backend/src/modules/daily-login/daily-login.logic.ts', import.meta.url), 'utf8')
  const battlePassLogic = await readFile(new URL('../backend/src/modules/battle-pass/battle-pass.logic.ts', import.meta.url), 'utf8')

  assert.match(dailyLoginLogic, /hasDailyLoginDiscordRequirement\(discordUserId/)
  assert.match(battlePassLogic, /hasBattlePassDiscordRequirement\(discordUserId/)
  assert.match(integrations, /connectDiscord\('integrations'\)/)
})

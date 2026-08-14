import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const register = await readFile(new URL('../src/pages/Register.tsx', import.meta.url), 'utf8')
const registrationDiscord = await readFile(new URL('../src/pages/RegisterDiscord.tsx', import.meta.url), 'utf8')
const integrations = await readFile(new URL('../src/pages/UserIntegrations.tsx', import.meta.url), 'utf8')
const service = await readFile(new URL('../backend/src/modules/integrations/discord.controller.ts', import.meta.url), 'utf8')

test('new registration continues to the mandatory Discord step', () => {
  assert.match(register, /navigate\('\/register\/discord'/)
  assert.match(registrationDiscord, /connectRegistrationDiscord/)
  assert.match(registrationDiscord, /completeRegistrationDiscord/)
})

test('registration and legacy flows reuse the same backend link method', () => {
  assert.ok((service.match(/discordIntegrationService\.link/g) ?? []).length >= 2)
  assert.match(integrations, /connectDiscord\('integrations'\)/)
  assert.match(service, /frontendResultUrl\(code, "register"\)/)
})

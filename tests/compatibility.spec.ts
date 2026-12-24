import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { evaluatePluginCompatibility } from '@deepseek-ai/dsh-app-boot'
import { describe, expect, it } from 'vitest'

const { satisfies } = createRequire(import.meta.resolve('@deepseek-ai/dsh-app-boot'))('semver')

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const { engines, ...peerOnly } = manifest

describe('DSH installation compatibility', () => {
  it.each(['0.2.2-rc.5', '0.3.0-rc.2', '0.3.0-rc.4', '0.4.0-alpha.1'])('admits %s peers without includePrerelease', (version) => {
    for (const [name, range] of Object.entries(manifest.peerDependencies)) {
      if (name.startsWith('@deepseek-ai/dsh-')) {
        expect(satisfies(version, range), name).toBe(true)
      }
    }
  })

  it.each(['18.2.0', '19.3.1'])('admits the host React %s runtime', (version) => {
    expect(satisfies(version, manifest.peerDependencies.react)).toBe(true)
  })

  it.each([
    ['@deepseek-ai/cordis', '4.2.2-alpha.3'],
    ['@deepseek-ai/cordis-plugin-loader', '1.2.2-alpha.3'],
    ['@deepseek-ai/schemastery', '3.20.2-alpha.3'],
  ])('admits the DSH 0.4 runtime peer %s@%s', (name, version) => {
    expect(satisfies(version, manifest.peerDependencies[name])).toBe(true)
  })

  it.each([
    '0.1.7-rc.2', '0.2.0-rc.2', '0.2.1-rc.2', '0.2.2-rc.5', '0.3.0-rc.2', '0.3.0-rc.4', '0.3.0-rc.5',
    '0.4.0-alpha.1', '0.4.0', '0.5.0-alpha.1', '0.5.0', '0.6.0', '0.99.0',
  ])('admits DSH %s without exemptions', (version) => {
    expect(evaluatePluginCompatibility(manifest, {}, version)).toBeUndefined()
    expect(evaluatePluginCompatibility(peerOnly, {}, version)).toBeUndefined()
  })

  it.each([
    '0.1.7-rc.1', '0.2.0-rc.1', '0.3.0-rc.1', '1.0.0-0', '1.0.0-alpha.1', '1.0.0',
  ])('rejects unsupported DSH %s', (version) => {
    expect(evaluatePluginCompatibility(manifest, {}, version)).toMatchObject({
      runtimeVersion: version,
      requirements: { 'engines.dsh': engines.dsh },
      exempted: false,
    })
    expect(evaluatePluginCompatibility(peerOnly, {}, version)).toMatchObject({ exempted: false })
  })

  it('reproduces the previous peer-range rejection on DSH 0.2.0-rc.2', () => {
    const peerDependencies = Object.fromEntries(Object.entries(manifest.peerDependencies).map(([name, range]) => [
      name, name.startsWith('@deepseek-ai/dsh-') ? '^0.1.7-rc.2' : range,
    ]))
    expect(evaluatePluginCompatibility({ ...peerOnly, peerDependencies }, {}, '0.2.0-rc.2'))
      .toMatchObject({ runtimeVersion: '0.2.0-rc.2', exempted: false })
  })
})

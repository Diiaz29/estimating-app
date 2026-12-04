import { describe, expect, it } from 'vitest'
import { assemblyMinutesPerPerson, storeBuildMinutes, storeInstallMinutes } from './assemblyMinutes'

describe('assembly minutes per person', () => {
  it('converts existing labor totals using separate shop and install crews', () => {
    expect(assemblyMinutesPerPerson({ build_minutes: 240, install_minutes: 50 }))
      .toEqual({ build: 120, install: 12.5 })
  })

  it('round-trips edited per-person minutes without rounding', () => {
    expect(assemblyMinutesPerPerson({
      build_minutes: storeBuildMinutes(14.25),
      install_minutes: storeInstallMinutes(2.125),
    })).toEqual({ build: 14.25, install: 2.125 })
  })
})

import type { Assembly } from './types'

// Stored library minutes represent total labor on the original reference crews.
// Convert at the point of use so older clients and bid review signatures retain
// the same stored data through the per-person rollout.
const REFERENCE_SHOP_HEADS = 2
const REFERENCE_INSTALL_HEADS = 4

export function assemblyMinutesPerPerson(assembly: Pick<Assembly, 'build_minutes' | 'install_minutes'>) {
  return {
    build: Number(assembly.build_minutes) / REFERENCE_SHOP_HEADS,
    install: Number(assembly.install_minutes) / REFERENCE_INSTALL_HEADS,
  }
}

export function storeBuildMinutes(minutesPerPerson: number) {
  return minutesPerPerson * REFERENCE_SHOP_HEADS
}

export function storeInstallMinutes(minutesPerPerson: number) {
  return minutesPerPerson * REFERENCE_INSTALL_HEADS
}

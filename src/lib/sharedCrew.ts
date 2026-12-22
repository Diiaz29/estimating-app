import { validCrew, type CrewSettings } from './crewAvailability'
import { supabase } from './supabase'

export interface SharedCrew {
  settings: CrewSettings
  version: number
}

const columns = 'shop,install,hours,days,version'

function verifiedCrew(row: unknown): SharedCrew {
  if (!validCrew(row) || !('version' in row) || typeof row.version !== 'number' ||
      !Number.isSafeInteger(row.version) || row.version < 1) {
    throw new Error('The shared crew settings could not be verified.')
  }
  const { shop, install, hours, days, version } = row
  return { settings: { shop, install, hours, days }, version }
}

export async function loadSharedCrew(): Promise<SharedCrew> {
  const { data, error } = await supabase!.from('capacity_crew_settings').select(columns).eq('id', 1).single()
  if (error) throw new Error(error.message)
  return verifiedCrew(data)
}

// An empty result means the caller's version was not current or the row
// was inaccessible. Never upsert defaults or claim an unconfirmed save.
export async function saveSharedCrew(settings: CrewSettings, version: number): Promise<SharedCrew | null> {
  if (!validCrew(settings) || !Number.isSafeInteger(version) || version < 1) throw new Error('Check your crew settings.')
  const { shop, install, hours, days } = settings
  const { data, error } = await supabase!.from('capacity_crew_settings')
    .update({ shop, install, hours, days, version: version + 1 })
    .eq('id', 1).eq('version', version).select(columns).maybeSingle()
  if (error?.code === '40001') return null
  if (error) throw new Error(error.code === '42501'
    ? 'Your account cannot update shared crew settings.'
    : 'Could not confirm the save. Check your connection and try again.')
  if (!data) return null
  const saved = verifiedCrew(data)
  if (saved.version !== version + 1) throw new Error('Could not confirm the saved crew settings.')
  return saved
}

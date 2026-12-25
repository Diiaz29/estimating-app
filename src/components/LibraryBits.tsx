import { supabase } from '../lib/supabase'
import { confirmLibraryPrice } from '../lib/confirmLibraryPrice'

/** Mark a material/finish price as re-checked today (no cost change). */
export async function confirmPrice(table: 'materials' | 'finishes', id: string) {
  return confirmLibraryPrice(supabase!, table, id)
}

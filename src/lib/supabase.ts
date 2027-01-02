import { createClient } from '@supabase/supabase-js'
import { demoFetch, demoKey, demoUrl, inDemo } from './demo'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

// These come from your .env file (locally) and Vercel environment variables (in production).
// If either is missing, the app will show a clear "not connected" message instead of crashing.
export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase = inDemo
  ? createClient(demoUrl, demoKey, { global: { fetch: demoFetch } })
  : supabaseConfigured
    ? createClient(supabaseUrl!, supabaseAnonKey!)
    : null

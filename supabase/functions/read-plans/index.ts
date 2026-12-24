// Reads the sheets of a plan set with Claude and returns the details a new bid
// starts from. Also works out the drive from the shop to an address.
// The browser opens the PDF and sends only text and a few pictures, because
// plan sets are far too big to send whole. Nothing is saved here: the person
// checks everything in the New bid form first.
// The Anthropic key lives in the function secrets (ANTHROPIC_API_KEY).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'
import { PLAN_INSTRUCTIONS, PLAN_SCHEMA, tidyPlanDetails } from '../_shared/plan-details.ts'
import { drivingMiles } from '../_shared/distance.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// A little above what the browser sends (src/lib/planSheets.ts), so one call can't run up a large bill.
const MAX_SHEETS = 80
const MAX_IMAGES = 12
const MAX_TEXT = 160_000
const MAX_BODY = 20 * 1024 * 1024

interface Sheet { file: string; page: number; pages: number; text: string; image: string | null }

function sheetsFrom(value: unknown): Sheet[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_SHEETS) return null
  const sheets: Sheet[] = []
  for (const entry of value) {
    const { file, page, pages, text, image } = (entry ?? {}) as Record<string, unknown>
    if (typeof file !== 'string' || typeof page !== 'number' || typeof pages !== 'number' || typeof text !== 'string') return null
    if (image !== null && (typeof image !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(image))) return null
    sheets.push({ file: file.slice(0, 200), page, pages, text, image: image as string | null })
  }
  if (sheets.filter(s => s.image).length > MAX_IMAGES) return null
  if (sheets.reduce((sum, s) => sum + s.text.length, 0) > MAX_TEXT) return null
  return sheets
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

  // Who is asking? Only people who can start a bid get to spend API credit.
  const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: { user } } = await caller.auth.getUser()
  if (!user) return json(401, { error: 'Not signed in' })
  const { data: profile } = await caller.from('profiles').select('role').eq('id', user.id).single()
  if (!['admin', 'estimator', 'office'].includes(profile?.role ?? '')) return json(403, { error: 'Your role cannot start bids' })

  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return json(413, { error: 'Too much to read at once' })
  const body = await req.json().catch(() => null) as Record<string, unknown> | null

  if (body?.action === 'distance') {
    const address = body.address
    if (typeof address !== 'string' || !address.trim() || address.length > 300) return json(400, { error: 'An address is required' })
    const { data: shop } = await caller.from('text_settings').select('value').eq('key', 'company_address').single()
    if (!shop?.value?.trim()) return json(200, { ok: false, reason: 'Add the company address in Settings first.' })
    return json(200, await drivingMiles(shop.value, address))
  }

  const sheets = sheetsFrom(body?.sheets)
  if (!sheets) return json(400, { error: 'Plan sheets are required' })
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json(200, { ok: false, reason: 'Plan reading is not set up yet (no ANTHROPIC_API_KEY secret).' })

  const content: Anthropic.ContentBlockParam[] = []
  for (const sheet of sheets) {
    content.push({ type: 'text', text: `<sheet file=${JSON.stringify(sheet.file)} page="${sheet.page} of ${sheet.pages}">\n${sheet.text || '(no readable text on this sheet)'}\n</sheet>` })
    if (sheet.image) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: sheet.image } })
  }
  content.push({ type: 'text', text: 'Pull the details for a new millwork bid from these sheets.' })

  try {
    // Supabase drops a request that is silent for 150 seconds, so give up first and say why.
    const client = new Anthropic({ apiKey, timeout: 130_000, maxRetries: 0 })
    const response = await client.messages.create({
      model: 'claude-opus-5-6',
      max_tokens: 16000, // thinking counts toward this too
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: PLAN_SCHEMA } },
      system: PLAN_INSTRUCTIONS,
      messages: [{ role: 'user', content }],
    })
    // Any other stop means the answer was refused, cut off or never matched the schema.
    if (response.stop_reason !== 'end_turn') return json(200, { ok: false, reason: 'Could not read these plans' })
    const text = response.content.find((b) => b.type === 'text')?.text ?? ''
    return json(200, { ok: true, details: tidyPlanDetails(JSON.parse(text)) })
  } catch (e) {
    console.error('read-plans', e instanceof Error ? e.message : e)
    const reason = e instanceof Anthropic.APIConnectionTimeoutError ? 'Reading took too long'
      : e instanceof Anthropic.RateLimitError ? 'The reader is busy. Try again in a minute'
        : 'Could not read these plans'
    return json(200, { ok: false, reason })
  }
})

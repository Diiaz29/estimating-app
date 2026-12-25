import Loading from '../components/Loading'
import { errorMessage } from '../lib/loadResults'
import { checkedWrite } from '../lib/saveQueue'
import { useAutosave } from '../lib/useAutosave'
import { savesSettled } from '../lib/autosave'
import LoadError from '../components/LoadError'
import { validateSettingDraft } from '../lib/settingValidation'
import Overhead from './Overhead'
import CompanyHolidays from '../components/CompanyHolidays'
import HourlyCostRates from '../components/HourlyCostRates'
import { writeHourlyCostRates } from '../lib/hourlyCostRates'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Setting } from '../lib/types'
import { settingFromDisplay, settingSuffix, settingToDisplay } from '../lib/format'
import { LOGO_URL } from '../lib/branding'

const GROUP_ORDER = ['Markups', 'Labor', 'Delivery', 'Travel', 'Added costs', 'Company', 'Tax', 'App']

/** Upload card for a fixed-path image in the public branding bucket (logo, signature). */
function ImageCard({
  path, url, title, help, noun, accept = 'image/png,image/jpeg,image/svg+xml,image/webp',
}: { path: string; url: string; title: string; help: string; noun: string; accept?: string }) {
  const [version, setVersion] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [hasLogo, setHasLogo] = useState(true) // assume yes; img onError flips it
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    setUploading(true)
    setError(null)
    const { error } = await supabase!.storage.from('branding').upload(path, file, {
      upsert: true,
      contentType: file.type,
      cacheControl: '60',
    })
    if (error) setError(error.message)
    else {
      setHasLogo(true)
      setVersion((v) => v + 1)
    }
    setUploading(false)
  }

  return (
    <div className="rounded-lg border-2 border-slate-800 bg-white p-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-16 w-40 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
          {hasLogo ? (
            <img
              src={`${url}?v=${version}`}
              alt={title}
              className="max-h-full max-w-full object-contain"
              onError={() => setHasLogo(false)}
            />
          ) : (
            <span className="text-xs text-slate-400">no {noun} yet</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{title}</div>
          <div className="mt-0.5 text-sm text-slate-500">{help}</div>
          {error && <div className="mt-1 text-sm text-red-600">{error}</div>}
        </div>
        <label className={`cursor-pointer rounded-md px-3 py-2 text-sm font-semibold text-white ${uploading ? 'bg-slate-400' : 'bg-slate-900 hover:bg-slate-700'}`}>
          {uploading ? 'Uploading…' : hasLogo ? `Replace ${noun}` : `+ Upload ${noun}`}
          <input
            type="file"
            accept={accept}
            className="file-upload-input"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void upload(f)
              e.target.value = ''
            }}
          />
        </label>
      </div>
    </div>
  )
}

interface TextSetting {
  key: string
  label: string
  value: string
  sort_order: number
  group_name: string
}

function TextRowsCard({ group, intro, multiline }: { group: string; intro: string; multiline: boolean }) {
  const [rows, setRows] = useState<TextSetting[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const { saver } = useAutosave(`text:${group}`, {
    label: group === 'Terms' ? 'Terms' : 'Company details',
    delay: 800,
    write: async fields => {
      for (const [key, value] of Object.entries(fields)) {
        await checkedWrite(supabase!.from('text_settings').update({ value }).eq('key', key).select('key').single())
      }
    },
    onDiscard: () => setReload(n => n + 1),
  })

  useEffect(() => {
    setError(null)
    void savesSettled().then(() => supabase!
      .from('text_settings')
      .select('*')
      .eq('group_name', group)
      .order('sort_order')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else {
          const r = data as TextSetting[]
          setRows(r)
          setDrafts({ ...Object.fromEntries(r.map((t) => [t.key, t.value])), ...saver.drafts() as Record<string, string> })
        }
      }))
  }, [group, reload, saver])

  if (error && !rows) return <LoadError error={error} retry={() => setReload(n => n + 1)} subject="text settings" />
  if (!rows) return <Loading />

  function change(key: string, value: string) {
    setDrafts(d => ({ ...d, [key]: value }))
    saver.edit({ [key]: value })
  }

  return (
    <div className="construction-settings-text-panel space-y-4" onBlur={() => saver.leave()}>
      <p className="text-sm text-slate-500">{intro}</p>
      {rows.map((t) => (
        <label key={t.key} className="block">
          <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">{t.label}</span>
          {multiline ? (
            <textarea
              rows={Math.max(6, drafts[t.key]?.split('\n').length ?? 6)}
              value={drafts[t.key] ?? ''}
              onChange={(e) => change(t.key, e.target.value)}
              className="input"
            />
          ) : (
            <input
              value={drafts[t.key] ?? ''}
              onChange={(e) => change(t.key, e.target.value)}
              className="input"
            />
          )}
        </label>
      ))}
    </div>
  )
}

export default function Settings() {
  const { isAdmin } = useAuth()
  const [settings, setSettings] = useState<Setting[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [search] = useSearchParams()
  // The calendar links straight to its holidays.
  const [active, setActive] = useState(() => search.get('section') === 'holidays' ? 'Holidays' : 'Markups')
  const [error, setError] = useState<string | null>(null)
  // The value each rate had when this page opened, so a slip can be put back.
  const [before, setBefore] = useState<Record<string, number>>({})
  const { saver, invalid } = useAutosave('settings', {
    label: 'Settings',
    // These steer every price, so a half-typed number is never used.
    delay: null,
    check: (key, value) => validateSettingDraft(String(value), key),
    write: async fields => {
      for (const [key, draft] of Object.entries(fields)) {
        const setting = settings?.find(s => s.key === key)
        if (!setting) throw new Error('Settings have not loaded yet.')
        // Putting back the number shown restores the exact rate, not its rounded display.
        const value = Number(draft) === settingToDisplay(before[key], setting.format) ? before[key] : settingFromDisplay(Number(draft), setting.format)
        await checkedWrite(supabase!.from('settings').update({ value }).eq('key', key).select('key').single())
        setSettings(previous => previous && previous.map(row => row.key === key ? { ...row, value } : row))
      }
    },
    onDiscard: () => void load(),
  })

  async function load() {
    setError(null)
    try {
      await savesSettled()
      const { data, error } = await supabase!.from('settings').select('*').order('sort_order')
      if (error) setError(error.message)
      else {
        const rows = data as Setting[]
        setSettings(rows)
        setBefore(previous => Object.keys(previous).length ? previous : Object.fromEntries(rows.map(s => [s.key, Number(s.value)])))
        setDrafts({ ...Object.fromEntries(rows.map((s) => [s.key, String(settingToDisplay(Number(s.value), s.format))])), ...saver.drafts() as Record<string, string> })
      }
    } catch (e) { setError(errorMessage(e)) }
  }

  useEffect(() => {
    void load()
  }, [])

  const grouped = useMemo(() => {
    const map = new Map<string, Setting[]>()
    map.set('Company', []) // Branding remains available without the legacy percentage.
    for (const s of settings ?? []) {
      if (s.group_name === 'Overhead' || s.key === 'overhead_pct' || s.key === 'cost_shop_rate') continue
      if (!map.has(s.group_name)) map.set(s.group_name, [])
      map.get(s.group_name)!.push(s)
    }
    return [...map.entries()].sort(
      (a, b) => (GROUP_ORDER.indexOf(a[0]) + 100) % 108 - (GROUP_ORDER.indexOf(b[0]) + 100) % 108,
    )
  }, [settings])

  if (!isAdmin) {
    return (
      <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        Admins only. These numbers steer every price in the shop — ask Brandon.
      </p>
    )
  }
  if (error && !settings) return <LoadError error={error} retry={() => void load()} subject="settings" />
  if (!settings) return <Loading />

  function change(key: string, value: string) {
    setDrafts(d => ({ ...d, [key]: value }))
    saver.edit({ [key]: value })
  }

  const activeItems = grouped.find(([g]) => g === active)?.[1] ?? grouped[0]?.[1] ?? []
  const problemGroups = new Set(settings.filter(s => invalid[s.key]).map(s => s.group_name))

  return (
    <div className="zaid-page zaid-settings space-y-5">
      <div className="flex items-center gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Every rate, markup, and threshold the pricing engine uses. Nothing is hardcoded — change
            it here, and every future estimate follows. Changes save when you leave a box.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-5 sm:flex-row">
        {/* Category sidebar (horizontal chips on phones) */}
        <nav className="shrink-0 sm:w-44">
          <div className="flex gap-1 overflow-x-auto sm:flex-col">
            {[...grouped.map(([g]) => g), 'Terms', 'Overhead', 'Holidays'].map((group) => (
              <button
                key={group}
                aria-pressed={active === group}
                onClick={() => setActive(group)}
                className={`flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-left text-sm font-medium ${
                  active === group
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200'
                }`}
              >
                {group}
                {problemGroups.has(group) && (
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Needs a valid number" />
                )}
              </button>
            ))}
          </div>
        </nav>

        {/* Selected category */}
        <div className="min-w-0 max-w-2xl flex-1 space-y-5">
          <div className={active === 'Labor' ? '' : 'hidden'}><HourlyCostRates
            settings={Object.fromEntries(settings.map(row => [row.key, Number(row.value)]))}
            onSave={async (labor, overhead) => {
              const { combined, share } = await writeHourlyCostRates(supabase!, labor, overhead)
              setSettings(previous => previous && previous.map(row => row.key === 'cost_shop_rate' ? { ...row, value: combined } : row.key === 'cost_labor_share' ? { ...row, value: share } : row))
            }} /></div>
          {active === 'Overhead' && <Overhead embedded onRateApplied={(rate, share) => {
            setSettings((previous) => previous!.map((setting) => setting.key === 'cost_shop_rate' ? { ...setting, value: rate } : setting.key === 'cost_labor_share' ? { ...setting, value: share } : setting))
          }} />}
          {active === 'Holidays' && <CompanyHolidays />}
          {active === 'Company' && (
            <>
              <ImageCard
                path="logo"
                url={LOGO_URL}
                title="Company logo"
                help="Shows top-left on the proposal and work authorization. PNG with a clear background works best."
                noun="logo"
              />
              <TextRowsCard
                group="Company"
                intro="Shows on the proposal, work authorization, and app header. Everything customer-facing pulls from here."
                multiline={false}
              />
            </>
          )}
          {active === 'Terms' && (
            <TextRowsCard
              group="Terms"
              intro="This wording prints on the proposal cover and the Work Authorization Agreement. One bullet per line. Have a lawyer look these over — the app just prints what you write."
              multiline={true}
            />
          )}
          <div className={`overflow-hidden rounded-lg border-2 border-slate-800 bg-white ${active === 'Terms' || active === 'Overhead' || active === 'Holidays' || activeItems.length === 0 ? 'hidden' : ''}`}>
            {activeItems.map((s, i) => {
              const suffix = settingSuffix(s.format)
              const was = before[s.key]
              const changed = was !== undefined && Number(s.value) !== was
              const wasShown = String(settingToDisplay(was ?? 0, s.format))
              return (
                <div
                  key={s.key}
                  className={`flex items-center gap-3 px-4 py-2.5 ${i > 0 ? 'border-t border-slate-100' : ''}`}
                >
                  <div className="min-w-0 flex-1 text-sm">
                    <label htmlFor={`setting-${s.key}`}>{s.label}</label>
                    {invalid[s.key] ? <p role="alert" className="detail-field-error">{invalid[s.key]}</p>
                      : changed && <p className="text-xs text-slate-500">
                        Was {suffix === '$' ? '$' : ''}{wasShown}{suffix === '$' ? '' : ` ${suffix}`}.{' '}
                        <button type="button" className="underline underline-offset-2" aria-label={`Undo the change to ${s.label}`}
                          onClick={() => { change(s.key, wasShown); void saver.flush() }}>Undo</button>
                      </p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="w-2 shrink-0 text-xs text-slate-400">{suffix === '$' ? '$' : ''}</span>
                    <input
                      id={`setting-${s.key}`}
                      aria-label={s.label}
                      aria-invalid={!!invalid[s.key]}
                      min="0"
                      type="number"
                      step="any"
                      value={drafts[s.key] ?? ''}
                      onChange={(e) => change(s.key, e.target.value)}
                      onBlur={() => saver.leave()}
                      onKeyDown={e => { if (e.key === 'Enter') void saver.flush() }}
                      className={`w-28 rounded-md border px-2 py-1.5 text-right text-sm tabular-nums focus:border-slate-800 ${
                        invalid[s.key] ? 'border-red-700' : 'border-slate-300'
                      }`}
                    />
                    <span className="w-9 shrink-0 text-xs text-slate-400">{suffix === '$' ? '' : suffix}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

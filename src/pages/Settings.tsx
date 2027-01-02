import Loading from '../components/Loading'
import { errorMessage } from '../lib/loadResults'
import { checkedWrite } from '../lib/saveQueue'
import { useAutosave } from '../lib/useAutosave'
import { savesSettled } from '../lib/autosave'
import Panel from '../components/Panel'
import LoadError from '../components/LoadError'
import { validateSettingDraft } from '../lib/settingValidation'
import Overhead from './Overhead'
import CompanyHolidays from '../components/CompanyHolidays'
import HourlyCostRates from '../components/HourlyCostRates'
import { writeHourlyCostRates } from '../lib/hourlyCostRates'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Setting } from '../lib/types'
import { settingFromDisplay, settingSuffix, settingToDisplay } from '../lib/format'
import { LOGO_URL } from '../lib/branding'

const GROUP_ORDER = ['Markups', 'Labor', 'Delivery', 'Travel', 'Added costs', 'Company', 'Tax', 'App']

const SECTIONS = ['Rates', 'Company', 'Terms', 'Overhead', 'Holidays'] as const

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
    <Panel title={title}>
      <div className="team-sign">
        <div className="team-signature-preview flex items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
          {hasLogo ? <img src={`${url}?v=${version}`} alt={title} className="max-h-full max-w-full object-contain" onError={() => setHasLogo(false)} />
            : <span className="text-xs text-slate-400">No {noun} yet</span>}
        </div>
        <p className="panel-text">{help}</p>
        {error && <p role="alert" className="detail-field-error">{error}</p>}
        <div className="panel-buttons"><label className="index-secondary file-button" aria-disabled={uploading}>
          {uploading ? 'Uploading…' : hasLogo ? `Replace ${noun}` : `Upload ${noun}`}
          <input type="file" accept={accept} className="file-upload-input" disabled={uploading} onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void upload(f)
            e.target.value = ''
          }} />
        </label></div>
      </div>
    </Panel>
  )
}

interface TextSetting {
  key: string
  label: string
  value: string
  sort_order: number
  group_name: string
}

function TextRowsCard({ group, title, intro, multiline }: { group: string; title: string; intro: string; multiline: boolean }) {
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
    <div onBlur={() => saver.leave()}><Panel title={title}>
      <p className="panel-text">{intro}</p>
      <div className="panel-fields">
      {rows.map((t) => (
        <label key={t.key} className={multiline ? 'is-wide' : undefined}>{t.label}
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
    </Panel></div>
  )
}

export default function Settings() {
  const { isAdmin } = useAuth()
  const [settings, setSettings] = useState<Setting[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [search] = useSearchParams()
  // The calendar links straight to its holidays.
  const [active, setActive] = useState(() => search.get('section') === 'holidays' ? 'Holidays' : 'Rates')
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
      const { data, error } = await supabase!.from('settings').select('*').order('sort_order').order('key')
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

  const rateGroups = grouped.filter(([group, items]) => items.length > 0 || group === 'Labor')
  const hasProblem = settings.some(s => invalid[s.key])
  const row = (s: Setting) => {
    const suffix = settingSuffix(s.format)
    const was = before[s.key]
    const changed = was !== undefined && Number(s.value) !== was
    const wasShown = String(settingToDisplay(was ?? 0, s.format))
    return <div key={s.key} className="settings-row">
      <div>
        <label htmlFor={`setting-${s.key}`}>{s.label}</label>
        {invalid[s.key] ? <p role="alert" className="detail-field-error">{invalid[s.key]}</p>
          : changed && <p>Was {suffix === '$' ? '$' : ''}{wasShown}{suffix === '$' ? '' : ` ${suffix}`}.{' '}
            <button type="button" className="underline underline-offset-2" aria-label={`Undo the change to ${s.label}`}
              onClick={() => { change(s.key, wasShown); void saver.flush() }}>Undo</button></p>}
      </div>
      <div className="settings-amount">
        {suffix === '$' && <span>$</span>}
        <input id={`setting-${s.key}`} aria-label={s.label} aria-invalid={!!invalid[s.key]} min="0" type="number" step="any" value={drafts[s.key] ?? ''}
          onChange={(e) => change(s.key, e.target.value)} onBlur={() => saver.leave()} onKeyDown={e => { if (e.key === 'Enter') void saver.flush() }} />
        <span>{suffix === '$' ? '' : suffix}</span>
      </div>
    </div>
  }

  return (
    <div className="zaid-page zaid-settings space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="panel-text">Every rate and rule behind your prices. Changes save when you leave a box, and new estimates use them right away.</p>
      </div>

      <div className="settings-layout">
        <nav aria-label="Settings">
          {SECTIONS.map(section => <button key={section} type="button" aria-pressed={active === section} onClick={() => setActive(section)}>
            {section === 'Rates' ? 'Prices and rates' : section === 'Overhead' ? 'Labor and overhead' : section}
            {section === 'Rates' && hasProblem && <span className="settings-problem" role="img" aria-label="Needs a valid number" />}
          </button>)}
        </nav>
        <div>
          {/* Kept in the page while another section is open, so a half-typed rate isn't lost. */}
          <div className="settings-cards" hidden={active !== 'Rates'}>
            {rateGroups.map(([group, items]) => <Fragment key={group}>
              {items.length > 0 && <Panel title={group}>{items.map(row)}</Panel>}
              {group === 'Labor' && <HourlyCostRates
                settings={Object.fromEntries(settings.map(row => [row.key, Number(row.value)]))}
                onSave={async (labor, overhead) => {
                  const { combined, share } = await writeHourlyCostRates(supabase!, labor, overhead)
                  setSettings(previous => previous && previous.map(row => row.key === 'cost_shop_rate' ? { ...row, value: combined } : row.key === 'cost_labor_share' ? { ...row, value: share } : row))
                }} />}
            </Fragment>)}
          </div>
          {active === 'Overhead' && <Overhead embedded onRateApplied={(rate, share) => {
            setSettings((previous) => previous!.map((setting) => setting.key === 'cost_shop_rate' ? { ...setting, value: rate } : setting.key === 'cost_labor_share' ? { ...setting, value: share } : setting))
          }} />}
          {active === 'Holidays' && <CompanyHolidays />}
          {active === 'Company' && <div className="split">
            <TextRowsCard group="Company" title="Company details" intro="Shows on the proposal, the work authorization and the top of the app." multiline={false} />
            <ImageCard path="logo" url={LOGO_URL} title="Company logo" help="Shows at the top left of the proposal and work authorization. A PNG with a clear background works best." noun="logo" />
          </div>}
          {active === 'Terms' && <TextRowsCard group="Terms" title="Terms" multiline={true}
            intro="Prints on the proposal cover and the Work Authorization Agreement, one bullet per line. Have a lawyer look these over, because the app prints exactly what you write." />}
        </div>
      </div>
    </div>
  )
}

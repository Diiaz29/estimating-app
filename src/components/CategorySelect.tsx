import type { ComponentProps } from 'react'
import { categoryGroups, type BookCategory } from '../lib/bookCategories'

/** Every category by its QuickBooks name. `old` is what a receipt from before these names was filed under. */
export default function CategorySelect({ categories, value, old, onPick, ...rest }: {
  categories: BookCategory[]; value: string; old?: string; onPick: (name: string) => void
} & Omit<ComponentProps<'select'>, 'value' | 'onChange'>) {
  return <select className="input" {...rest} value={value} onChange={e => e.target.value && onPick(e.target.value)}>
    {!value && <option value="">{old ? `${old} (old name)` : 'Choose a category'}</option>}
    {value && !categories.some(c => c.name === value) && <option value={value}>{value}</option>}
    {categoryGroups(categories).map(g => <optgroup key={g.label} label={g.label}>{g.names.map(name => <option key={name} value={name}>{name}</option>)}</optgroup>)}
  </select>
}

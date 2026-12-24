type Category = { name: string; count: number; number?: string }

export default function LibraryCategories({ categories, selected, onSelect }: {
  categories: Category[]
  selected: string | null
  onSelect: (category: string | null) => void
}) {
  const label = ({ name, number }: Category) =>
    (number ? number + ' · ' : '') + name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()
  const total = categories.reduce((sum, category) => sum + category.count, 0)
  return (<>
    <label className="library-category-select">Category
      <select value={selected ?? ''} onChange={event => onSelect(event.target.value || null)}>
        <option value="">All categories ({total})</option>
        {categories.map(category => <option key={category.name} value={category.name}>{label(category)} ({category.count})</option>)}
      </select>
    </label>
    <nav className="library-category-nav" aria-label="Library categories">
      <h2>Categories</h2>
      <button type="button" aria-pressed={selected === null} onClick={() => onSelect(null)}>
        All categories<span>{total}</span>
      </button>
      {categories.map(category => (
        <button key={category.name} type="button" aria-pressed={selected === category.name} onClick={() => onSelect(category.name)}>
          {label(category)}
          <span>{category.count}</span>
        </button>
      ))}
    </nav>
  </>)
}

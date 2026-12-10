import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { Select } from 'radix-ui'

export function CatalogSelect<Value extends string>({ label, value, options, onChange }: {
  label: string
  value: Value
  options: { value: Value; label: string }[]
  onChange: (value: Value) => void
}) {
  return <Select.Root value={value} onValueChange={(next) => {
    const option = options.find((entry) => entry.value === next)
    if (option) onChange(option.value)
  }}>
    <Select.Trigger className="catalog-filter" aria-label={label}>
      <Select.Value />
      <Select.Icon asChild><ChevronDown size={16} aria-hidden="true" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Content className="filter-menu" position="popper" align="start" sideOffset={8} collisionPadding={12}>
        <Select.ScrollUpButton className="filter-scroll"><ChevronUp size={16} aria-hidden="true" /></Select.ScrollUpButton>
        <Select.Viewport className="filter-options">
          {options.map((option) =>
            <Select.Item className="filter-option" key={option.value} value={option.value}>
              <Select.ItemText>{option.label}</Select.ItemText>
              <Select.ItemIndicator><Check size={16} aria-hidden="true" /></Select.ItemIndicator>
            </Select.Item>
          )}
        </Select.Viewport>
        <Select.ScrollDownButton className="filter-scroll"><ChevronDown size={16} aria-hidden="true" /></Select.ScrollDownButton>
      </Select.Content>
    </Select.Portal>
  </Select.Root>
}

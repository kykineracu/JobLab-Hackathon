import { useRef } from 'react'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { Select } from 'radix-ui'

export function CatalogSelect<Value extends string>({ label, value, options, onChange, openBelow = false }: {
  label: string
  value: Value
  options: { value: Value; label: string }[]
  onChange: (value: Value) => void
  openBelow?: boolean
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const optionKey = (id: string) => 'option:' + id

  function prepareMenu(open: boolean) {
    const button = trigger.current
    if (open && openBelow && button && window.innerHeight - button.getBoundingClientRect().bottom < Math.min(160, options.length * 44 + 24)) {
      button.scrollIntoView({ block: 'center', behavior: 'instant' })
    }
  }

  return <Select.Root value={optionKey(value)} onOpenChange={prepareMenu} onValueChange={(next) => {
    const option = options.find((entry) => optionKey(entry.value) === next)
    if (option) onChange(option.value)
  }}>
    <Select.Trigger ref={trigger} className="catalog-filter" aria-label={label}>
      <Select.Value />
      <Select.Icon asChild><ChevronDown size={16} aria-hidden="true" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Content className="filter-menu" position="popper" side="bottom" align="start" sideOffset={8}
        collisionPadding={12} avoidCollisions={!openBelow}>
        <Select.ScrollUpButton className="filter-scroll"><ChevronUp size={16} aria-hidden="true" /></Select.ScrollUpButton>
        <Select.Viewport className="filter-options">
          {options.map((option) =>
            <Select.Item className="filter-option" key={option.value} value={optionKey(option.value)}>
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

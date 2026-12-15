import { kuinetic } from '../src/index.ts'
import { registerAdvanced } from '../src/advanced/index.ts'

let active

function replay(row) {
  active?.animator.destroy()
  active?.preview.replaceChildren()

  const preview = row.querySelector('[data-preview]')
  const template = document.createElement('template')
  template.innerHTML = row.querySelector('textarea').value
  preview.append(template.content)
  row.scrollIntoView({ block: 'nearest' })

  const animator = kuinetic({ root: preview, observe: true, reporter: {
    warn(message) {
      const warning = document.createElement('p')
      warning.className = 'warning'
      warning.textContent = message
      preview.append(warning)
    },
  } })
  registerAdvanced(animator)
  animator.start()
  active = { animator, preview }
  // A manual trigger still needs the library's explicit replay after a fresh mount.
  for (const target of preview.querySelectorAll('[data-qa-manual]')) animator.replay(target)
}

document.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest('button')
  if (!button) return
  if (button.hasAttribute('data-replay')) replay(button.closest('[data-probe]'))
  if (button.hasAttribute('data-qa-toggle')) button.nextElementSibling.toggleAttribute('data-open')
  if (button.hasAttribute('data-qa-reorder')) {
    const items = button.nextElementSibling
    items.append(items.firstElementChild)
  }
})

document.addEventListener('submit', (event) => {
  if (active?.preview.contains(event.target)) event.preventDefault()
})

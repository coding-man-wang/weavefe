// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { createApp, nextTick } from 'vue'
import App from './App.vue'

function mount() {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(App)
  app.mount(root)
  return {root,dispose:()=>{app.unmount(); root.remove()}}
}
function input(root: HTMLElement, selector: string, value: string) {
  const element = root.querySelector<HTMLInputElement>(selector)!
  element.value = value
  element.dispatchEvent(new Event('input', {bubbles:true}))
}
it('工作台发现组件、编辑属性、监听实际交互并重置', async () => {
  const {root,dispose}=mount()
  try {
    expect(root.querySelector('h1')?.textContent).toBe('PageHeader')
    input(root,'#search','filter-bar')
    await nextTick()
    expect(root.querySelector('h1')?.textContent).toBe('FilterBar')
    input(root,'#prop-query','ABC')
    await nextTick()
    expect(root.querySelector<HTMLInputElement>('.preview-canvas input')?.value).toBe('ABC')
    input(root,'.preview-canvas input','客户')
    await nextTick()
    expect(root.querySelector<HTMLInputElement>('#prop-query')?.value).toBe('客户')
    expect(root.querySelector('.event-area')?.textContent).toContain('update:query')
    root.querySelector<HTMLButtonElement>('.preview-canvas button')!.click()
    await nextTick()
    expect(root.querySelector<HTMLInputElement>('#prop-query')?.value).toBe('')
    expect(root.querySelector('.event-area')?.textContent).toContain('reset')
    input(root,'#search','not-found')
    await nextTick()
    expect(root.textContent).toContain('没有匹配组件')
  } finally {dispose()}
})
it('组合示例复用共享组件并响应真实筛选输入', async () => {
  const {root,dispose}=mount()
  try {
    const button=[...root.querySelectorAll('button')].find(b=>b.textContent?.trim()==='组合示例')!
    button.click()
    await nextTick()
    expect(root.querySelectorAll('.demo-panel tbody tr')).toHaveLength(3)
    input(root,'.demo-panel input','未匹配')
    await nextTick()
    expect(root.querySelector('.demo-panel')?.textContent).toContain('未找到订单')
    root.querySelector<HTMLButtonElement>('.demo-panel .wf-reset')!.click()
    await nextTick()
    expect(root.querySelectorAll('.demo-panel tbody tr')).toHaveLength(3)
  } finally {dispose()}
})

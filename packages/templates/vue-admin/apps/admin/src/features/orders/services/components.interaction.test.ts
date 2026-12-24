// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { createApp, h } from 'vue'
import { FilterBar } from '@__PROJECT_NAME__/ui'

it('复合筛选组件真实触发查询、筛选和重置事件', () => {
  const events: unknown[][] = []
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({render:()=>h(FilterBar,{
    query:'',selected:'',options:['已完成'],
    'onUpdate:query': (value:string)=>events.push(['query',value]),
    'onUpdate:selected': (value:string)=>events.push(['selected',value]),
    onReset:()=>events.push(['reset']),
  })})
  try {
    app.mount(root)
    const input = root.querySelector('input')!
    const select = root.querySelector('select')!
    const button = root.querySelector('button')!
    input.value = '客户'
    input.dispatchEvent(new Event('input', {bubbles:true}))
    select.value = '已完成'
    select.dispatchEvent(new Event('change', {bubbles:true}))
    button.click()
    expect(events).toEqual([['query','客户'],['selected','已完成'],['query',''],['selected',''],['reset']])
  } finally {app.unmount();root.remove()}
})

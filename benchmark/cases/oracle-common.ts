// @vitest-environment happy-dom
import { it, expect } from 'vitest'
import { createApp, nextTick, type App as VueApp } from 'vue'
import App from './app/App.vue'
import { FilterBar, StatusBadge, EmptyState, MetricCard } from '@weavefe-studio/ui'
import { orders } from './features/orders/services/orders'

type UI={root:HTMLElement;app:VueApp}
async function withUI(fn:(ui:UI)=>void|Promise<void>){
  const root=document.createElement('div');document.body.append(root)
  const app=createApp(App)
  try { app.mount(root);await nextTick();await fn({root,app}) } finally { app.unmount();root.remove() }
}
function el<T extends Element=HTMLElement>(root:ParentNode,selector:string):T{
  const e=root.querySelector<T>(selector);expect(e,selector).not.toBeNull();return e!
}
function btn(root:ParentNode,label:string):HTMLElement{
  const b=[...root.querySelectorAll<HTMLElement>('button,a,[role=button]')].find(x=>x.textContent?.trim()===label)
  expect(b,'按钮或链接 '+label).toBeTruthy();return b!
}
async function click(e:HTMLElement){e.click();await nextTick()}
function input(root:ParentNode,testid:string,label:string,type='input'):HTMLInputElement|HTMLSelectElement{
  const match=root.querySelector<HTMLInputElement|HTMLSelectElement>('[data-testid="'+testid+'"]')
    ?? [...root.querySelectorAll<HTMLInputElement|HTMLSelectElement>(type)].find(e=>e.getAttribute('aria-label')===label || e.closest('label')?.textContent?.trim().startsWith(label))
  expect(match,'控件 '+label).toBeTruthy();return match!
}
async function setValue(e:HTMLInputElement|HTMLSelectElement,v:string){e.value=v;e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));if(e.tagName!=='SELECT')e.dispatchEvent(new Event('change',{bubbles:true}));await nextTick()}
function testid(root:ParentNode,id:string){return el<HTMLElement>(root,'[data-testid="'+id+'"]')}
function orderIds(root:ParentNode){return [...root.querySelectorAll('tbody tr')].map(e=>e.textContent?.match(/ORD-\d+/)?.[0]).filter(Boolean)}
function customerIds(root:ParentNode){return [...root.querySelectorAll('[data-testid="customer-row"]')].map(e=>e.textContent?.match(/C-\d+/)?.[0]).filter(Boolean)}
async function customerUI(ui:UI){await click(testid(ui.root,'nav-customers'));return testid(ui.root,'customer-page')}
function instances(ui:UI,component:unknown,scope:HTMLElement=ui.root){
  const found:any[]=[];const seen=new Set<any>()
  // 检查挂载后的 Vue 组件身份（不是 import 字符串）；依赖固定 Vue 版本中的内部树，只用于测评。
  function visit(v:any){if(!v||typeof v!=='object'||seen.has(v))return;seen.add(v)
    if(v.component){const c=v.component;const dom=c.subTree?.el;if(c.type===component&&dom instanceof Node&&scope.contains(dom))found.push(c);visit(c.subTree)}
    if(Array.isArray(v.children))v.children.forEach(visit)
    if(v.suspense?.activeBranch)visit(v.suspense.activeBranch)
  }
  visit((ui.app as any)._instance?.subTree);return found
}
function metricValues(section:HTMLElement){
  const text=section.textContent??''
  const values:Record<string,string>={}
  for(const label of ['全部订单','待支付订单','处理中订单']){
    const e=[...section.querySelectorAll<HTMLElement>('*')].find(n=>n.textContent?.trim()===label)
    expect(e,'指标标签 '+label).toBeTruthy()
    const parent=e?.parentElement;expect(parent).toBeTruthy()
    values[label]=parent!.textContent!.replace(label,'').trim().match(/\d+/)?.[0]??''
  }
  expect(text).toContain('全部订单');return values
}

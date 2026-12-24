import { describe, expect, it } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { PageHeader, StatusBadge, MetricCard, FilterBar, EmptyState, componentCatalog } from '@__PROJECT_NAME__/ui'

describe('共享组件真实渲染', () => {
  it('注册清单与真实导入组件可以渲染', async () => {
    const result = await renderToString(createSSRApp({render: () => h('div', [
      h(PageHeader, { title: '订单管理' }),
      h(StatusBadge, { label: '已完成', tone: 'success' }),
      h(MetricCard, { label: '订单总数', value: '6' }),
      h(EmptyState, { title: '无结果' }),
      h(FilterBar, {query:'客户',selected:'处理中',options:['处理中','待支付']}),
    ])}))
    expect(componentCatalog.components).toHaveLength(5)
    for (const text of ['订单管理','已完成','订单总数','无结果','客户','处理中','重置']) expect(result).toContain(text)
  })
  it('可访问的筛选交互入口提供真实表单控件', async () => {
    const result = await renderToString(createSSRApp({render: () => h(FilterBar,{query:'',selected:'',options:['已完成']})}))
    expect(result).toContain('<label')
    expect(result).toContain('<input')
    expect(result).toContain('<select')
    expect(result).toContain('type="button"')
    expect(result).toContain('全部')
  })
})


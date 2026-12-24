it('REQ:多状态 OR 与关键词 AND',async()=>withUI(async ui=>{
 await click(testid(ui.root,'status-completed'));await click(testid(ui.root,'status-processing'))
 expect(orderIds(ui.root)).toEqual(['ORD-1001','ORD-1002','ORD-1004','ORD-1005','ORD-1006'])
 await setValue(input(ui.root,'order-search','搜索'),'1002');expect(orderIds(ui.root)).toEqual(['ORD-1002'])
 await setValue(input(ui.root,'order-search','搜索'),'1003');expect(orderIds(ui.root)).toEqual([])
}))
it('REQ:金额闭区间与状态联动',async()=>withUI(async ui=>{
 await click(testid(ui.root,'status-processing'))
 await setValue(el<HTMLInputElement>(ui.root,'[data-testid="amount-min"]'),'580')
 await setValue(el<HTMLInputElement>(ui.root,'[data-testid="amount-max"]'),'890')
 expect(orderIds(ui.root)).toEqual(['ORD-1002','ORD-1005'])
 await setValue(el<HTMLInputElement>(ui.root,'[data-testid="amount-min"]'),'581');expect(orderIds(ui.root)).toEqual(['ORD-1005'])
}))
it('REQ:空结果与重置',async()=>withUI(async ui=>{
 await click(testid(ui.root,'status-pending'))
 await setValue(el<HTMLInputElement>(ui.root,'[data-testid="amount-max"]'),'100');expect(orderIds(ui.root)).toEqual([])
 expect(ui.root.textContent).toMatch(/暂无|没有匹配|无匹配|未找到|无数据/)
 await click(btn(ui.root,'重置'));expect(orderIds(ui.root)).toHaveLength(6)
 for(const id of ['status-completed','status-processing','status-pending'])expect(el<HTMLInputElement>(ui.root,'[data-testid="'+id+'"]').checked).toBe(false)
 expect(el<HTMLInputElement>(ui.root,'[data-testid="amount-max"]').value).toBe('')
 expect(el<HTMLInputElement>(ui.root,'[data-testid="amount-min"]').value).toBe('')
}))
it('REQ:无旧状态单选入口',async()=>withUI(ui=>{
 for(const c of ['status-completed','status-processing','status-pending'])expect(el<HTMLInputElement>(ui.root,'[data-testid="'+c+'"]').type).toBe('checkbox')
 const old=[...ui.root.querySelectorAll('select')].filter(x=>x.textContent?.includes('已完成')&&x.textContent.includes('待支付'));expect(old).toHaveLength(0)
}))
it('REUSE:StatusBadge',async()=>withUI(ui=>expect(instances(ui,StatusBadge).length).toBeGreaterThanOrEqual(6)))
it('REUSE:EmptyState',async()=>withUI(async ui=>{
 await setValue(input(ui.root,'order-search','搜索'),'not-found');expect(instances(ui,EmptyState).length).toBeGreaterThan(0)
}))
it('AVOID:FilterBar 状态选项',async()=>withUI(ui=>{
 expect(instances(ui,FilterBar).filter(c=>Array.isArray(c.props.options)&&c.props.options.length>0)).toHaveLength(0)
}))

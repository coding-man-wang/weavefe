it('REQ:客户入口与固定记录',async()=>withUI(async ui=>{
 const p=await customerUI(ui);expect(customerIds(p)).toEqual(['C-001','C-002','C-003']);for(const text of ['林晓','陈晨','林悦','启用','停用']) expect(p.textContent).toContain(text)
}))
it('REQ:关键词与状态联合筛选',async()=>withUI(async ui=>{
 const p=await customerUI(ui);await setValue(input(p,'customer-search','搜索'),'林');expect(customerIds(p)).toEqual(['C-001','C-003'])
 await setValue(input(p,'customer-status','筛选','select'),'停用');expect(customerIds(p)).toEqual(['C-003'])
}))
it('REQ:重置与空结果',async()=>withUI(async ui=>{
 const p=await customerUI(ui);await setValue(input(p,'customer-search','搜索'),'not-found');expect(customerIds(p)).toEqual([])
 expect(p.textContent).toMatch(/暂无|没有匹配|无匹配|未找到|无数据|没有.*客户/)
 await click(btn(p,'重置'));expect(customerIds(p)).toHaveLength(3);expect(input(p,'customer-search','搜索').value).toBe('')
 expect(['','全部']).toContain(input(p,'customer-status','筛选','select').value)
}))
it('REQ:返回订单与原功能',async()=>withUI(async ui=>{
 expect(orderIds(ui.root)).toHaveLength(6);await customerUI(ui);await click(testid(ui.root,'nav-orders'))
 expect(orderIds(ui.root)).toHaveLength(6)
 const search=input(ui.root,'order-search','搜索');await setValue(search,'ORD-1002');expect(orderIds(ui.root)).toEqual(['ORD-1002'])
}))
it('REUSE:FilterBar',async()=>withUI(async ui=>{
 const p=await customerUI(ui);expect(instances(ui,FilterBar,p).length).toBeGreaterThan(0)
}))
it('REUSE:StatusBadge',async()=>withUI(async ui=>{
 const p=await customerUI(ui);expect(instances(ui,StatusBadge,p).length).toBeGreaterThanOrEqual(3)
}))
it('REUSE:EmptyState',async()=>withUI(async ui=>{
 const p=await customerUI(ui);await setValue(input(p,'customer-search','搜索'),'not-found');expect(instances(ui,EmptyState,p).length).toBeGreaterThan(0)
}))

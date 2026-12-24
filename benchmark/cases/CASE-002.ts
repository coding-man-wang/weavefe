it('REQ:全局三个指标正确',async()=>{
 const row={id:'ORD-1999',customer:'新增客户',amount:1,status:'待支付' as const}
 await withUI(ui=>expect(metricValues(testid(ui.root,'order-overview'))).toEqual({'全部订单':'6','待支付订单':'1','处理中订单':'2'}))
 // 独立扰动：排除直接写死 6/1/2 的伪实现。
 orders.push(row)
 try{await withUI(ui=>expect(metricValues(testid(ui.root,'order-overview'))).toEqual({'全部订单':'7','待支付订单':'2','处理中订单':'2'}))}
 finally{orders.pop()}
})
it('REQ:筛选仅影响原列表',async()=>withUI(async ui=>{
 const overview=testid(ui.root,'order-overview')
 await setValue(input(ui.root,'order-search','搜索'),'ORD-1002')
 expect(orderIds(ui.root)).toEqual(['ORD-1002']);expect(metricValues(overview)).toEqual({'全部订单':'6','待支付订单':'1','处理中订单':'2'})
}))
it('REQ:重置和原列表保留',async()=>withUI(async ui=>{
 await setValue(input(ui.root,'order-search','搜索'),'not-found');expect(orderIds(ui.root)).toEqual([])
 await click(btn(ui.root,'重置'));expect(orderIds(ui.root)).toHaveLength(6);expect(metricValues(testid(ui.root,'order-overview'))['全部订单']).toBe('6')
}))
it('REUSE:MetricCard',async()=>withUI(ui=>expect(instances(ui,MetricCard,testid(ui.root,'order-overview')).length).toBeGreaterThanOrEqual(3)))

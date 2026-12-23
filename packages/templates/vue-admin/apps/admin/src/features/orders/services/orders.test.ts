import { describe, expect, it } from 'vitest'
import { filterOrders, orders } from './orders'

describe('订单筛选', () => {
  it('按状态筛选', () => expect(filterOrders(orders, '', '已完成')).toHaveLength(3))

  it('按订单编号和状态联合筛选', () =>
    expect(filterOrders(orders, 'ord-1002', '处理中').map((o) => o.id)).toEqual(['ORD-1002']))

  it('无匹配订单时返回空列表', () => expect(filterOrders(orders, 'missing', '全部')).toEqual([]))
})

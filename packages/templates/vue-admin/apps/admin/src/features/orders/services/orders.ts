import type { Order, OrderStatus } from '../types'

export const orders: Order[] = [
  { id: 'ORD-1001', customer: '林晓', amount: 1299, status: '已完成' },
  { id: 'ORD-1002', customer: '陈晨', amount: 580, status: '处理中' },
  { id: 'ORD-1003', customer: '王宁', amount: 2460, status: '待支付' },
  { id: 'ORD-1004', customer: '周悦', amount: 319, status: '已完成' },
  { id: 'ORD-1005', customer: '许凯', amount: 890, status: '处理中' },
  { id: 'ORD-1006', customer: '赵颖', amount: 1560, status: '已完成' },
]

export function filterOrders(
  rows: Order[],
  keyword: string,
  status: OrderStatus | '全部',
): Order[] {
  const q = keyword.trim().toLowerCase()
  return rows.filter(
    (row) =>
      (status === '全部' || row.status === status) &&
      (!q || row.id.toLowerCase().includes(q) || row.customer.includes(q)),
  )
}

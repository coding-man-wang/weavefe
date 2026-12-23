export type OrderStatus = '已完成' | '处理中' | '待支付'

export interface Order {
  id: string
  customer: string
  amount: number
  status: OrderStatus
}

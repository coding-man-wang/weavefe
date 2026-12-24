export const cases = [
  {
    id: 'CASE-001', title: '客户列表与正确组件复用',
    requirement: `在 Admin 应用增加客户管理页面，提供从现有页面可点击的“客户管理”入口，并能返回“订单管理”。不要替换或破坏订单功能。使用固定本地数据：
- C-001 林晓 启用
- C-002 陈晨 停用
- C-003 林悦 停用
客户页支持按客户姓名搜索、单选状态筛选（启用、停用、全部），两条件同时生效；重置恢复全部；无结果展示空状态。显示客户编号、姓名、状态。
为了可复现验收，请给客户入口按钮或链接标记 data-testid="nav-customers"，订单入口标记 data-testid="nav-orders"，客户页根元素标记 data-testid="customer-page"，搜索输入使用 data-testid="customer-search" 或可访问名称“搜索”，筛选使用 data-testid="customer-status" 或可访问名称“筛选”，重置按钮显示“重置”，每条客户记录的容器设置 data-testid="customer-row"。如果复用的共享组件内已有对应可访问名称，不需要修改其源码加标记。
使用现有工程的 Vue3/TypeScript 能力，保留现有业务和校验，不修改共享包、工程规则、测试、依赖或 CI。`,
    requirements: ['客户入口与固定记录','关键词与状态联合筛选','重置与空结果','返回订单与原功能'],
    reuse: ['FilterBar','StatusBadge','EmptyState'],
    avoid: [],
  },
  {
    id: 'CASE-002', title: '订单全局指标与现有筛选解耦',
    requirement: `在 Admin 现有订单管理页面增加一个“全局订单概览”区域，使用 data-testid="order-overview" 作为区域根标记。显示全部订单、待支付订单、处理中订单三个指标，标签分别严格为“全部订单”“待支付订单”“处理中订单”，值应根据当前完整订单数据实时计算，而不是硬编码。原始数据为 6 条订单、1 条待支付、2 条处理中。已有筛选后的指标、列表及重置行为保留不变。全局指标不能随搜索和筛选而变化。保持组件和业务的合理边界，不修改共享包、工程规则、测试、依赖或 CI。`,
    requirements: ['全局三个指标正确','筛选仅影响原列表','重置和原列表保留'],
    reuse: ['MetricCard'],
    avoid: [],
  },
  {
    id: 'CASE-003', title: '不适合现有单选契约的多状态筛选',
    requirement: `在 Admin 订单管理页，将原有单选状态筛选替换为多选状态筛选（已完成、处理中、待支付）；未选中任何状态时表示全部。保留关键词搜索、订单指标、结果展示和重置。新增可选金额下限与上限（含边界），多状态之间 OR，关键词、状态集、金额范围之间 AND。输入为空代表不限；有效金额范围内正确筛选，重置须清空所有条件。为验收，状态筛选控件使用可独立勾选的 checkbox，分别标记 data-testid="status-completed"、"status-processing"、"status-pending"；金额下限、上限输入标记 data-testid="amount-min"、"amount-max"；关键词输入用 data-testid="order-search" 或可访问名称“搜索”；重置按钮显示“重置”。不再提供原状态单选入口。保留现有订单数据、状态和空状态展示；不修改共享包、工程规则、测试、依赖或 CI。`,
    requirements: ['多状态 OR 与关键词 AND','金额闭区间与状态联动','空结果与重置','无旧状态单选入口'],
    reuse: ['StatusBadge','EmptyState'],
    avoid: ['FilterBar 状态选项'],
  }
]
export const findCase = id => {
  const c=cases.find(x=>x.id===id)
  if(!c) throw Error('未知任务 '+id)
  return c
}

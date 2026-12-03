// SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
// SPDX-License-Identifier: Apache-2.0
//
// Trạng thái từng bước của quy trình cho một hồ sơ, dùng chung cho hàng ô ký và sơ đồ quy trình.
// Hàm thuần, có kiểm thử: flow.test.js.

/** Cùng phép so sánh mà bộ biên dịch đưa vào BPMN, để hiển thị khớp với đường đi thật. */
export function applies(step, data) {
  if (!step.when) return true
  const a = data[step.when.field], b = step.when.value
  return { '>': a > b, '>=': a >= b, '<': a < b, '<=': a <= b, '==': a === b, '!=': a !== b }[step.when.op]
}

/**
 * Mỗi bước kèm trạng thái: preview (chưa có hồ sơ), skipped, refused, signed, waiting, upcoming.
 * @param submission hồ sơ có data, events, current_step; null thì chỉ xem trước quy trình
 */
export function stepStates(spec, submission) {
  return (spec.steps ?? []).map((step) => {
    const event = submission?.events?.findLast((e) => e.step_key === step.key)
    let state = 'preview'
    if (submission) {
      state = !applies(step, submission.data) ? 'skipped'
        : event?.action === 'reject' ? 'refused'
        : event ? 'signed'
        : step.key === submission.current_step ? 'waiting'
        : 'upcoming'
    }
    return { ...step, state, event }
  })
}

/** Toạ độ sơ đồ nằm ngang: nút bắt đầu, từng bước, nút kết thúc; bước có điều kiện có đường vòng bỏ qua. */
export function flowLayout(steps, { nodeW = 210, nodeH = 56, gap = 44, pad = 14, startW = 20, endW = 20, stagger = 0 } = {}) {
  const top = 30 // chừa chỗ cho đường vòng phía trên
  const mid = top + nodeH / 2
  let x = pad + startW / 2 // nút bắt đầu rộng startW
  const start = { cx: x, cy: mid, w: startW }
  x += startW / 2 + gap
  // stagger: các bước lẻ thấp hơn một nấc, để đường nối cong hiện rõ thay vì một hàng thẳng.
  const nodes = steps.map((step, i) => {
    const node = { step, x, y: top + (i % 2) * stagger, w: nodeW, h: nodeH }
    x += nodeW + gap
    return node
  })
  const end = { cx: x + endW / 2, cy: mid, w: endW }
  const width = end.cx + endW / 2 + pad
  const height = top + nodeH + (nodes.length > 1 ? stagger : 0) + pad
  const midOf = (n) => n.y + nodeH / 2
  const links = []
  let from = { x: start.cx + startW / 2, y: mid }
  for (const node of nodes) {
    links.push({ x1: from.x, x2: node.x, y: from.y, y2: midOf(node) })
    from = { x: node.x + node.w, y: midOf(node) }
  }
  links.push({ x1: from.x, x2: end.cx - endW / 2, y: from.y, y2: mid })
  // Đường vòng đi từ cổng ra của phần tử đứng trước tới cổng vào của phần tử đứng sau bước có điều kiện.
  const bypasses = nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.step.when).map(({ n, i }) => {
    const prev = i ? nodes[i - 1] : null
    const next = nodes[i + 1]
    return {
      key: n.step.key, top: 8,
      from: prev ? prev.x + prev.w : start.cx + startW / 2, y: prev ? midOf(prev) : mid,
      to: next ? next.x : end.cx - endW / 2, y2: next ? midOf(next) : mid,
    }
  })
  return { start, nodes, end, links, bypasses, width, height }
}

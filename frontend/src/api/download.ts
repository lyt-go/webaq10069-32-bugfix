/** 浏览器端文本文件下载（CSV / JSON）。 */
export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function downloadJSONFile(filename: string, value: unknown): void {
  downloadTextFile(filename, JSON.stringify(value, null, 2), 'application/json;charset=utf-8')
}

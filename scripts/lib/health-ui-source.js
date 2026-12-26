'use strict'
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..', '..')

/**
 * 健康页源码聚合读取：Health.tsx 主控制器 + settings/health/* 子组件与样式。
 * 静态门禁按「健康页源码」整体断言，避免拆分组件后断言路径失效或漏检。
 */
const readHealthUiSource = (root = ROOT) => {
  const base = path.join(root, 'src/screens/Home/Views/Setting/settings')
  const files = [path.join(base, 'Health.tsx')]
  const healthDir = path.join(base, 'health')
  if (fs.existsSync(healthDir)) {
    for (const name of fs.readdirSync(healthDir).sort()) {
      if (/\.(ts|tsx)$/.test(name)) files.push(path.join(healthDir, name))
    }
  }
  return files.map(file => fs.readFileSync(file, 'utf8')).join('\n')
}

module.exports = { readHealthUiSource }

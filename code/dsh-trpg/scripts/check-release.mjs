import fs from 'node:fs'
import { releaseInfo } from '../engine/version.js'

if (!fs.existsSync(new URL('../RELEASE.json', import.meta.url))) {
  throw new Error('请先提交源码并运行 npm run release:build，再发布生成的 .tgz；禁止直接发布未校验的工作目录。')
}
console.log('发布身份校验通过：', releaseInfo())

import { cp, mkdir, readdir, rm, stat, copyFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 收集各端构建物到仓库根目录的 release/（已加入 .gitignore）：
 * - release/web/      Web 端静态站（桌面 Web 与移动 Web 共用 dist/）
 * - release/windows/  Windows Tauri 可执行文件、MSI 与 NSIS 安装包（当前版本）
 * - release/android/  Android 正式签名的 APK 与 AAB
 * 只重建本次收集到产物的端目录；某端源产物不存在时保留旧目录并给出提示。
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const releaseRoot = path.join(root, 'release')
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))

/** 源路径是否存在（文件或目录） */
const exists = async (target) => {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

const formatSize = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`

/** 递归统计目录总大小 */
const dirSize = async (dir) => {
  let size = 0
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      size += await dirSize(fullPath)
    } else if (entry.isFile()) {
      size += (await stat(fullPath)).size
    }
  }
  return size
}

/** 递归查找目录下匹配的产物，目录不存在时返回空数组 */
const findFiles = async (dir, match) => {
  if (!(await exists(dir))) {
    return []
  }
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await findFiles(fullPath, match)))
    } else if (entry.isFile() && match(fullPath)) {
      files.push(fullPath)
    }
  }
  return files.sort()
}

/** 收集一组文件到 release/<name>/，目标目录先清空 */
const collectFiles = async (name, missingHint, targets) => {
  if (targets.length === 0) {
    process.stdout.write(`跳过 ${name}：${missingHint}\n`)
    return 0
  }
  const targetDir = path.join(releaseRoot, name)
  await rm(targetDir, { recursive: true, force: true })
  await mkdir(targetDir, { recursive: true })
  for (const source of targets) {
    const target = path.join(targetDir, path.basename(source))
    await copyFile(source, target)
    const { size } = await stat(target)
    process.stdout.write(`  ${name}/${path.basename(source)} (${formatSize(size)})\n`)
  }
  return targets.length
}

/** 收集 Web 端静态站：整个 dist/ 复制到 release/web/ */
const collectWeb = async () => {
  const distDir = path.join(root, 'dist')
  if (!(await exists(path.join(distDir, 'index.html')))) {
    process.stdout.write('跳过 web：未找到 dist/index.html，请先运行 pnpm build\n')
    return 0
  }
  const targetDir = path.join(releaseRoot, 'web')
  await rm(targetDir, { recursive: true, force: true })
  await cp(distDir, targetDir, { recursive: true })
  process.stdout.write(`  web/ (${formatSize(await dirSize(targetDir))})\n`)
  return 1
}

const main = async () => {
  await mkdir(releaseRoot, { recursive: true })
  process.stdout.write(`收集构建物（版本 ${version}）到 release/\n`)
  let count = await collectWeb()

  const releaseDir = path.join(root, 'src-tauri/target/release')
  const appExe = path.join(releaseDir, 'ais.exe')
  const windowsTargets = [
    ...(await findFiles(
      path.join(releaseDir, 'bundle/msi'),
      (file) => path.basename(file).startsWith(`ais_${version}_`) && file.endsWith('.msi')
    )),
    ...(await findFiles(
      path.join(releaseDir, 'bundle/nsis'),
      (file) => path.basename(file).startsWith(`ais_${version}_`) && file.endsWith('.exe')
    )),
    ...((await exists(appExe)) ? [appExe] : []),
  ]
  count += await collectFiles(
    'windows',
    '未找到当前版本的 Windows 产物，请先运行 pnpm tauri build',
    windowsTargets
  )

  const androidOutputs = path.join(root, 'src-tauri/gen/android/app/build/outputs')
  const androidTargets = await findFiles(androidOutputs, (file) => {
    if (!/\.(apk|aab)$/i.test(file)) {
      return false
    }
    return /release/i.test(path.relative(androidOutputs, file))
  })
  count += await collectFiles(
    'android',
    '未找到 Android 正式签名产物，请先运行 Android release 构建',
    androidTargets
  )

  if (count === 0) {
    process.stderr.write('未收集到任何构建物，请先完成对应端的打包。\n')
    process.exit(1)
  }
}

await main()
